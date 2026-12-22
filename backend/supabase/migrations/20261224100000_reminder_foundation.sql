-- =============================================================================
-- Phase 5D.1 · Database and secure reminder foundation.
--
-- Additive only. Reminders are independent family records. A source document
-- is optional and constrained by a same-family foreign key. Upcoming, due
-- soon, due today and overdue are calculated from due_on and timezone; they
-- are not stored lifecycle values.
--
-- Clients SELECT through RLS. Writes go through audited security-definer RPCs
-- that require a protected AAL2 session. Family Admin has no private-record
-- override. Assignment never grants viewing permission.
--
-- Document date changes cancel the previous open generated reminder and
-- insert a replacement. Completing a reminder does not change the document.
-- Notification delivery and pg_cron are not part of this migration.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Family reminder settings. Default timezone is Asia/Kolkata; each family
--    stores its own IANA zone so application code does not hardcode it.
-- -----------------------------------------------------------------------------
create table public.family_reminder_settings (
  family_id uuid primary key references public.families (id) on delete restrict,
  timezone text not null default 'Asia/Kolkata',
  due_soon_days integer not null default 7 check (due_soon_days between 1 and 90),
  notice_hour smallint not null default 9 check (notice_hour between 0 and 23),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger family_reminder_settings_touch before update on public.family_reminder_settings
  for each row execute function private.touch_updated_at();

create table public.family_reminder_notice_offsets (
  family_id uuid not null references public.families (id) on delete restrict,
  offset_days integer not null check (offset_days between 0 and 365),
  primary key (family_id, offset_days)
);

create function private.is_valid_timezone(p_timezone text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_timezone is not null
     and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_timezone);
$$;

create function private.calendar_date_in_timezone(p_timezone text, p_at timestamptz default now())
returns date
language sql
stable
set search_path = ''
as $$
  select (timezone(p_timezone, p_at))::date;
$$;

create function private.check_reminder_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_valid_timezone(new.timezone) then
    raise exception 'Choose a valid timezone' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger family_reminder_settings_timezone
  before insert or update of timezone on public.family_reminder_settings
  for each row execute function private.check_reminder_timezone();

create function private.seed_family_reminder_settings(p_family_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.family_reminder_settings (family_id)
  values (p_family_id)
  on conflict (family_id) do nothing;

  insert into public.family_reminder_notice_offsets (family_id, offset_days)
  select p_family_id, offset_days
  from unnest(array[30, 15, 7, 3, 1, 0]) as offset_days
  on conflict do nothing;
end;
$$;

insert into public.family_reminder_settings (family_id)
select f.id from public.families f
on conflict (family_id) do nothing;

insert into public.family_reminder_notice_offsets (family_id, offset_days)
select f.id, offset_days
from public.families f
cross join unnest(array[30, 15, 7, 3, 1, 0]) as offset_days
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- 2. Reminders
-- -----------------------------------------------------------------------------
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text,
  kind text not null check (kind in (
    'premium_due', 'policy_renewal', 'fd_maturity', 'investment_maturity',
    'document_expiry', 'document_renewal', 'tax_deadline', 'other'
  )),
  due_on date not null check (due_on between date '1900-01-01' and date '2200-12-31'),
  due_time time,
  timezone text not null,
  source_type text check (source_type is null or source_type = 'document'),
  source_document_id uuid,
  source_event text check (source_event is null or source_event in ('expiry', 'renewal')),
  privacy text not null default 'private'
    check (privacy in ('private', 'shared', 'family', 'admin_only')),
  managed_by_member_id uuid not null,
  assigned_to_member_id uuid,
  lifecycle text not null default 'open'
    check (lifecycle in ('open', 'completed', 'dismissed', 'cancelled')),
  completed_at timestamptz,
  completed_by_user_id uuid references auth.users (id) on delete set null,
  dismissed_at timestamptz,
  dismissed_by_user_id uuid references auth.users (id) on delete set null,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or cancel_reason in (
    'steward_cancelled', 'source_date_changed', 'source_date_cleared', 'source_archived'
  )),
  replaces_reminder_id uuid,
  recurrence_rule text,
  created_by_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, family_id),
  foreign key (managed_by_member_id, family_id) references public.family_members (id, family_id)
    on delete restrict,
  foreign key (assigned_to_member_id, family_id) references public.family_members (id, family_id)
    on delete restrict,
  foreign key (source_document_id, family_id) references public.documents (id, family_id)
    on delete restrict,
  foreign key (replaces_reminder_id, family_id) references public.reminders (id, family_id)
    on delete restrict,
  check (
    description is null
    or (
      char_length(description) between 1 and 2000
      and description = btrim(description)
      and description !~ '[\x01-\x08\x0B\x0C\x0E-\x1F]'
    )
  ),
  check (
    (source_type is null and source_document_id is null and source_event is null)
    or (source_type = 'document' and source_document_id is not null and source_event is not null)
  ),
  check (
    (source_document_id is null and kind not in ('document_expiry', 'document_renewal'))
    or (source_event = 'expiry' and kind = 'document_expiry')
    or (source_event = 'renewal' and kind = 'document_renewal')
  ),
  check (
    (lifecycle = 'open'
      and completed_at is null and completed_by_user_id is null
      and dismissed_at is null and dismissed_by_user_id is null
      and cancelled_at is null and cancel_reason is null)
    or (lifecycle = 'completed'
      and completed_at is not null
      and dismissed_at is null and dismissed_by_user_id is null
      and cancelled_at is null and cancel_reason is null)
    or (lifecycle = 'dismissed'
      and dismissed_at is not null
      and completed_at is null and completed_by_user_id is null
      and cancelled_at is null and cancel_reason is null)
    or (lifecycle = 'cancelled'
      and cancelled_at is not null and cancel_reason is not null
      and completed_at is null and completed_by_user_id is null
      and dismissed_at is null and dismissed_by_user_id is null)
  )
);

create index reminders_family_due_idx on public.reminders (family_id, due_on);
create index reminders_family_lifecycle_due_idx on public.reminders (family_id, lifecycle, due_on);
create unique index reminders_open_document_event_key
  on public.reminders (source_document_id, source_event)
  where lifecycle = 'open' and source_document_id is not null;

