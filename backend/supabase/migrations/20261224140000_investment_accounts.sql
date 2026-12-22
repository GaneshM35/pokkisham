-- 6A.2. Reference instruments never contain family data.
create table public.instruments (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 160),
  asset_class text not null,
  instrument_kind text not null,
  trading_currency text not null check (trading_currency ~ '^[A-Z]{3}$'),
  status text not null default 'active' check (status in ('active','matured','delisted','merged')),
  successor_instrument_id uuid references public.instruments
);
create table public.instrument_identifiers (
  id uuid primary key default gen_random_uuid(),
  instrument_id uuid not null references public.instruments,
  scheme text not null, value text not null,
  valid_from date not null, valid_to date check (valid_to > valid_from),
  unique (scheme,value,valid_from)
);
create table public.instrument_listings (
  id uuid primary key default gen_random_uuid(),
  instrument_id uuid not null references public.instruments,
  exchange text not null, symbol text not null,
  listed_on date not null, delisted_on date check (delisted_on >= listed_on),
  unique (exchange,symbol,listed_on)
);
create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families,
  name text not null check (length(trim(name)) between 1 and 120),
  kind text not null check (kind in ('broker','amc','bank','dp','rta','other')),
  archived_at timestamptz, unique(id,family_id)
);
create unique index institution_names on public.institutions(family_id,lower(name),kind);

create table public.investment_accounts (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families,
  managed_by_member_id uuid not null,
  institution_id uuid,
  privacy text not null default 'private' check(privacy in ('private','shared','family','admin_only')),
  account_kind text not null check(account_kind in ('demat','folio','ppf','nps','fd','bond','gold','cash_broker','other')),
  account_currency text not null check(account_currency in ('INR','USD')),
  name text not null check(length(trim(name)) between 1 and 120),
  external_ref_hint text check(length(external_ref_hint) <= 4),
  opened_on date not null check(isfinite(opened_on) and opened_on <= current_date),
  archived_at timestamptz,
  foreign key (managed_by_member_id,family_id) references public.family_members(id,family_id),
  foreign key (institution_id,family_id) references public.institutions(id,family_id),
  unique(id,family_id)
);
create index investment_family on public.investment_accounts(family_id);
create table public.investment_account_owners (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null, account_id uuid not null, member_id uuid not null,
  share_percent numeric(7,4) not null check(share_percent > 0 and share_percent <= 100),
  share_text text generated always as (share_percent::text) stored,
  effective_from date not null, effective_to date check(effective_to > effective_from),
  foreign key (account_id,family_id) references public.investment_accounts(id,family_id),
  foreign key (member_id,family_id) references public.family_members(id,family_id),
  unique(account_id,member_id,effective_from), unique(id,family_id)
);

