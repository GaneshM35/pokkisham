-- =============================================================================
-- Phase 4A · Mandatory TOTP before protected family data.
--
-- private.require_user() still means only that a user is signed in.
-- private.require_protected_session() additionally requires JWT aal2 and a
-- verified TOTP factor that still exists. Missing aal is aal1.
--
-- Security-definer RPCs bypass RLS, so every protected RPC calls the gate.
-- Restrictive policies cover every protected table and every command, in case
-- a later grant opens a direct write. Own-profile access stays available at
-- AAL1. Family privacy, steward and grant rules are unchanged after AAL2.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Assurance helpers
-- -----------------------------------------------------------------------------
create function private.session_aal()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(nullif(auth.jwt() ->> 'aal', ''), 'aal1');
$$;

-- Live factor check. A token that still says aal2 is not enough after the
-- factor has been removed.
create function private.has_verified_totp()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and exists (
       select 1
       from auth.mfa_factors f
       where f.user_id = auth.uid()
         and f.factor_type::text = 'totp'
         and f.status::text = 'verified'
     );
$$;

create function private.has_protected_session()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and private.session_aal() = 'aal2'
     and private.has_verified_totp();
$$;

create function private.require_protected_session()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if not private.has_protected_session() then
    raise exception 'Confirm your authenticator to continue' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- Membership and record helpers fail closed without a protected session.
