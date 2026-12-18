-- =============================================================================
-- Milestone 2 · Security review follow-ups.
--
-- 1. Linking a login to an existing person who had none (e.g. a parent added
--    without a login) no longer grants that login owner access by itself.
--    Anyone with manage_members can send such an invitation, so it would
--    otherwise let an admin link an address they control and read that
--    person's private records. Owner access to each record now waits until the
--    record's manager confirms it. The person's other access (family-wide
--    records, explicit shares) follows their role as usual.
-- 2. Cancelling an invitation, directly or by re-inviting the same email, is
--    subject to the escalation rule: only invitations for roles within your
--    own permissions.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1a. Track when a person's login was linked, and whether that happened after
--     the person already existed without one.
-- -----------------------------------------------------------------------------
alter table public.family_members
  add column linked_at timestamptz,
  add column owner_access_pending boolean not null default false;

update public.family_members set linked_at = created_at where linked_user_id is not null;

create function private.track_login_link()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.linked_at := case when new.linked_user_id is not null then now() end;
    new.owner_access_pending := false;
    return new;
  end if;
  if old.linked_user_id is null and new.linked_user_id is not null then
    new.linked_at := now();
    new.owner_access_pending := true;
  elsif new.linked_at is distinct from old.linked_at
     or new.owner_access_pending is distinct from old.owner_access_pending then
    raise exception 'Login link state cannot be changed directly' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger family_members_track_login_link before insert or update on public.family_members
  for each row execute function private.track_login_link();

-- -----------------------------------------------------------------------------
-- 1b. Per-record confirmations, given by the record's manager. A confirmation
--     vouches for one specific login: it is void if the person is ever linked
--     to a different one (e.g. after the original account is deleted).
-- -----------------------------------------------------------------------------
create table public.owner_access_confirmations (
  family_id uuid not null references public.families (id) on delete restrict,
  record_type text not null check (record_type ~ '^[a-z_]{2,40}$'),
  record_id uuid not null,
  member_id uuid not null,
  linked_user_id uuid not null references auth.users (id) on delete cascade,
  confirmed_by_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (record_type, record_id, member_id, linked_user_id),
  foreign key (member_id, family_id) references public.family_members (id, family_id)
    on delete restrict
);

create index owner_access_confirmations_member_idx
  on public.owner_access_confirmations (member_id);

revoke all on public.owner_access_confirmations from anon, authenticated;
grant select on public.owner_access_confirmations to authenticated;
alter table public.owner_access_confirmations enable row level security;

create policy "The person and the confirming manager read confirmations"
  on public.owner_access_confirmations
  for select to authenticated
  using (
    member_id = private.current_member_id(family_id)
    or (confirmed_by_user_id = (select auth.uid()) and private.is_active_member(family_id))
  );