do $$
declare t text;
begin
  foreach t in array array['instruments','instrument_identifiers','instrument_listings','institutions','investment_accounts','investment_account_owners'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('create policy "Require a protected session" on public.%I as restrictive for all to authenticated using (private.has_protected_session()) with check (private.has_protected_session())',t);
    if t <> 'investment_account_owners' then
      execute format('grant select on public.%I to authenticated',t);
    end if;
    if t in ('instruments','instrument_identifiers','instrument_listings') then
      execute format('create policy catalogue on public.%I for select to authenticated using (true)',t);
    end if;
  end loop;
end;
$$;
grant select(id,family_id,account_id,member_id,share_text,effective_from,effective_to)
  on public.investment_account_owners to authenticated;
create policy family_references on public.institutions for select to authenticated
  using (private.is_active_member(family_id));

create or replace function private.record_manager_id(p_record_type text, p_record_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_record_type = 'investment' then
    return (select managed_by_member_id from public.investment_accounts where id = p_record_id);
  end if;
  if p_record_type = 'document' then
    return (select managed_by_member_id from public.documents where id = p_record_id);
  end if;
  if p_record_type = 'reminder' then
    return (select managed_by_member_id from public.reminders where id = p_record_id);
  end if;
  return null;
end;
$$;

create or replace function private.record_owner_ids(p_record_type text, p_record_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_record_type = 'investment' then
    return (select coalesce(array_agg(member_id),'{}') from public.investment_account_owners
      where account_id = p_record_id and effective_to is null);
  end if;
  if p_record_type = 'document' then
    return (
      select coalesce(array_agg(member_id), '{}')
      from public.document_owners
      where document_id = p_record_id and ended_at is null
    );
  end if;
  if p_record_type = 'reminder' then
    return (
      select coalesce(array_agg(member_id), '{}')
      from public.reminder_owners
      where reminder_id = p_record_id and ended_at is null
    );
  end if;
  return null;
end;
$$;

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
  elsif p_record_type = 'investment' then
    return query select a.family_id,a.privacy,a.archived_at is not null
      from public.investment_accounts a where a.id = p_record_id;
  elsif p_record_type = 'reminder' then
    return query
      select r.family_id, r.privacy, r.lifecycle = 'cancelled'
      from public.reminders r
      where r.id = p_record_id;
  end if;
end;
$$;

create function private.can_view_investment(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.investment_accounts a where a.id=p_id
    and private.can_view_record(a.family_id,'investment',a.id,a.privacy,a.managed_by_member_id,
      private.record_owner_ids('investment',a.id))
    and (a.archived_at is null or private.is_record_steward('investment',a.id)));
$$;
revoke execute on function private.can_view_investment(uuid) from public,anon;
grant execute on function private.can_view_investment(uuid) to authenticated;
create policy visible_account on public.investment_accounts for select to authenticated
  using(private.can_view_investment(id));
create policy visible_owners on public.investment_account_owners for select to authenticated
  using(private.can_view_investment(account_id));
create policy investment_audit on public.audit_logs as restrictive for select to authenticated
  using ((target_type is distinct from 'investment' or private.can_view_investment(target_id))
     and (metadata->>'record_type' is distinct from 'investment'
          or private.can_view_investment((metadata->>'record_id')::uuid)));

create function public.create_investment_account(p_family_id uuid,p_name text,p_kind text,
    p_currency text,p_opened_on date,p_owner uuid default null,p_institution uuid default null,p_shares jsonb default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare m uuid; a uuid; item jsonb; total numeric:=0;
begin
  perform private.require_protected_session();
  m := private.current_member_id(p_family_id);
  if private.can_create_record(p_family_id,m) is not true then perform private.deny(); end if;
  insert into public.investment_accounts(family_id,name,managed_by_member_id,account_kind,account_currency,opened_on,institution_id)
    values(p_family_id,p_name,m,p_kind,p_currency,p_opened_on,p_institution) returning id into a;
  if (p_owner is null)=(p_shares is null) then raise exception 'Supply one owner or a share set'; end if;
  for item in select value from jsonb_array_elements(coalesce(p_shares,
    jsonb_build_array(jsonb_build_object('member',p_owner,'share','100')))) loop
    if jsonb_typeof(item->'share') is distinct from 'string' or item->>'share' !~ '^[0-9]{1,3}([.][0-9]{1,4})?$'
    then raise exception 'Invalid share'; end if;
    total:=total+(item->>'share')::numeric;
    insert into public.investment_account_owners(family_id,account_id,member_id,effective_from,share_percent)
      values(p_family_id,a,(item->>'member')::uuid,p_opened_on,(item->>'share')::numeric);
  end loop;
  if total<>100 then raise exception 'Shares must total 100'; end if;
  perform private.write_audit(p_family_id,'investment.created','investment',a);
  return a;
end;
$$;

create function public.manage_investment_account(p_account uuid,p_name text default null,
  p_manager uuid default null,p_privacy text default null,p_archive boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare a public.investment_accounts;
begin
  perform private.require_protected_session();
  select * into a from public.investment_accounts where id=p_account for update;
  if not found or a.archived_at is not null or not private.is_record_steward('investment',p_account)
    or not private.can_edit_record(a.family_id,'investment',a.id,a.privacy,a.managed_by_member_id,
      private.record_owner_ids('investment',a.id))
    or (p_manager is not null and not private.member_has_active_access(a.family_id,p_manager))
    or (p_archive and not private.has_permission(a.family_id,'delete'))
  then perform private.deny(); end if;
  if a.privacy='shared' and (p_archive or p_privacy <> 'shared') then
    update public.record_access_grants set revoked_at=now() where record_type='investment'
      and record_id=a.id and revoked_at is null;
  end if;
  update public.investment_accounts set name=coalesce(p_name,name),privacy=coalesce(p_privacy,privacy),
    managed_by_member_id=coalesce(p_manager,managed_by_member_id),
    archived_at=case when p_archive then now() end where id=a.id;
  perform private.write_audit(a.family_id,case when p_archive then 'investment.archived' else 'investment.updated' end,'investment',a.id);
end;
$$;
revoke execute on function public.create_investment_account,public.manage_investment_account from public,anon;
grant execute on function public.create_investment_account,public.manage_investment_account to authenticated;

-- Only a trusted operator can add shared public reference data.
create function public.register_instrument(p_name text,p_class text,p_kind text,p_currency text,
  p_scheme text,p_value text,p_from date,p_exchange text default null,p_symbol text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare i uuid;
begin
  insert into public.instruments(name,asset_class,instrument_kind,trading_currency)
    values(p_name,p_class,p_kind,p_currency) returning id into i;
  insert into public.instrument_identifiers(instrument_id,scheme,value,valid_from)
    values(i,p_scheme,p_value,p_from);
  if p_exchange is not null then
    insert into public.instrument_listings(instrument_id,exchange,symbol,listed_on)
      values(i,p_exchange,p_symbol,p_from);
  end if;
  perform private.write_audit(null,'instrument.created','instrument',i);
  return i;
end;
$$;
revoke execute on function public.register_instrument from public,anon,authenticated;
grant execute on function public.register_instrument to service_role;

create function public.create_institution(p_family_id uuid,p_name text,p_kind text)
returns uuid language plpgsql security definer set search_path='' as $$
declare i uuid;
begin
  perform private.require_protected_session();
  if private.has_permission(p_family_id,'create') is not true then perform private.deny(); end if;
  insert into public.institutions(family_id,name,kind) values(p_family_id,p_name,p_kind) returning id into i;
  perform private.write_audit(p_family_id,'institution.created','institution',i);
  return i;
end;
$$;
revoke execute on function public.create_institution from public,anon;
grant execute on function public.create_institution to authenticated;