-- Privacy rules themselves are unchanged.
-- -----------------------------------------------------------------------------
create or replace function private.current_member_id(p_family_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.member_id
  from public.family_memberships m
  where m.family_id = p_family_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and private.has_protected_session();
$$;

create or replace function private.is_active_member(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_protected_session()
     and exists (
       select 1 from public.family_memberships m
       where m.family_id = p_family_id
         and m.user_id = (select auth.uid())
         and m.status = 'active'
     );
$$;

create or replace function private.has_permission(p_family_id uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_protected_session()
     and exists (
       select 1
       from public.family_memberships m
       join public.role_permissions rp on rp.role_id = m.role_id
       where m.family_id = p_family_id
         and m.user_id = (select auth.uid())
         and m.status = 'active'
         and rp.permission_key = p_permission
     );
$$;

create or replace function private.my_permissions(p_family_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not private.has_protected_session() then '{}'::text[]
    else coalesce((
      select array_agg(rp.permission_key order by rp.permission_key)
      from public.family_memberships m
      join public.role_permissions rp on rp.role_id = m.role_id
      where m.family_id = p_family_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
    ), '{}')
  end;
$$;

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
  if not private.has_protected_session() or v_member is null then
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
  if not private.has_protected_session()
     or v_member is null
     or not private.has_permission(p_family_id, 'edit') then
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

create or replace function private.can_create_record(p_family_id uuid, p_managed_by_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_protected_session()
     and private.has_permission(p_family_id, 'create')
     and private.current_member_id(p_family_id) = p_managed_by_member_id;
$$;

create or replace function private.is_record_steward(p_record_type text, p_record_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_manager uuid := private.record_manager_id(p_record_type, p_record_id);
  v_family uuid;
  v_member uuid;
begin
  if not private.has_protected_session() or v_manager is null then
    return false;
  end if;
  select family_id into v_family from public.family_members where id = v_manager;
  v_member := private.current_member_id(v_family);
  if v_member is null then
    return false;
  end if;
  return v_member = v_manager
    or (v_member = any (coalesce(private.record_owner_ids(p_record_type, p_record_id), '{}'))
        and private.owner_access_confirmed(v_family, p_record_type, p_record_id, v_member));
end;
$$;

create or replace function private.can_view_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_protected_session()
     and coalesce((
       select case
         when d.archived_at is not null then private.is_document_steward(d.id)
         else private.can_view_record(d.family_id, 'document', d.id, d.privacy,
                                      d.managed_by_member_id, private.document_owner_ids(d.id))
       end
       from public.documents d
       where d.id = p_document_id
     ), false);
$$;

create or replace function private.can_edit_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_protected_session()
     and coalesce((
       select d.archived_at is null
          and private.can_edit_record(d.family_id, 'document', d.id, d.privacy,
                                      d.managed_by_member_id, private.document_owner_ids(d.id))
       from public.documents d
       where d.id = p_document_id
     ), false);
$$;

create or replace function private.is_document_steward(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_protected_session()
     and private.is_record_steward('document', p_document_id);
$$;

-- get_my_permissions must demand the protected session itself. An empty
-- permission list would look like a successful read. It is security definer
-- so the gate can stay ungranted to clients; it still returns only auth.uid().
drop function public.get_my_permissions(uuid);

create function public.get_my_permissions(p_family_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_protected_session();
  return private.my_permissions(p_family_id);
end;
$$;

revoke execute on function public.get_my_permissions(uuid) from public, anon;
grant execute on function public.get_my_permissions(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Protected RPCs. Bodies are the current definitions, with the MFA gate in
-- place of the authentication-only check.
-- -----------------------------------------------------------------------------
-- public.create_family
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

  perform private.write_audit(v_family, 'family.created', 'family', v_family);
  perform private.write_audit(v_family, 'membership.joined', 'family_membership', v_membership,
    jsonb_build_object('via', 'family_created'));
  return v_family;
end;
$$;

-- public.update_family
create or replace function public.update_family(p_family_id uuid, p_name text, p_base_currency text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_protected_session();
  if not private.has_permission(p_family_id, 'manage_family') then
    perform private.deny();
  end if;

  update public.families
     set name = private.clean_text(p_name, 80),
         base_currency = upper(btrim(p_base_currency))
   where id = p_family_id;

  perform private.write_audit(p_family_id, 'family.updated', 'family', p_family_id);
end;
$$;

-- public.add_family_member
create or replace function public.add_family_member(
  p_family_id uuid,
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
  v_member uuid;
begin
  if not private.has_permission(p_family_id, 'manage_members') then
    perform private.deny();
  end if;

  insert into public.family_members (family_id, display_name, relationship, created_by_user_id)
  values (p_family_id, private.clean_text(p_display_name, 80), private.clean_text(p_relationship, 40), v_uid)
  returning id into v_member;

  perform private.write_audit(p_family_id, 'member.added', 'family_member', v_member);
  return v_member;
end;
$$;

-- public.update_family_member
create or replace function public.update_family_member(
  p_member_id uuid,
  p_display_name text,
  p_relationship text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
  v_person public.family_members;
begin
  select * into v_person from public.family_members where id = p_member_id;
  if v_person.id is null
     or not private.is_active_member(v_person.family_id)
     or not (v_person.linked_user_id = v_uid
             or private.has_permission(v_person.family_id, 'manage_members')) then
    perform private.deny();
  end if;

  update public.family_members
     set display_name = private.clean_text(p_display_name, 80),
         relationship = private.clean_text(p_relationship, 40)
   where id = p_member_id;

  perform private.write_audit(v_person.family_id, 'member.updated', 'family_member', p_member_id);
end;
$$;

-- public.create_invitation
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
  v_uid uuid := private.require_protected_session();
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

-- public.revoke_invitation
create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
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

-- public.get_invitation
create or replace function public.get_invitation(p_token text)
returns table (
  family_name text,
  role_name text,
  invited_by_name text,
  expires_at timestamptz,
  status text,
  email_matches boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
begin
  return query
  select
    f.name,
    r.name,
    coalesce(
      (select fm.display_name from public.family_members fm
        where fm.family_id = i.family_id and fm.linked_user_id = i.invited_by_user_id),
      'A family admin'
    ),
    i.expires_at,
    case
      when i.accepted_at is not null then 'accepted'
      when i.revoked_at is not null then 'revoked'
      when i.expires_at <= now() then 'expired'
      else 'pending'
    end,
    exists (select 1 from auth.users u where u.id = v_uid and lower(u.email) = i.email)
  from public.family_invitations i
  join public.families f on f.id = i.family_id
  join public.roles r on r.id = i.role_id
  where i.token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'));
end;
$$;

-- public.accept_invitation
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
  v_user auth.users;
  v_inv public.family_invitations;
  v_existing uuid;
  v_linked uuid;
  v_member uuid;
  v_membership uuid;
begin
  select * into v_inv from public.family_invitations
   where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'))
   for update;

  if v_inv.id is null then
    raise exception 'Invitation not found' using errcode = 'P0002';
  elsif v_inv.accepted_at is not null then
    raise exception 'This invitation has already been used' using errcode = 'P0001';
  elsif v_inv.revoked_at is not null then
    raise exception 'This invitation was cancelled' using errcode = 'P0001';
  elsif v_inv.expires_at <= now() then
    raise exception 'This invitation has expired' using errcode = 'P0001';
  end if;

  select * into v_user from auth.users where id = v_uid;
  if v_user.email_confirmed_at is null then
    raise exception 'Confirm your email address before accepting an invitation' using errcode = '42501';
  end if;
  if lower(v_user.email) is distinct from v_inv.email then
    raise exception 'This invitation was sent to a different email address' using errcode = '42501';
  end if;

  if exists (select 1 from public.family_memberships
             where family_id = v_inv.family_id and user_id = v_uid and status = 'active') then
    raise exception 'You are already a member of this family' using errcode = 'P0001';
  end if;

  select id into v_existing from public.family_members
   where family_id = v_inv.family_id and linked_user_id = v_uid;

  if v_inv.member_id is not null then
    if v_existing is not null and v_existing <> v_inv.member_id then
      raise exception 'You are already linked to a different person in this family' using errcode = '42501';
    end if;
    select linked_user_id into v_linked from public.family_members
     where id = v_inv.member_id for update;
    if v_linked is not null and v_linked <> v_uid then
      raise exception 'This person is linked to a different account' using errcode = '42501';
    end if;
    update public.family_members set linked_user_id = v_uid
     where id = v_inv.member_id and linked_user_id is null;
    v_member := v_inv.member_id;
  elsif v_existing is not null then
    -- Rejoining: reconnect to the same person, so legal ownership is unchanged.
    v_member := v_existing;
  else
    insert into public.family_members (family_id, display_name, relationship, linked_user_id, created_by_user_id)
    values (v_inv.family_id, v_inv.new_member_display_name, v_inv.new_member_relationship, v_uid, v_inv.invited_by_user_id)
    returning id into v_member;
  end if;

  insert into public.family_memberships (family_id, user_id, member_id, role_id)
  values (v_inv.family_id, v_uid, v_member, v_inv.role_id)
  returning id into v_membership;

  update public.family_invitations
     set accepted_at = now(), accepted_by_user_id = v_uid
   where id = v_inv.id;

  perform private.write_audit(v_inv.family_id, 'membership.joined', 'family_membership', v_membership,
    jsonb_build_object('via', 'invitation', 'invitation_id', v_inv.id, 'member_id', v_member));
  return v_inv.family_id;
end;
$$;

-- public.change_member_role
create or replace function public.change_member_role(p_membership_id uuid, p_role_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
  v_m public.family_memberships;
begin
  select * into v_m from public.family_memberships
   where id = p_membership_id and status = 'active' for update;
  if v_m.id is null or not private.has_permission(v_m.family_id, 'manage_members') then
    perform private.deny();
  end if;
  if v_m.user_id = v_uid then
    raise exception 'You cannot change your own role' using errcode = '42501';
  end if;
  if not private.role_within_my_permissions(v_m.family_id, v_m.role_id)
     or not private.role_within_my_permissions(v_m.family_id, p_role_id) then
    raise exception 'You cannot manage a role with more access than your own' using errcode = '42501';
  end if;
  if (select kind from public.roles where id = v_m.role_id) = 'admin'
     and (select kind from public.roles where id = p_role_id) <> 'admin'
     and private.other_active_admins(v_m.family_id, v_m.id) = 0 then
    raise exception 'A family must keep at least one Family Admin' using errcode = 'P0001';
  end if;

  update public.family_memberships set role_id = p_role_id where id = v_m.id;

  perform private.write_audit(v_m.family_id, 'membership.role_changed', 'family_membership', v_m.id,
    jsonb_build_object('from_role_id', v_m.role_id, 'to_role_id', p_role_id));
end;
$$;

-- public.revoke_membership
create or replace function public.revoke_membership(p_membership_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
  v_m public.family_memberships;
begin
  select * into v_m from public.family_memberships
   where id = p_membership_id and status = 'active' for update;
  if v_m.id is null or not private.has_permission(v_m.family_id, 'manage_members') then
    perform private.deny();
  end if;
  if v_m.user_id = v_uid then
    raise exception 'Use "leave family" to remove yourself' using errcode = '42501';
  end if;
  if not private.role_within_my_permissions(v_m.family_id, v_m.role_id) then
    raise exception 'You cannot manage a role with more access than your own' using errcode = '42501';
  end if;
  if (select kind from public.roles where id = v_m.role_id) = 'admin'
     and private.other_active_admins(v_m.family_id, v_m.id) = 0 then
    raise exception 'A family must keep at least one Family Admin' using errcode = 'P0001';
  end if;

  perform private.end_membership(v_m.id, 'membership.revoked');
end;
$$;

-- public.leave_family
create or replace function public.leave_family(p_family_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
  v_m public.family_memberships;
begin
  select * into v_m from public.family_memberships
   where family_id = p_family_id and user_id = v_uid and status = 'active' for update;
  if v_m.id is null then
    perform private.deny();
  end if;
  if (select kind from public.roles where id = v_m.role_id) = 'admin'
     and private.other_active_admins(p_family_id, v_m.id) = 0 then
    raise exception 'Make someone else a Family Admin before leaving' using errcode = 'P0001';
  end if;

  perform private.end_membership(v_m.id, 'membership.left');
end;
$$;

-- public.create_custom_role
create or replace function public.create_custom_role(
  p_family_id uuid,
  p_name text,
  p_permissions text[],
  p_description text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_perms text[];
  v_role uuid;
begin
  perform private.require_protected_session();
  if not private.has_permission(p_family_id, 'manage_roles') then
    perform private.deny();
  end if;
  v_perms := private.validate_permission_set(p_family_id, p_permissions);

  insert into public.roles (family_id, kind, name, description)
  values (p_family_id, 'custom', private.clean_text(p_name, 60), private.clean_text(p_description, 200))
  returning id into v_role;

  insert into public.role_permissions (role_id, permission_key)
  select v_role, unnest(v_perms);

  perform private.write_audit(p_family_id, 'role.created', 'role', v_role,
    jsonb_build_object('permissions', to_jsonb(v_perms)));
  return v_role;
end;
$$;

-- public.update_custom_role
create or replace function public.update_custom_role(
  p_role_id uuid,
  p_name text,
  p_permissions text[],
  p_description text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
  v_role public.roles;
  v_before text[];
  v_perms text[];
begin
  select * into v_role from public.roles where id = p_role_id and kind = 'custom';
  if v_role.id is null or not private.has_permission(v_role.family_id, 'manage_roles') then
    perform private.deny();
  end if;
  if exists (select 1 from public.family_memberships
             where role_id = p_role_id and user_id = v_uid and status = 'active') then
    raise exception 'You cannot edit a role you hold' using errcode = '42501';
  end if;
  v_before := private.role_permissions_of(p_role_id);
  if not v_before <@ private.my_permissions(v_role.family_id) then
    raise exception 'You cannot manage a role with more access than your own' using errcode = '42501';
  end if;
  v_perms := private.validate_permission_set(v_role.family_id, p_permissions);

  update public.roles
     set name = private.clean_text(p_name, 60), description = private.clean_text(p_description, 200)
   where id = p_role_id;
  delete from public.role_permissions where role_id = p_role_id;
  insert into public.role_permissions (role_id, permission_key)
  select p_role_id, unnest(v_perms);

  perform private.write_audit(v_role.family_id, 'role.updated', 'role', p_role_id,
    jsonb_build_object('before', to_jsonb(v_before), 'after', to_jsonb(v_perms)));
end;
$$;

-- public.confirm_owner_access
create or replace function public.confirm_owner_access(p_record_type text, p_record_id uuid, p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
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

-- public.create_document
create or replace function public.create_document(
  p_family_id uuid,
  p_title text,
  p_category text,
  p_privacy text default 'private',
  p_owner_member_ids uuid[] default null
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
  v_id uuid;
begin
  perform private.require_protected_session();
  v_manager := private.current_member_id(p_family_id);
  if v_manager is null or not private.can_create_record(p_family_id, v_manager) then
    perform private.deny();
  end if;
  if v_title is null then
    raise exception 'Give the document a title' using errcode = '22023';
  end if;
  if p_category is null or p_category not in (
    'identity', 'insurance', 'property', 'investment', 'banking', 'tax', 'medical', 'legal', 'other'
  ) then
    raise exception 'Choose a document category' using errcode = '22023';
  end if;
  if p_privacy is null or p_privacy not in ('private', 'shared', 'family', 'admin_only') then
    raise exception 'Choose who can see this document' using errcode = '22023';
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

  insert into public.documents (family_id, title, category, privacy, managed_by_member_id, created_by_user_id)
  values (p_family_id, v_title, p_category, p_privacy, v_manager, auth.uid())
  returning id into v_id;

  insert into public.document_owners (document_id, family_id, member_id)
  select v_id, p_family_id, o from unnest(v_owners) o;

  perform private.write_audit(p_family_id, 'document.created', 'document', v_id,
    jsonb_build_object('owner_count', cardinality(v_owners)));
  return v_id;
end;
$$;

-- public.begin_document_version
create or replace function public.begin_document_version(
  p_document_id uuid,
  p_declared_mime_type text,
  p_declared_size_bytes bigint,
  p_original_filename text default null,
  p_version_label text default null,
  p_effective_from date default null,
  p_effective_to date default null,
  p_make_current boolean default true
)
returns table (version_id uuid, version_number integer, object_path text, upload_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_doc public.documents;
  v_number integer;
  v_id uuid := gen_random_uuid();
  v_path text;
  v_filename text := private.clean_text(
    regexp_replace(coalesce(p_original_filename, ''), '[/\\[:cntrl:]]', '_', 'g'), 200);
  v_expires timestamptz := now() + interval '15 minutes';
begin
  perform private.require_protected_session();
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found or not private.can_edit_document(p_document_id) then
    perform private.deny();
  end if;
  if p_declared_mime_type is null or p_declared_mime_type not in (
    'application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/heif'
  ) then
    raise exception 'Upload a PDF, JPEG, PNG or HEIC file' using errcode = '22023';
  end if;
  if p_declared_size_bytes is null or p_declared_size_bytes < 1 or p_declared_size_bytes > 20971520 then
    raise exception 'Files can be up to 20 MB' using errcode = '22023';
  end if;
  if p_effective_from is not null and p_effective_to is not null and p_effective_to < p_effective_from then
    raise exception 'The end date must be on or after the start date' using errcode = '22023';
  end if;
  if (select count(*) from public.document_versions v
      where v.document_id = p_document_id and v.status = 'pending' and v.upload_expires_at > now()) >= 3 then
    raise exception 'Finish the uploads already in progress first' using errcode = 'P0001';
  end if;

  select coalesce(max(v.version_number), 0) + 1 into v_number
  from public.document_versions v where v.document_id = p_document_id;
  v_path := v_doc.family_id || '/' || v_doc.id || '/' || v_id;

  insert into public.document_versions (
    id, document_id, family_id, version_number, object_path, declared_mime_type,
    declared_size_bytes, original_filename, version_label, effective_from, effective_to,
    make_current, uploaded_by_user_id, upload_expires_at
  ) values (
    v_id, v_doc.id, v_doc.family_id, v_number, v_path, p_declared_mime_type,
    p_declared_size_bytes, v_filename, private.clean_text(p_version_label, 80),
    p_effective_from, p_effective_to, coalesce(p_make_current, true), auth.uid(), v_expires
  );

  return query select v_id, v_number, v_path, v_expires;
end;
$$;

-- public.set_current_document_version
create or replace function public.set_current_document_version(p_document_id uuid, p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
  v_from integer;
  v_to integer;
begin
  perform private.require_protected_session();
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found or not private.can_edit_document(p_document_id) then
    perform private.deny();
  end if;
  select v.version_number into v_to from public.document_versions v
  where v.id = p_version_id and v.document_id = p_document_id and v.status = 'available';
  if v_to is null then
    perform private.deny();
  end if;
  if v_doc.current_version_id = p_version_id then
    return;
  end if;
  select v.version_number into v_from from public.document_versions v where v.id = v_doc.current_version_id;

  update public.documents set current_version_id = p_version_id where id = p_document_id;
  perform private.write_audit(v_doc.family_id, 'document.current_version_changed', 'document',
    p_document_id, jsonb_build_object('from_version', v_from, 'to_version', v_to));
end;
$$;

-- public.update_document
create or replace function public.update_document(p_document_id uuid, p_title text, p_category text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
  v_title text := private.clean_text(p_title, 120);
begin
  perform private.require_protected_session();
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found or not private.can_edit_document(p_document_id) then
    perform private.deny();
  end if;
  if v_title is null then
    raise exception 'Give the document a title' using errcode = '22023';
  end if;
  if p_category is null or p_category not in (
    'identity', 'insurance', 'property', 'investment', 'banking', 'tax', 'medical', 'legal', 'other'
  ) then
    raise exception 'Choose a document category' using errcode = '22023';
  end if;
  update public.documents set title = v_title, category = p_category where id = p_document_id;
  perform private.write_audit(v_doc.family_id, 'document.updated', 'document', p_document_id);
end;
$$;

-- public.set_document_privacy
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
  perform private.write_audit(v_doc.family_id, 'document.privacy_changed', 'document', p_document_id,
    jsonb_build_object('from', v_doc.privacy, 'to', p_privacy));
end;
$$;

-- public.archive_document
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
  perform private.write_audit(v_doc.family_id, 'document.archived', 'document', p_document_id);
end;
$$;

-- public.authorize_document_download
create or replace function public.authorize_document_download(p_version_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.document_versions;
begin
  perform private.require_protected_session();
  select * into v_version from public.document_versions where id = p_version_id;
  if not found or v_version.status <> 'available' or not private.can_view_document(v_version.document_id) then
    perform private.deny();
  end if;
  perform private.write_audit(v_version.family_id, 'document.downloaded', 'document',
    v_version.document_id, jsonb_build_object('version', v_version.version_number));
  return v_version.object_path;
end;
$$;

-- public.grant_record_access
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

-- public.revoke_record_access
create or replace function public.revoke_record_access(p_grant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant public.record_access_grants;
begin
  perform private.require_protected_session();
  select * into v_grant from public.record_access_grants where id = p_grant_id for update;
  if not found or v_grant.revoked_at is not null
     or not private.is_record_steward(v_grant.record_type, v_grant.record_id) then
    perform private.deny();
  end if;
  update public.record_access_grants
     set revoked_at = now(), revoked_by_user_id = auth.uid()
   where id = p_grant_id;
  perform private.write_audit(
    v_grant.family_id, 'record_access.revoked', v_grant.record_type, v_grant.record_id,
    jsonb_build_object('grantee_member_id', v_grant.grantee_member_id)
  );
end;
$$;

-- public.set_document_owners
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

  perform private.write_audit(v_doc.family_id, 'document.owners_changed', 'document', p_document_id,
    jsonb_build_object('owner_count', cardinality(v_owners)));
end;
$$;

-- public.set_document_manager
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
    return;
  end if;
  update public.documents set managed_by_member_id = p_member_id where id = p_document_id;
  perform private.write_audit(v_doc.family_id, 'document.manager_changed', 'document', p_document_id,
    jsonb_build_object('from_member_id', v_doc.managed_by_member_id, 'to_member_id', p_member_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- Restrictive MFA policies. They AND with the existing privacy policies and
-- cover SELECT, INSERT, UPDATE and DELETE.
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'families',
    'family_members',
    'permissions',
    'roles',
    'role_permissions',
    'family_memberships',
    'family_invitations',
    'record_access_grants',
    'audit_logs',
    'owner_access_confirmations',
    'documents',
    'document_owners',
    'document_versions'
  ]
  loop
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated
         using (private.has_protected_session())
         with check (private.has_protected_session())',
      'Require a protected session',
      t
    );
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Service-role document completion. Clients cannot call act_as. The Edge
-- Function has already verified the user token and refused AAL1. act_as
-- restores aal2 only when that user still has a verified TOTP factor, then
-- the existing uploader, edit and privacy checks run unchanged.
-- -----------------------------------------------------------------------------
create or replace function private.act_as(p_user_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_user_id is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (
    select 1
    from auth.mfa_factors f
    where f.user_id = p_user_id
      and f.factor_type::text = 'totp'
      and f.status::text = 'verified'
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', p_user_id, 'role', 'authenticated', 'aal', 'aal2')::text,
    true
  );
end;
$$;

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
  private.is_record_steward(text, uuid),
  private.has_protected_session()
to authenticated;