create trigger reminders_touch before update on public.reminders
  for each row execute function private.touch_updated_at();

create trigger reminders_timezone
  before insert or update of timezone on public.reminders
  for each row execute function private.check_reminder_timezone();

create table public.reminder_owners (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null,
  family_id uuid not null,
  member_id uuid not null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  foreign key (reminder_id, family_id) references public.reminders (id, family_id)
    on delete restrict,
  foreign key (member_id, family_id) references public.family_members (id, family_id)
    on delete restrict
);

create unique index reminder_owners_active_key
  on public.reminder_owners (reminder_id, member_id)
  where ended_at is null;

create index reminder_owners_member_idx on public.reminder_owners (member_id);

create table public.reminder_notice_offsets (
  reminder_id uuid not null,
  family_id uuid not null,
  offset_days integer not null check (offset_days between 0 and 365),
  primary key (reminder_id, offset_days),
  foreign key (reminder_id, family_id) references public.reminders (id, family_id)
    on delete restrict
);

comment on column public.reminders.due_on is
  'Calendar due date. Date-only values are never converted through UTC.';
comment on column public.reminders.source_document_id is
  'Optional document source. Later source types add their own constrained foreign keys.';
comment on column public.reminders.replaces_reminder_id is
  'Previous occurrence replaced after a source date change. History is kept.';

-- -----------------------------------------------------------------------------
-- 3. Integrity triggers
-- -----------------------------------------------------------------------------
create function private.protect_reminder()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Reminders are cancelled, never deleted' using errcode = '42501';
  end if;
  if new.id <> old.id
     or new.family_id <> old.family_id
     or new.created_by_user_id is distinct from old.created_by_user_id
     or new.created_at <> old.created_at
     or new.source_type is distinct from old.source_type
     or new.source_document_id is distinct from old.source_document_id
     or new.source_event is distinct from old.source_event
     or new.replaces_reminder_id is distinct from old.replaces_reminder_id then
    raise exception 'Reminder identity cannot change' using errcode = '42501';
  end if;
  if old.lifecycle = 'cancelled' and new.lifecycle <> 'cancelled' then
    raise exception 'A cancelled reminder cannot be reopened' using errcode = '42501';
  end if;
  if old.lifecycle in ('completed', 'dismissed') and new.lifecycle not in ('completed', 'dismissed', 'open') then
    raise exception 'That reminder can only be reopened' using errcode = '42501';
  end if;
  if old.lifecycle = 'open' and new.lifecycle not in ('open', 'completed', 'dismissed', 'cancelled') then
    raise exception 'That reminder transition is not allowed' using errcode = '42501';
  end if;
  if old.lifecycle <> 'open' and new.lifecycle = old.lifecycle
     and (new.title is distinct from old.title
          or new.description is distinct from old.description
          or new.kind is distinct from old.kind
          or new.due_on is distinct from old.due_on
          or new.due_time is distinct from old.due_time
          or new.timezone is distinct from old.timezone
          or new.privacy is distinct from old.privacy
          or new.managed_by_member_id is distinct from old.managed_by_member_id
          or new.assigned_to_member_id is distinct from old.assigned_to_member_id) then
    raise exception 'Completed, dismissed and cancelled reminders cannot be edited' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger reminders_protect before update or delete on public.reminders
  for each row execute function private.protect_reminder();

create function private.protect_reminder_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Reminder ownership rows cannot be changed or deleted' using errcode = '42501';
  end if;
  if old.ended_at is null
     and new.ended_at is not null
     and new.id = old.id
     and new.reminder_id = old.reminder_id
     and new.family_id = old.family_id
     and new.member_id = old.member_id
     and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'Reminder ownership rows cannot be changed or deleted' using errcode = '42501';
end;
$$;

create trigger reminder_owners_protect before update or delete on public.reminder_owners
  for each row execute function private.protect_reminder_owner();

-- -----------------------------------------------------------------------------
-- 4. Authorization helpers. Document-linked reminders also require document
--    visibility, so a stale reminder privacy copy cannot outrank the source.
-- -----------------------------------------------------------------------------
create function private.reminder_owner_ids(p_reminder_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(member_id), '{}')
  from public.reminder_owners
  where reminder_id = p_reminder_id and ended_at is null;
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
  elsif p_record_type = 'reminder' then
    return query
      select r.family_id, r.privacy, r.lifecycle = 'cancelled'
      from public.reminders r
      where r.id = p_record_id;
  end if;
end;
$$;

create function private.member_has_active_access(p_family_id uuid, p_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.family_memberships m
    where m.family_id = p_family_id
      and m.member_id = p_member_id
      and m.status = 'active'
  );
$$;

create function private.member_has_permission(p_family_id uuid, p_member_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.family_memberships m
    join public.role_permissions rp on rp.role_id = m.role_id
    where m.family_id = p_family_id
      and m.member_id = p_member_id
      and m.status = 'active'
      and rp.permission_key = p_permission
  );
$$;