-- How a record maps to its manager and legal owners. Every record table
-- (Milestone 3+) must add a branch to BOTH functions (the catalogue test
-- enforces this). Unknown record types return null, which confirm_owner_access
-- refuses; until record tables exist, nobody can confirm anything.
create function private.record_manager_id(p_record_type text, p_record_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return null;
end;
$$;

create function private.record_owner_ids(p_record_type text, p_record_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return null;
end;
$$;

-- True when the person is not waiting for confirmation, or the record's
-- manager has confirmed their CURRENT login. Unknown people, or a person from
-- another family, are never confirmed.
create function private.owner_access_confirmed(
  p_family_id uuid,
  p_record_type text,
  p_record_id uuid,
  p_member_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select not fm.owner_access_pending
        or exists (
             select 1 from public.owner_access_confirmations c
             where c.family_id = fm.family_id
               and c.record_type = p_record_type
               and c.record_id = p_record_id
               and c.member_id = fm.id
               and c.linked_user_id = fm.linked_user_id
           )
    from public.family_members fm
    where fm.id = p_member_id and fm.family_id = p_family_id
  ), false);
$$;

-- -----------------------------------------------------------------------------
-- 1c. Record helpers: owner access now requires the confirmation above.
--     Unchanged otherwise (see 20261218120100_access_control.sql).
-- -----------------------------------------------------------------------------
create or replace function private.can_view_record(
  p_family_id uuid,
  p_record_type text,
  p_record_id uuid,
  p_privacy text,
  p_managed_by_member_id uuid,
  p_owner_member_ids uuid[]
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_member uuid := private.current_member_id(p_family_id);
begin
  if v_member is null then
    return false;
  end if;
  if v_member = p_managed_by_member_id
     or (v_member = any (coalesce(p_owner_member_ids, '{}'))
         and private.owner_access_confirmed(p_family_id, p_record_type, p_record_id, v_member)) then
    return true;
  end if;
  if not private.has_permission(p_family_id, 'view') then
    return false;
  end if;
  return case p_privacy
    when 'family' then true
    when 'shared' then exists (
      select 1 from public.record_access_grants g
      where g.family_id = p_family_id
        and g.record_type = p_record_type
        and g.record_id = p_record_id
        and g.grantee_member_id = v_member
        and g.revoked_at is null
    )
    when 'admin_only' then private.has_permission(p_family_id, 'manage_family')
    else false
  end;
end;
$$;

create or replace function private.can_edit_record(
  p_family_id uuid,
  p_record_type text,
  p_record_id uuid,
  p_privacy text,
  p_managed_by_member_id uuid,
  p_owner_member_ids uuid[]
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_member uuid := private.current_member_id(p_family_id);
begin
  if v_member is null or not private.has_permission(p_family_id, 'edit') then
    return false;
  end if;
  if v_member = p_managed_by_member_id
     or (v_member = any (coalesce(p_owner_member_ids, '{}'))
         and private.owner_access_confirmed(p_family_id, p_record_type, p_record_id, v_member)) then
    return true;
  end if;
  return case p_privacy
    when 'family' then true
    when 'shared' then exists (
      select 1 from public.record_access_grants g
      where g.family_id = p_family_id
        and g.record_type = p_record_type
        and g.record_id = p_record_id
        and g.grantee_member_id = v_member
        and g.access_level = 'edit'
        and g.revoked_at is null
    )
    else false
  end;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1d. The record's manager confirms that a newly linked login really is the
--     legal owner they recorded. Every failure is the same generic denial.
-- -----------------------------------------------------------------------------
create function public.confirm_owner_access(p_record_type text, p_record_id uuid, p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_person public.family_members;
  v_me uuid;
  v_manager uuid;
  v_record_family uuid;
  v_inserted integer;
begin
  -- Locked so the login cannot be unlinked between the checks and the insert.
  select * into v_person from public.family_members where id = p_member_id for share;
  v_me := private.current_member_id(v_person.family_id);
  v_manager := private.record_manager_id(p_record_type, p_record_id);
  select family_id into v_record_family from public.family_members where id = v_manager;

  if v_person.id is null
     or v_person.linked_user_id is null
     or not v_person.owner_access_pending
     or v_me is null
     or v_me is distinct from v_manager
     or v_me = p_member_id
     or v_record_family is distinct from v_person.family_id
     or not (p_member_id = any (coalesce(private.record_owner_ids(p_record_type, p_record_id), '{}'))) then
    perform private.deny();
  end if;

  insert into public.owner_access_confirmations
    (family_id, record_type, record_id, member_id, linked_user_id, confirmed_by_user_id)
  values (v_person.family_id, p_record_type, p_record_id, p_member_id, v_person.linked_user_id, v_uid)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    perform private.write_audit(v_person.family_id, 'owner_access.confirmed', 'family_member', p_member_id,
      jsonb_build_object('record_type', p_record_type, 'record_id', p_record_id));
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Invitations: cancelling follows the escalation rule.
-- -----------------------------------------------------------------------------
create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_inv public.family_invitations;
begin
  -- Locked so a concurrent acceptance either finishes first (and this is
  -- refused) or waits for the cancellation.
  select * into v_inv from public.family_invitations
   where id = p_invitation_id and accepted_at is null and revoked_at is null
   for update;
  if v_inv.id is null or not private.has_permission(v_inv.family_id, 'manage_members') then
    perform private.deny();
  end if;
  if not private.role_within_my_permissions(v_inv.family_id, v_inv.role_id) then
    raise exception 'You cannot cancel an invitation with more access than your own' using errcode = '42501';
  end if;

  update public.family_invitations
     set revoked_at = now(), revoked_by_user_id = v_uid
   where id = p_invitation_id and accepted_at is null and revoked_at is null;

  perform private.write_audit(v_inv.family_id, 'invitation.revoked', 'family_invitation', p_invitation_id);
end;
$$;

create or replace function public.create_invitation(
  p_family_id uuid,
  p_email text,
  p_role_id uuid,
  p_member_id uuid default null,
  p_display_name text default null,
  p_relationship text default null,
  p_valid_days integer default 7
)
returns table (invitation_id uuid, invite_token text, invite_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_email text := lower(btrim(p_email));
  v_person public.family_members;
  v_token text;
  v_id uuid;
  v_expires timestamptz;
begin
  if not private.has_permission(p_family_id, 'manage_members') then
    perform private.deny();
  end if;
  if not private.role_within_my_permissions(p_family_id, p_role_id) then
    raise exception 'You cannot grant a role with more access than your own' using errcode = '42501';
  end if;
  if p_valid_days is null or p_valid_days not between 1 and 30 then
    raise exception 'Invitations must expire within 1 to 30 days' using errcode = '22023';
  end if;

  -- Serialise invitations to the same address in the same family, so the
  -- replacement check below always sees a concurrently created invitation
  -- instead of cancelling it unchecked.
  perform pg_advisory_xact_lock(hashtextextended('family_invitation:' || p_family_id || ':' || v_email, 0));

  if (select count(*) from public.family_invitations
      where family_id = p_family_id and accepted_at is null and revoked_at is null
        and expires_at > now()) >= 50 then
    raise exception 'Too many pending invitations' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.family_memberships m
    join auth.users u on u.id = m.user_id
    where m.family_id = p_family_id and m.status = 'active' and lower(u.email) = v_email
  ) then
    raise exception 'This person already has access to the family' using errcode = 'P0001';
  end if;

  if p_member_id is not null then
    select * into v_person from public.family_members
     where id = p_member_id and family_id = p_family_id;
    if v_person.id is null then
      perform private.deny();
    end if;
    if exists (select 1 from public.family_memberships
               where member_id = p_member_id and status = 'active') then
      raise exception 'This person already has access to the family' using errcode = 'P0001';
    end if;
    -- A person who has had a login can only ever be re-linked to that login.
    if v_person.linked_user_id is not null and not exists (
      select 1 from auth.users u where u.id = v_person.linked_user_id and lower(u.email) = v_email
    ) then
      raise exception 'This person is linked to a different account' using errcode = '42501';
    end if;
  elsif private.clean_text(p_display_name, 80) is null then
    raise exception 'A name is required for a new person' using errcode = '22023';
  end if;

  -- Re-inviting replaces the pending invitation, which counts as cancelling it.
  if exists (
    select 1 from public.family_invitations i
    where i.family_id = p_family_id and i.email = v_email
      and i.accepted_at is null and i.revoked_at is null
      and not private.role_within_my_permissions(p_family_id, i.role_id)
  ) then
    raise exception 'A pending invitation with more access than your own exists for this email'
      using errcode = '42501';
  end if;

  update public.family_invitations
     set revoked_at = now(), revoked_by_user_id = v_uid
   where family_id = p_family_id and email = v_email
     and accepted_at is null and revoked_at is null;

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := now() + make_interval(days => p_valid_days);

  insert into public.family_invitations (
    family_id, email, role_id, member_id, new_member_display_name, new_member_relationship,
    token_hash, invited_by_user_id, expires_at
  ) values (
    p_family_id, v_email, p_role_id, p_member_id,
    case when p_member_id is null then private.clean_text(p_display_name, 80) end,
    case when p_member_id is null then private.clean_text(p_relationship, 40) end,
    sha256(convert_to(v_token, 'UTF8')), v_uid, v_expires
  )
  returning id into v_id;

  perform private.write_audit(p_family_id, 'invitation.created', 'family_invitation', v_id,
    jsonb_build_object('role_id', p_role_id, 'links_existing_member', p_member_id is not null));

  return query select v_id, v_token, v_expires;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
revoke execute on function public.confirm_owner_access(text, uuid, uuid) from public, anon;
grant execute on function public.confirm_owner_access(text, uuid, uuid) to authenticated;

revoke execute on function
  private.track_login_link(),
  private.record_manager_id(text, uuid),
  private.record_owner_ids(text, uuid),
  private.owner_access_confirmed(uuid, text, uuid, uuid)
from public, anon, authenticated;
