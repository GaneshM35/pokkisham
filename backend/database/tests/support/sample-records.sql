-- TEST-ONLY fixture. Not a migration.
--
-- A minimal family-owned record table wired exactly the way Milestone 3+
-- record tables (assets, liabilities, policies, documents) must be wired:
-- composite family FKs, a separate legal-owners table with share percentages,
-- a manager column, a privacy level, and RLS that calls the shared
-- private.can_*_record helpers. It lets us test the privacy model now without
-- starting any financial module.

create table public.sample_records (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  title text not null,
  amount numeric(20, 4) not null,
  currency char(3) not null default 'INR',
  privacy text not null check (privacy in ('private', 'shared', 'family', 'admin_only')),
  managed_by_member_id uuid not null,
  created_by_user_id uuid references auth.users (id) default auth.uid(),
  unique (id, family_id),
  foreign key (managed_by_member_id, family_id) references public.family_members (id, family_id)
);

create table public.sample_record_owners (
  record_id uuid not null,
  family_id uuid not null,
  member_id uuid not null,
  share_percent numeric(7, 4) not null check (share_percent > 0 and share_percent <= 100),
  primary key (record_id, member_id),
  foreign key (record_id, family_id) references public.sample_records (id, family_id) on delete restrict,
  foreign key (member_id, family_id) references public.family_members (id, family_id) on delete restrict
);

create function private.sample_record_owner_ids(p_record_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(member_id), '{}') from public.sample_record_owners where record_id = p_record_id;
$$;
revoke execute on function private.sample_record_owner_ids(uuid) from public;
grant execute on function private.sample_record_owner_ids(uuid) to authenticated;

revoke all on public.sample_records, public.sample_record_owners from anon, authenticated;
grant select, insert, update on public.sample_records to authenticated;
grant select on public.sample_record_owners to authenticated;

alter table public.sample_records enable row level security;
alter table public.sample_record_owners enable row level security;

create policy "view" on public.sample_records for select to authenticated
  using (private.can_view_record(family_id, 'sample_record', id, privacy, managed_by_member_id,
                                 private.sample_record_owner_ids(id)));

create policy "create" on public.sample_records for insert to authenticated
  with check (private.can_create_record(family_id, managed_by_member_id));

create policy "edit" on public.sample_records for update to authenticated
  using (private.can_edit_record(family_id, 'sample_record', id, privacy, managed_by_member_id,
                                 private.sample_record_owner_ids(id)))
  with check (private.can_edit_record(family_id, 'sample_record', id, privacy, managed_by_member_id,
                                      private.sample_record_owner_ids(id)));

create policy "view owners of visible records" on public.sample_record_owners for select to authenticated
  using (exists (select 1 from public.sample_records r where r.id = record_id));

-- Aggregates must be computed through RLS too: security_invoker views only.
create view public.sample_record_totals with (security_invoker = true) as
  select family_id, currency, sum(amount) as total, count(*)::integer as records
  from public.sample_records
  group by family_id, currency;

revoke all on public.sample_record_totals from anon, authenticated;
grant select on public.sample_record_totals to authenticated;

-- Every record table registers its manager and owner lookups, so the manager
-- can confirm owner access for a newly linked login. Replacing the functions
-- here must keep every branch from the migrations (the registry test checks).
create or replace function private.record_owner_ids(p_record_type text, p_record_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_record_type = 'document' then
    return (select coalesce(array_agg(member_id), '{}') from public.document_owners
            where document_id = p_record_id and ended_at is null);
  end if;
  if p_record_type = 'reminder' then
    return (select coalesce(array_agg(member_id), '{}') from public.reminder_owners
            where reminder_id = p_record_id and ended_at is null);
  end if;
  if p_record_type = 'investment' then
    return (select coalesce(array_agg(member_id),'{}') from public.investment_account_owners where account_id=p_record_id and effective_to is null);
  end if;
  if p_record_type = 'sample_record' then
    return (select coalesce(array_agg(member_id), '{}') from public.sample_record_owners
            where record_id = p_record_id);
  end if;
  return null;
end;
$$;

create or replace function private.record_manager_id(p_record_type text, p_record_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_record_type = 'document' then
    return (select managed_by_member_id from public.documents where id = p_record_id);
  end if;
  if p_record_type = 'reminder' then
    return (select managed_by_member_id from public.reminders where id = p_record_id);
  end if;
  if p_record_type = 'investment' then
    return (select managed_by_member_id from public.investment_accounts where id=p_record_id);
  end if;
  if p_record_type = 'sample_record' then
    return (select managed_by_member_id from public.sample_records where id = p_record_id);
  end if;
  return null;
end;
$$;

-- Grant and revoke look up family, privacy and archive state here.
create or replace function private.record_access_state(p_record_type text, p_record_id uuid)
returns table (family_id uuid, privacy text, archived boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_record_type = 'document' then
    return query
      select d.family_id, d.privacy, d.archived_at is not null
      from public.documents d
      where d.id = p_record_id;
  end if;
  if p_record_type = 'reminder' then
    return query
      select r.family_id, r.privacy, r.lifecycle = 'cancelled'
      from public.reminders r
      where r.id = p_record_id;
  end if;
  if p_record_type = 'investment' then
    return query select a.family_id,a.privacy,a.archived_at is not null from public.investment_accounts a where a.id=p_record_id;
  end if;
  if p_record_type = 'sample_record' then
    return query
      select r.family_id, r.privacy, false
      from public.sample_records r
      where r.id = p_record_id;
  end if;
end;
$$;

-- Extend the parent lock registry for this test-only record, just as for
-- record_access_state above. Never deploy the sample type.
alter function private.lock_permission_record(text,uuid,uuid) rename to lock_real_record;
create function private.lock_permission_record(k text,r uuid,recipient uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare f uuid;
begin
  if k='sample_record' then
    select family_id into f from public.sample_records where id=r for update;
    perform private.lock_permission_members(f,recipient);
  else
    perform private.lock_real_record(k,r,recipient);
  end if;
end;
$$;
revoke execute on function private.lock_permission_record from public,anon,authenticated,service_role;