create function private.member_can_view_record(
  p_family_id uuid,
  p_record_type text,
  p_record_id uuid,
  p_privacy text,
  p_managed_by_member_id uuid,
  p_owner_member_ids uuid[],
  p_member_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_member_id is null or not private.member_has_active_access(p_family_id, p_member_id) then
    return false;
  end if;
  if p_member_id = p_managed_by_member_id
     or (p_member_id = any (coalesce(p_owner_member_ids, '{}'))
         and private.owner_access_confirmed(p_family_id, p_record_type, p_record_id, p_member_id)) then
    return true;
  end if;
  if not private.member_has_permission(p_family_id, p_member_id, 'view') then
    return false;
  end if;
  return case p_privacy
    when 'family' then true
    when 'shared' then exists (
      select 1 from public.record_access_grants g
      where g.family_id = p_family_id
        and g.record_type = p_record_type
        and g.record_id = p_record_id
        and g.grantee_member_id = p_member_id
        and g.revoked_at is null
    )
    when 'admin_only' then private.member_has_permission(p_family_id, p_member_id, 'manage_family')
    else false
  end;
end;
$$;

create function private.member_can_view_document(p_document_id uuid, p_member_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
begin
  select * into v_doc from public.documents where id = p_document_id;
  if not found or not private.member_has_active_access(v_doc.family_id, p_member_id) then
    return false;
  end if;
  if v_doc.archived_at is not null then
    return p_member_id = v_doc.managed_by_member_id
      or (p_member_id = any (private.document_owner_ids(v_doc.id))
          and private.owner_access_confirmed(v_doc.family_id, 'document', v_doc.id, p_member_id));
  end if;
  return private.member_can_view_record(
    v_doc.family_id, 'document', v_doc.id, v_doc.privacy,
    v_doc.managed_by_member_id, private.document_owner_ids(v_doc.id), p_member_id
  );
end;
$$;

create function private.member_can_view_reminder(p_reminder_id uuid, p_member_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
begin
  select * into v_row from public.reminders where id = p_reminder_id;
  if not found then
    return false;
  end if;
  -- Document-linked reminders follow the source document. A document grant
  -- is enough; a second reminder grant is not required and cannot widen access.
  if v_row.source_document_id is not null then
    return private.member_can_view_document(v_row.source_document_id, p_member_id);
  end if;
  return private.member_can_view_record(
    v_row.family_id, 'reminder', v_row.id, v_row.privacy,
    v_row.managed_by_member_id, private.reminder_owner_ids(v_row.id), p_member_id
  );
end;
$$;

create function private.can_view_reminder(p_reminder_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_protected_session()
     and coalesce((
       select private.member_can_view_reminder(r.id, private.current_member_id(r.family_id))
       from public.reminders r
       where r.id = p_reminder_id
     ), false);
$$;

create function private.can_edit_reminder(p_reminder_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
  v_member uuid;
begin
  if not private.has_protected_session() then
    return false;
  end if;
  select * into v_row from public.reminders where id = p_reminder_id;
  if not found or v_row.lifecycle <> 'open' then
    return false;
  end if;
  if v_row.source_document_id is not null then
    return private.can_edit_document(v_row.source_document_id);
  end if;
  v_member := private.current_member_id(v_row.family_id);
  if v_member is null or not private.has_permission(v_row.family_id, 'edit') then
    return false;
  end if;
  return private.can_edit_record(
    v_row.family_id, 'reminder', v_row.id, v_row.privacy,
    v_row.managed_by_member_id, private.reminder_owner_ids(v_row.id)
  );
end;
$$;

create function private.can_complete_reminder(p_reminder_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
  v_member uuid;
begin
  if private.can_edit_reminder(p_reminder_id) then
    return true;
  end if;
  if not private.has_protected_session() or not private.can_view_reminder(p_reminder_id) then
    return false;
  end if;
  select * into v_row from public.reminders where id = p_reminder_id;
  v_member := private.current_member_id(v_row.family_id);
  return v_row.lifecycle = 'open'
     and v_row.assigned_to_member_id is not null
     and v_row.assigned_to_member_id = v_member;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Write helpers
-- -----------------------------------------------------------------------------
create function private.clean_reminder_description(p_value text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if p_value is null then
    return null;
  end if;
  if p_value ~ '[\x01-\x08\x0B\x0C\x0E-\x1F]' then
    raise exception 'Description contains characters that are not allowed' using errcode = '22023';
  end if;
  v := nullif(btrim(p_value), '');
  if v is null then
    return null;
  end if;
  if char_length(v) > 2000 then
    raise exception 'Description can be up to 2000 characters' using errcode = '22023';
  end if;
  return v;
end;
$$;

create function private.normalize_notice_offsets(p_offsets integer[])
returns integer[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v integer[];
begin
  if p_offsets is null then
    return null;
  end if;
  select coalesce(array_agg(distinct o order by o desc), '{}') into v from unnest(p_offsets) o;
  if cardinality(v) = 0 or cardinality(v) > 12 then
    raise exception 'Choose between 1 and 12 notice offsets' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v) o where o is null or o < 0 or o > 365) then
    raise exception 'Notice offsets must be between 0 and 365 days' using errcode = '22023';
  end if;
  return v;
end;
$$;

create function private.replace_reminder_offsets(p_reminder_id uuid, p_family_id uuid, p_offsets integer[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.reminder_notice_offsets where reminder_id = p_reminder_id;
  insert into public.reminder_notice_offsets (reminder_id, family_id, offset_days)
  select p_reminder_id, p_family_id, o from unnest(p_offsets) o;
end;
$$;

create function private.family_notice_offsets(p_family_id uuid)
returns integer[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(offset_days order by offset_days desc), array[30, 15, 7, 3, 1, 0])
  from public.family_reminder_notice_offsets
  where family_id = p_family_id;
$$;

create function private.require_assignable_member(p_reminder_id uuid, p_member_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_member_id is null then
    return;
  end if;
  if not private.member_can_view_reminder(p_reminder_id, p_member_id) then
    raise exception 'The assignee must already be allowed to view this reminder' using errcode = '42501';
  end if;
end;
$$;

create function private.insert_standalone_owners(
  p_reminder_id uuid,
  p_family_id uuid,
  p_owner_member_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.reminder_owners (reminder_id, family_id, member_id)
  select p_reminder_id, p_family_id, o from unnest(p_owner_member_ids) o;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Document reminder synchronisation. Called from document RPCs in the same
--    transaction. It does not change document dates or versions.
-- -----------------------------------------------------------------------------
create function private.sync_document_reminder_access(p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
  v_owners uuid[];
  r record;
begin
  select * into v_doc from public.documents where id = p_document_id;
  if not found then
    return;
  end if;
  v_owners := private.document_owner_ids(p_document_id);

  for r in
    select id from public.reminders
    where source_document_id = p_document_id
      and lifecycle = 'open'
  loop
    update public.reminders
       set privacy = v_doc.privacy,
           managed_by_member_id = v_doc.managed_by_member_id
     where id = r.id
       and (privacy is distinct from v_doc.privacy
            or managed_by_member_id is distinct from v_doc.managed_by_member_id);

    update public.reminder_owners
       set ended_at = now()
     where reminder_id = r.id
       and ended_at is null
       and member_id <> all (v_owners);

    insert into public.reminder_owners (reminder_id, family_id, member_id)
    select r.id, v_doc.family_id, o
    from unnest(v_owners) o
    where not exists (
      select 1 from public.reminder_owners existing
      where existing.reminder_id = r.id
        and existing.member_id = o
        and existing.ended_at is null
    );
  end loop;
end;
$$;

create function private.cancel_open_document_reminder(
  p_document_id uuid,
  p_event text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_family uuid;
begin
  update public.reminders
     set lifecycle = 'cancelled',
         cancelled_at = now(),
         cancel_reason = p_reason
   where source_document_id = p_document_id
     and source_event = p_event
     and lifecycle = 'open'
  returning id, family_id into v_id, v_family;

  if v_id is not null then
    perform private.write_audit(
      v_family, 'reminder.cancelled', 'reminder', v_id,
      jsonb_build_object('reason', p_reason, 'source_event', p_event)
    );
  end if;
  return v_id;
end;
$$;

create function private.create_document_reminder(
  p_document_id uuid,
  p_event text,
  p_due_on date,
  p_replaces uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
  v_tz text;
  v_id uuid;
  v_title text := case when p_event = 'expiry' then 'Document expiry' else 'Document renewal' end;
  v_kind text := case when p_event = 'expiry' then 'document_expiry' else 'document_renewal' end;
begin
  select * into v_doc from public.documents where id = p_document_id;
  perform private.seed_family_reminder_settings(v_doc.family_id);
  select timezone into v_tz from public.family_reminder_settings where family_id = v_doc.family_id;

  insert into public.reminders (
    family_id, title, kind, due_on, timezone, source_type, source_document_id, source_event,
    privacy, managed_by_member_id, replaces_reminder_id, created_by_user_id
  ) values (
    v_doc.family_id, v_title, v_kind, p_due_on, v_tz, 'document', v_doc.id, p_event,
    v_doc.privacy, v_doc.managed_by_member_id, p_replaces, auth.uid()
  )
  returning id into v_id;

  insert into public.reminder_owners (reminder_id, family_id, member_id)
  select v_id, v_doc.family_id, o from unnest(private.document_owner_ids(v_doc.id)) o;

  perform private.replace_reminder_offsets(v_id, v_doc.family_id, private.family_notice_offsets(v_doc.family_id));
  perform private.write_audit(
    v_doc.family_id, 'reminder.created', 'reminder', v_id,
    jsonb_build_object('kind', v_kind, 'source_event', p_event, 'generated', true)
  );
  return v_id;
end;
$$;

create function private.sync_one_document_event(
  p_document_id uuid,
  p_event text,
  p_due_on date,
  p_archived boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open public.reminders;
  v_replaced uuid;
begin
  select * into v_open
  from public.reminders
  where source_document_id = p_document_id
    and source_event = p_event
    and lifecycle = 'open'
  for update;

  if p_archived then
    if v_open.id is not null then
      perform private.cancel_open_document_reminder(p_document_id, p_event, 'source_archived');
    end if;
    return;
  end if;

  if p_due_on is null then
    if v_open.id is not null then
      perform private.cancel_open_document_reminder(p_document_id, p_event, 'source_date_cleared');
    end if;
    return;
  end if;

  if v_open.id is null then
    perform private.create_document_reminder(p_document_id, p_event, p_due_on, null);
    return;
  end if;

  if v_open.due_on = p_due_on then
    return;
  end if;

  v_replaced := private.cancel_open_document_reminder(p_document_id, p_event, 'source_date_changed');
  perform private.create_document_reminder(p_document_id, p_event, p_due_on, v_replaced);
end;
$$;

create function private.sync_document_reminders(p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
begin
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found then
    return;
  end if;
  perform private.sync_one_document_event(
    p_document_id, 'expiry', v_doc.expires_on, v_doc.archived_at is not null
  );
  perform private.sync_one_document_event(
    p_document_id, 'renewal', v_doc.renewal_on, v_doc.archived_at is not null
  );
  perform private.sync_document_reminder_access(p_document_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. RLS
-- -----------------------------------------------------------------------------
revoke all on public.family_reminder_settings, public.family_reminder_notice_offsets,
  public.reminders, public.reminder_owners, public.reminder_notice_offsets
  from anon, authenticated;
grant select on public.family_reminder_settings, public.family_reminder_notice_offsets,
  public.reminders, public.reminder_owners, public.reminder_notice_offsets
  to authenticated;

alter table public.family_reminder_settings enable row level security;
alter table public.family_reminder_notice_offsets enable row level security;
alter table public.reminders enable row level security;
alter table public.reminder_owners enable row level security;
alter table public.reminder_notice_offsets enable row level security;

create policy "Read reminder settings in your families" on public.family_reminder_settings
  for select to authenticated
  using (private.is_active_member(family_id));

create policy "Read reminder notice defaults in your families" on public.family_reminder_notice_offsets
  for select to authenticated
  using (private.is_active_member(family_id));

create policy "Read reminders you may view" on public.reminders
  for select to authenticated
  using (private.can_view_reminder(id));

create policy "Read owners of reminders you may view" on public.reminder_owners
  for select to authenticated
  using (ended_at is null and private.can_view_reminder(reminder_id));

create policy "Read notice offsets of reminders you may view" on public.reminder_notice_offsets
  for select to authenticated
  using (private.can_view_reminder(reminder_id));

create policy "Require a protected session" on public.family_reminder_settings
  as restrictive for all to authenticated
  using (private.has_protected_session())
  with check (private.has_protected_session());
create policy "Require a protected session" on public.family_reminder_notice_offsets
  as restrictive for all to authenticated
  using (private.has_protected_session())
  with check (private.has_protected_session());
create policy "Require a protected session" on public.reminders
  as restrictive for all to authenticated
  using (private.has_protected_session())
  with check (private.has_protected_session());
create policy "Require a protected session" on public.reminder_owners
  as restrictive for all to authenticated
  using (private.has_protected_session())
  with check (private.has_protected_session());
create policy "Require a protected session" on public.reminder_notice_offsets
  as restrictive for all to authenticated
  using (private.has_protected_session())
  with check (private.has_protected_session());

-- -----------------------------------------------------------------------------
-- 8. Family creation seeds reminder settings.
-- -----------------------------------------------------------------------------
create or replace function public.create_family(
  p_name text,
  p_display_name text,
  p_relationship text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
  v_family uuid;
  v_member uuid;
  v_membership uuid;
begin
  if (select count(*) from public.family_memberships
      where user_id = v_uid and status = 'active') >= 20 then
    raise exception 'You already belong to the maximum number of families' using errcode = 'P0001';
  end if;

  insert into public.families (name, created_by_user_id)
  values (private.clean_text(p_name, 80), v_uid)
  returning id into v_family;

  insert into public.family_members (family_id, display_name, relationship, linked_user_id, created_by_user_id)
  values (v_family, private.clean_text(p_display_name, 80), private.clean_text(p_relationship, 40), v_uid, v_uid)
  returning id into v_member;

  insert into public.family_memberships (family_id, user_id, member_id, role_id)
  values (v_family, v_uid, v_member,
          (select id from public.roles where family_id is null and kind = 'admin'))
  returning id into v_membership;

  perform private.seed_family_reminder_settings(v_family);
  perform private.write_audit(v_family, 'family.created', 'family', v_family);
  perform private.write_audit(v_family, 'membership.joined', 'family_membership', v_membership,
    jsonb_build_object('via', 'family_created'));
  return v_family;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Reminder RPCs
-- -----------------------------------------------------------------------------
create function public.create_reminder(
  p_family_id uuid,
  p_title text,
  p_kind text,
  p_due_on date,
  p_description text default null,
  p_due_time time default null,
  p_timezone text default null,
  p_privacy text default 'private',
  p_owner_member_ids uuid[] default null,
  p_assigned_to_member_id uuid default null,
  p_notice_offsets integer[] default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_manager uuid;
  v_title text := private.clean_text(p_title, 120);
  v_owners uuid[];
  v_tz text;
  v_offsets integer[];
  v_id uuid;
begin
  perform private.require_protected_session();
  v_manager := private.current_member_id(p_family_id);
  if v_manager is null or not private.can_create_record(p_family_id, v_manager) then
    perform private.deny();
  end if;
  if v_title is null then
    raise exception 'Give the reminder a title' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in (
    'premium_due', 'policy_renewal', 'fd_maturity', 'investment_maturity', 'tax_deadline', 'other'
  ) then
    raise exception 'Choose a reminder kind' using errcode = '22023';
  end if;
  if p_due_on is null or p_due_on < date '1900-01-01' or p_due_on > date '2200-12-31' then
    raise exception 'Use a due date between 1900 and 2200' using errcode = '22023';
  end if;
  if p_privacy is null or p_privacy not in ('private', 'shared', 'family', 'admin_only') then
    raise exception 'Choose who can see this reminder' using errcode = '22023';
  end if;

  perform private.seed_family_reminder_settings(p_family_id);
  v_tz := coalesce(p_timezone, (select timezone from public.family_reminder_settings where family_id = p_family_id));
  if not private.is_valid_timezone(v_tz) then
    raise exception 'Choose a valid timezone' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct o), '{}') into v_owners
  from unnest(coalesce(p_owner_member_ids, array[v_manager])) o;
  if cardinality(v_owners) = 0 or cardinality(v_owners) > 20 then
    raise exception 'Choose between 1 and 20 owners' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(v_owners) o
    where not exists (select 1 from public.family_members fm where fm.id = o and fm.family_id = p_family_id)
  ) then
    perform private.deny();
  end if;

  v_offsets := coalesce(
    private.normalize_notice_offsets(p_notice_offsets),
    private.family_notice_offsets(p_family_id)
  );

  insert into public.reminders (
    family_id, title, description, kind, due_on, due_time, timezone, privacy,
    managed_by_member_id, created_by_user_id
  ) values (
    p_family_id, v_title, private.clean_reminder_description(p_description), p_kind, p_due_on,
    p_due_time, v_tz, p_privacy, v_manager, auth.uid()
  )
  returning id into v_id;

  perform private.insert_standalone_owners(v_id, p_family_id, v_owners);
  perform private.replace_reminder_offsets(v_id, p_family_id, v_offsets);

  if p_assigned_to_member_id is not null then
    perform private.require_assignable_member(v_id, p_assigned_to_member_id);
    update public.reminders set assigned_to_member_id = p_assigned_to_member_id where id = v_id;
  end if;

  perform private.write_audit(p_family_id, 'reminder.created', 'reminder', v_id,
    jsonb_build_object('kind', p_kind, 'generated', false));
  return v_id;
end;
$$;

create function public.update_reminder(
  p_reminder_id uuid,
  p_title text,
  p_kind text,
  p_description text default null,
  p_due_time time default null,
  p_timezone text default null,
  p_assigned_to_member_id uuid default null,
  p_notice_offsets integer[] default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
  v_title text := private.clean_text(p_title, 120);
  v_tz text;
begin
  perform private.require_protected_session();
  select * into v_row from public.reminders where id = p_reminder_id for update;
  if not found or v_row.lifecycle <> 'open' or not private.can_edit_reminder(p_reminder_id) then
    perform private.deny();
  end if;
  if v_title is null then
    raise exception 'Give the reminder a title' using errcode = '22023';
  end if;
  if v_row.source_document_id is not null then
    if p_kind is distinct from v_row.kind or v_title is distinct from v_row.title then
      raise exception 'Generated document reminders keep their source kind and label' using errcode = '22023';
    end if;
  elsif p_kind is null or p_kind not in (
    'premium_due', 'policy_renewal', 'fd_maturity', 'investment_maturity', 'tax_deadline', 'other'
  ) then
    raise exception 'Choose a reminder kind' using errcode = '22023';
  end if;

  v_tz := coalesce(p_timezone, v_row.timezone);
  if not private.is_valid_timezone(v_tz) then
    raise exception 'Choose a valid timezone' using errcode = '22023';
  end if;

  perform private.require_assignable_member(p_reminder_id, p_assigned_to_member_id);

  update public.reminders
     set title = case when v_row.source_document_id is null then v_title else title end,
         description = private.clean_reminder_description(p_description),
         kind = case when v_row.source_document_id is null then p_kind else kind end,
         due_time = p_due_time,
         timezone = v_tz,
         assigned_to_member_id = p_assigned_to_member_id
   where id = p_reminder_id;

  if p_notice_offsets is not null then
    perform private.replace_reminder_offsets(
      p_reminder_id, v_row.family_id, private.normalize_notice_offsets(p_notice_offsets)
    );
  end if;

  perform private.write_audit(v_row.family_id, 'reminder.updated', 'reminder', p_reminder_id);
end;
$$;

create function public.reschedule_reminder(p_reminder_id uuid, p_due_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
begin
  perform private.require_protected_session();
  select * into v_row from public.reminders where id = p_reminder_id for update;
  if not found or v_row.lifecycle <> 'open' or not private.can_edit_reminder(p_reminder_id) then
    perform private.deny();
  end if;
  if v_row.source_document_id is not null then
    raise exception 'Change the document dates to reschedule this reminder' using errcode = '22023';
  end if;
  if p_due_on is null or p_due_on < date '1900-01-01' or p_due_on > date '2200-12-31' then
    raise exception 'Use a due date between 1900 and 2200' using errcode = '22023';
  end if;
  if v_row.due_on = p_due_on then
    return;
  end if;
  update public.reminders set due_on = p_due_on where id = p_reminder_id;
  perform private.write_audit(v_row.family_id, 'reminder.rescheduled', 'reminder', p_reminder_id);
end;
$$;

create function public.complete_reminder(p_reminder_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
begin
  perform private.require_protected_session();
  select * into v_row from public.reminders where id = p_reminder_id for update;
  if not found or v_row.lifecycle <> 'open' or not private.can_complete_reminder(p_reminder_id) then
    perform private.deny();
  end if;
  update public.reminders
     set lifecycle = 'completed', completed_at = now(), completed_by_user_id = auth.uid()
   where id = p_reminder_id;
  perform private.write_audit(v_row.family_id, 'reminder.completed', 'reminder', p_reminder_id);
end;
$$;

create function public.dismiss_reminder(p_reminder_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
begin
  perform private.require_protected_session();
  select * into v_row from public.reminders where id = p_reminder_id for update;
  if not found or v_row.lifecycle <> 'open' or not private.can_view_reminder(p_reminder_id) then
    perform private.deny();
  end if;
  update public.reminders
     set lifecycle = 'dismissed', dismissed_at = now(), dismissed_by_user_id = auth.uid()
   where id = p_reminder_id;
  perform private.write_audit(v_row.family_id, 'reminder.dismissed', 'reminder', p_reminder_id);
end;
$$;

create function public.reopen_reminder(p_reminder_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
begin
  perform private.require_protected_session();
  select * into v_row from public.reminders where id = p_reminder_id for update;
  if not found
     or v_row.lifecycle not in ('completed', 'dismissed')
     or not private.is_record_steward('reminder', p_reminder_id)
     or not private.can_view_reminder(p_reminder_id) then
    perform private.deny();
  end if;
  if v_row.source_document_id is not null and exists (
    select 1 from public.reminders other
    where other.source_document_id = v_row.source_document_id
      and other.source_event = v_row.source_event
      and other.lifecycle = 'open'
      and other.id <> v_row.id
  ) then
    raise exception 'An open reminder already exists for this document event' using errcode = '23505';
  end if;
  update public.reminders
     set lifecycle = 'open',
         completed_at = null, completed_by_user_id = null,
         dismissed_at = null, dismissed_by_user_id = null
   where id = p_reminder_id;
  perform private.write_audit(v_row.family_id, 'reminder.reopened', 'reminder', p_reminder_id,
    jsonb_build_object('from', v_row.lifecycle));
end;
$$;

create function public.cancel_reminder(p_reminder_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
begin
  perform private.require_protected_session();
  select * into v_row from public.reminders where id = p_reminder_id for update;
  if not found or v_row.lifecycle <> 'open'
     or not private.is_record_steward('reminder', p_reminder_id)
     or not private.can_view_reminder(p_reminder_id) then
    perform private.deny();
  end if;
  if v_row.source_document_id is not null then
    raise exception 'Clear the document date or archive the document to cancel this reminder'
      using errcode = '22023';
  end if;
  update public.reminders
     set lifecycle = 'cancelled', cancelled_at = now(), cancel_reason = 'steward_cancelled'
   where id = p_reminder_id;
  perform private.write_audit(v_row.family_id, 'reminder.cancelled', 'reminder', p_reminder_id,
    jsonb_build_object('reason', 'steward_cancelled'));
end;
$$;

create function public.set_reminder_privacy(p_reminder_id uuid, p_privacy text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
begin
  perform private.require_protected_session();
  select * into v_row from public.reminders where id = p_reminder_id for update;
  if not found or v_row.lifecycle <> 'open'
     or v_row.source_document_id is not null
     or not private.is_record_steward('reminder', p_reminder_id) then
    perform private.deny();
  end if;
  if p_privacy is null or p_privacy not in ('private', 'shared', 'family', 'admin_only') then
    raise exception 'Choose who can see this reminder' using errcode = '22023';
  end if;
  if v_row.privacy = p_privacy then
    return;
  end if;
  update public.reminders set privacy = p_privacy where id = p_reminder_id;
  if p_privacy <> 'shared' then
    update public.record_access_grants
       set revoked_at = now(), revoked_by_user_id = auth.uid()
     where record_type = 'reminder' and record_id = p_reminder_id and revoked_at is null;
  end if;
  perform private.write_audit(v_row.family_id, 'reminder.privacy_changed', 'reminder', p_reminder_id,
    jsonb_build_object('from', v_row.privacy, 'to', p_privacy));
end;
$$;

create function public.set_reminder_owners(p_reminder_id uuid, p_owner_member_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
  v_owners uuid[];
begin
  perform private.require_protected_session();
  select * into v_row from public.reminders where id = p_reminder_id for update;
  if not found or v_row.lifecycle <> 'open'
     or v_row.source_document_id is not null
     or not private.is_record_steward('reminder', p_reminder_id) then
    perform private.deny();
  end if;
  select coalesce(array_agg(distinct o), '{}') into v_owners from unnest(p_owner_member_ids) o;
  if cardinality(v_owners) = 0 or cardinality(v_owners) > 20 then
    raise exception 'Choose between 1 and 20 owners' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(v_owners) o
    where not exists (
      select 1 from public.family_members fm where fm.id = o and fm.family_id = v_row.family_id
    )
  ) then
    perform private.deny();
  end if;

  update public.reminder_owners
     set ended_at = now()
   where reminder_id = p_reminder_id
     and ended_at is null
     and member_id <> all (v_owners);

  insert into public.reminder_owners (reminder_id, family_id, member_id)
  select p_reminder_id, v_row.family_id, o
  from unnest(v_owners) o
  where not exists (
    select 1 from public.reminder_owners existing
    where existing.reminder_id = p_reminder_id
      and existing.member_id = o
      and existing.ended_at is null
  );

  perform private.write_audit(v_row.family_id, 'reminder.owners_changed', 'reminder', p_reminder_id,
    jsonb_build_object('owner_count', cardinality(v_owners)));
end;
$$;

create function public.set_reminder_manager(p_reminder_id uuid, p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.reminders;
begin
  perform private.require_protected_session();
  select * into v_row from public.reminders where id = p_reminder_id for update;
  if not found or v_row.lifecycle <> 'open'
     or v_row.source_document_id is not null
     or not private.is_record_steward('reminder', p_reminder_id) then
    perform private.deny();
  end if;
  if p_member_id is null or not exists (
    select 1 from public.family_members fm
    where fm.id = p_member_id and fm.family_id = v_row.family_id
  ) then
    perform private.deny();
  end if;
  if v_row.managed_by_member_id = p_member_id then
    return;
  end if;
  update public.reminders set managed_by_member_id = p_member_id where id = p_reminder_id;
  perform private.write_audit(v_row.family_id, 'reminder.manager_changed', 'reminder', p_reminder_id,
    jsonb_build_object('from_member_id', v_row.managed_by_member_id, 'to_member_id', p_member_id));
end;
$$;

create function public.update_family_reminder_settings(
  p_family_id uuid,
  p_timezone text,
  p_due_soon_days integer,
  p_notice_hour integer,
  p_notice_offsets integer[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offsets integer[];
begin
  perform private.require_protected_session();
  if not private.has_permission(p_family_id, 'manage_family') then
    perform private.deny();
  end if;
  if not private.is_valid_timezone(p_timezone) then
    raise exception 'Choose a valid timezone' using errcode = '22023';
  end if;
  if p_due_soon_days is null or p_due_soon_days not between 1 and 90 then
    raise exception 'Due-soon days must be between 1 and 90' using errcode = '22023';
  end if;
  if p_notice_hour is null or p_notice_hour not between 0 and 23 then
    raise exception 'Notice hour must be between 0 and 23' using errcode = '22023';
  end if;
  v_offsets := private.normalize_notice_offsets(p_notice_offsets);
  perform private.seed_family_reminder_settings(p_family_id);

  update public.family_reminder_settings
     set timezone = p_timezone,
         due_soon_days = p_due_soon_days,
         notice_hour = p_notice_hour
   where family_id = p_family_id;

  delete from public.family_reminder_notice_offsets where family_id = p_family_id;
  insert into public.family_reminder_notice_offsets (family_id, offset_days)
  select p_family_id, o from unnest(v_offsets) o;

  perform private.write_audit(p_family_id, 'family.reminder_settings_updated', 'family', p_family_id,
    jsonb_build_object('due_soon_days', p_due_soon_days, 'offset_count', cardinality(v_offsets)));
end;
$$;

-- -----------------------------------------------------------------------------
-- 10. Document RPCs keep generated reminders in lockstep. Version uploads do
--     not call these functions and therefore leave reminder history unchanged.
-- -----------------------------------------------------------------------------
create or replace function public.set_document_metadata(
  p_document_id uuid,
  p_description text default null,
  p_tags text[] default '{}',
  p_expires_on date default null,
  p_renewal_on date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
  v_description text;
  v_tags text[];
begin
  perform private.require_protected_session();
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found or not private.can_edit_document(p_document_id) then
    perform private.deny();
  end if;

  v_description := private.clean_document_description(p_description);
  v_tags := private.clean_document_tags(p_tags);
  perform private.check_document_dates(p_expires_on, p_renewal_on);

  update public.documents
     set description = v_description,
         tags = v_tags,
         expires_on = p_expires_on,
         renewal_on = p_renewal_on
   where id = p_document_id;

  perform private.sync_document_reminders(p_document_id);
  perform private.write_audit(
    v_doc.family_id,
    'document.metadata_updated',
    'document',
    p_document_id
  );
end;
$$;

create or replace function public.set_document_privacy(p_document_id uuid, p_privacy text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
begin
  perform private.require_protected_session();
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found or v_doc.archived_at is not null or not private.is_document_steward(p_document_id) then
    perform private.deny();
  end if;
  if p_privacy is null or p_privacy not in ('private', 'shared', 'family', 'admin_only') then
    raise exception 'Choose who can see this document' using errcode = '22023';
  end if;
  if v_doc.privacy = p_privacy then
    return;
  end if;
  update public.documents set privacy = p_privacy where id = p_document_id;
  perform private.sync_document_reminders(p_document_id);
  perform private.write_audit(v_doc.family_id, 'document.privacy_changed', 'document', p_document_id,
    jsonb_build_object('from', v_doc.privacy, 'to', p_privacy));
end;
$$;

create or replace function public.archive_document(p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
begin
  perform private.require_protected_session();
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found or v_doc.archived_at is not null
     or not private.is_document_steward(p_document_id)
     or not private.has_permission(v_doc.family_id, 'delete') then
    perform private.deny();
  end if;
  update public.documents set archived_at = now(), archived_by_user_id = auth.uid()
  where id = p_document_id;
  perform private.sync_document_reminders(p_document_id);
  perform private.write_audit(v_doc.family_id, 'document.archived', 'document', p_document_id);
end;
$$;

create or replace function public.set_document_owners(p_document_id uuid, p_owner_member_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
  v_owners uuid[];
begin
  perform private.require_protected_session();
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found or v_doc.archived_at is not null
     or not private.is_record_steward('document', p_document_id) then
    perform private.deny();
  end if;
  select coalesce(array_agg(distinct o), '{}') into v_owners from unnest(p_owner_member_ids) o;
  if cardinality(v_owners) = 0 or cardinality(v_owners) > 20 then
    raise exception 'Choose between 1 and 20 owners' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(v_owners) o
    where not exists (
      select 1 from public.family_members fm where fm.id = o and fm.family_id = v_doc.family_id
    )
  ) then
    perform private.deny();
  end if;

  update public.document_owners
     set ended_at = now()
   where document_id = p_document_id
     and ended_at is null
     and member_id <> all (v_owners);

  insert into public.document_owners (document_id, family_id, member_id)
  select p_document_id, v_doc.family_id, o
  from unnest(v_owners) o
  where not exists (
    select 1 from public.document_owners existing
    where existing.document_id = p_document_id
      and existing.member_id = o
      and existing.ended_at is null
  );

  perform private.sync_document_reminders(p_document_id);
  perform private.write_audit(v_doc.family_id, 'document.owners_changed', 'document', p_document_id,
    jsonb_build_object('owner_count', cardinality(v_owners)));
end;
$$;

create or replace function public.set_document_manager(p_document_id uuid, p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
begin
  perform private.require_protected_session();
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found or v_doc.archived_at is not null
     or not private.is_record_steward('document', p_document_id) then
    perform private.deny();
  end if;
  if p_member_id is null or not exists (
    select 1 from public.family_members fm
    where fm.id = p_member_id and fm.family_id = v_doc.family_id
  ) then
    perform private.deny();
  end if;
  if v_doc.managed_by_member_id = p_member_id then
    perform private.sync_document_reminders(p_document_id);
    return;
  end if;
  update public.documents set managed_by_member_id = p_member_id where id = p_document_id;
  perform private.sync_document_reminders(p_document_id);
  perform private.write_audit(v_doc.family_id, 'document.manager_changed', 'document', p_document_id,
    jsonb_build_object('from_member_id', v_doc.managed_by_member_id, 'to_member_id', p_member_id));
end;
$$;

create or replace function public.grant_record_access(
  p_record_type text,
  p_record_id uuid,
  p_grantee_member_id uuid,
  p_access_level text default 'view'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state record;
  v_me uuid;
  v_id uuid;
begin
  perform private.require_protected_session();
  select * into v_state from private.record_access_state(p_record_type, p_record_id);
  if not found or v_state.archived or not private.is_record_steward(p_record_type, p_record_id) then
    perform private.deny();
  end if;
  if p_record_type = 'reminder' and exists (
    select 1 from public.reminders r
    where r.id = p_record_id and r.source_document_id is not null
  ) then
    raise exception 'Share the document to share its reminders' using errcode = '22023';
  end if;
  if v_state.privacy <> 'shared' then
    raise exception 'Share this record before granting access' using errcode = '22023';
  end if;
  if p_access_level is null or p_access_level not in ('view', 'edit') then
    raise exception 'Choose view or edit access' using errcode = '22023';
  end if;
  v_me := private.current_member_id(v_state.family_id);
  if p_grantee_member_id is null or p_grantee_member_id = v_me then
    perform private.deny();
  end if;
  if not exists (
    select 1 from public.family_members fm
    where fm.id = p_grantee_member_id and fm.family_id = v_state.family_id
  ) then
    perform private.deny();
  end if;
  if not exists (
    select 1
      from public.family_memberships m
     where m.family_id = v_state.family_id
       and m.member_id = p_grantee_member_id
       and m.status = 'active'
  ) then
    perform private.deny();
  end if;

  select g.id into v_id
  from public.record_access_grants g
  where g.record_type = p_record_type
    and g.record_id = p_record_id
    and g.grantee_member_id = p_grantee_member_id
    and g.revoked_at is null
  for update;

  if v_id is null then
    insert into public.record_access_grants (
      family_id, record_type, record_id, grantee_member_id, access_level, granted_by_user_id
    ) values (
      v_state.family_id, p_record_type, p_record_id, p_grantee_member_id, p_access_level, auth.uid()
    )
    returning id into v_id;
  elsif (select access_level from public.record_access_grants where id = v_id) is distinct from p_access_level then
    update public.record_access_grants set access_level = p_access_level where id = v_id;
  else
    return v_id;
  end if;

  perform private.write_audit(
    v_state.family_id, 'record_access.granted', p_record_type, p_record_id,
    jsonb_build_object('grantee_member_id', p_grantee_member_id, 'access_level', p_access_level)
  );
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 11. Privileges
-- -----------------------------------------------------------------------------
revoke execute on function
  public.create_reminder(uuid, text, text, date, text, time, text, text, uuid[], uuid, integer[]),
  public.update_reminder(uuid, text, text, text, time, text, uuid, integer[]),
  public.reschedule_reminder(uuid, date),
  public.complete_reminder(uuid),
  public.dismiss_reminder(uuid),
  public.reopen_reminder(uuid),
  public.cancel_reminder(uuid),
  public.set_reminder_privacy(uuid, text),
  public.set_reminder_owners(uuid, uuid[]),
  public.set_reminder_manager(uuid, uuid),
  public.update_family_reminder_settings(uuid, text, integer, integer, integer[])
from public, anon, authenticated;

grant execute on function
  public.create_reminder(uuid, text, text, date, text, time, text, text, uuid[], uuid, integer[]),
  public.update_reminder(uuid, text, text, text, time, text, uuid, integer[]),
  public.reschedule_reminder(uuid, date),
  public.complete_reminder(uuid),
  public.dismiss_reminder(uuid),
  public.reopen_reminder(uuid),
  public.cancel_reminder(uuid),
  public.set_reminder_privacy(uuid, text),
  public.set_reminder_owners(uuid, uuid[]),
  public.set_reminder_manager(uuid, uuid),
  public.update_family_reminder_settings(uuid, text, integer, integer, integer[])
to authenticated;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.current_member_id(uuid),
  private.is_active_member(uuid),
  private.has_permission(uuid, text),
  private.my_permissions(uuid),
  private.can_view_record(uuid, text, uuid, text, uuid, uuid[]),
  private.can_edit_record(uuid, text, uuid, text, uuid, uuid[]),
  private.can_create_record(uuid, uuid),
  private.can_view_document(uuid),
  private.can_view_reminder(uuid),
  private.can_edit_reminder(uuid),
  private.is_record_steward(text, uuid),
  private.has_protected_session()
to authenticated;
