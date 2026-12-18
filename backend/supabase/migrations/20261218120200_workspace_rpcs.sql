-- =============================================================================
-- Milestone 2 · Workspace RPCs. The only write path for identity tables.
--
-- Each function: requires a signed-in user, checks permissions in the target
-- family, enforces invariants, and writes an audit entry. Authorization
-- failures use one generic message so callers cannot probe for other
-- families' IDs.
--
-- Escalation rule: you can only hand out (or edit, or revoke) a role whose
-- permissions are a subset of your own, and you can never change your own role.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Internal helpers
-- -----------------------------------------------------------------------------
create function private.require_user()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'You need to sign in first' using errcode = '28000';
  end if;
  return v_uid;
end;
$$;

create function private.deny()
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Not allowed' using errcode = '42501';
end;
$$;

create function private.role_permissions_of(p_role_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(permission_key order by permission_key), '{}')
  from public.role_permissions where role_id = p_role_id;
$$;

-- True when the role exists for this family and grants nothing the caller lacks.
create function private.role_within_my_permissions(p_family_id uuid, p_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.roles r
    where r.id = p_role_id and (r.family_id is null or r.family_id = p_family_id)
  )
  and private.role_permissions_of(p_role_id) <@ private.my_permissions(p_family_id);
$$;

create function private.other_active_admins(p_family_id uuid, p_excluding_membership uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.family_memberships m
  join public.roles r on r.id = m.role_id
  where m.family_id = p_family_id
    and m.status = 'active'
    and r.kind = 'admin'
    and m.id <> p_excluding_membership;
$$;

create function private.clean_text(p_value text, p_max integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(btrim(p_value), p_max), '');
$$;

-- Ends an access period. People, legal ownership and records are untouched;
-- explicit sharing grants to the person are revoked so a later rejoin does not
-- silently restore them.
create function private.end_membership(p_membership_id uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_m public.family_memberships;
begin
  update public.family_memberships
     set status = 'revoked', revoked_at = now(), revoked_by_user_id = auth.uid()
   where id = p_membership_id and status = 'active'
  returning * into v_m;

  update public.record_access_grants
     set revoked_at = now(), revoked_by_user_id = auth.uid()
   where grantee_member_id = v_m.member_id and revoked_at is null;

  perform private.write_audit(v_m.family_id, p_action, 'family_membership', v_m.id,
    jsonb_build_object('member_id', v_m.member_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- Families
-- -----------------------------------------------------------------------------
create function public.create_family(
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
  v_uid uuid := private.require_user();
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

create function public.update_family(p_family_id uuid, p_name text, p_base_currency text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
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

-- -----------------------------------------------------------------------------
-- People
-- -----------------------------------------------------------------------------
-- A person without a login (child, elderly parent). They can still be a legal
-- owner; a login can be linked later through an invitation.
create function public.add_family_member(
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
  v_uid uuid := private.require_user();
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

create function public.update_family_member(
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
  v_uid uuid := private.require_user();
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

-- -----------------------------------------------------------------------------
-- Invitations
-- -----------------------------------------------------------------------------
create function public.create_invitation(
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

create function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_family uuid;
begin
  select family_id into v_family from public.family_invitations
   where id = p_invitation_id and accepted_at is null and revoked_at is null;
  if v_family is null or not private.has_permission(v_family, 'manage_members') then
    perform private.deny();
  end if;

  update public.family_invitations
     set revoked_at = now(), revoked_by_user_id = v_uid
   where id = p_invitation_id;

  perform private.write_audit(v_family, 'invitation.revoked', 'family_invitation', p_invitation_id);
end;
$$;

-- What an invitee may see before accepting. The token is the secret; the
-- invited email address is never returned.
create function public.get_invitation(p_token text)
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
  v_uid uuid := private.require_user();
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

create function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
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

-- -----------------------------------------------------------------------------
-- Memberships
-- -----------------------------------------------------------------------------
create function public.change_member_role(p_membership_id uuid, p_role_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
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

create function public.revoke_membership(p_membership_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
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

create function public.leave_family(p_family_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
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

-- -----------------------------------------------------------------------------
-- Custom roles
-- -----------------------------------------------------------------------------
create function private.validate_permission_set(p_family_id uuid, p_permissions text[])
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_clean text[];
begin
  select coalesce(array_agg(distinct p order by p), '{}') into v_clean
  from unnest(coalesce(p_permissions, '{}')) as p;

  if cardinality(v_clean) = 0 then
    raise exception 'A role needs at least one permission' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_clean) p
             where not exists (select 1 from public.permissions where key = p)) then
    raise exception 'Unknown permission' using errcode = '22023';
  end if;
  if not v_clean <@ private.my_permissions(p_family_id) then
    raise exception 'You cannot grant permissions you do not have' using errcode = '42501';
  end if;
  return v_clean;
end;
$$;

create function public.create_custom_role(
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
  perform private.require_user();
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

create function public.update_custom_role(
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
  v_uid uuid := private.require_user();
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

-- -----------------------------------------------------------------------------
-- Read helper for the UI: which actions to offer. The database still checks
-- every action; hiding a button is only a convenience.
-- -----------------------------------------------------------------------------
create function public.get_my_permissions(p_family_id uuid)
returns text[]
language sql
stable
security invoker
set search_path = ''
as $$
  select private.my_permissions(p_family_id);
$$;

-- -----------------------------------------------------------------------------
-- Execute privileges: signed-in users only.
-- -----------------------------------------------------------------------------
revoke execute on function
  public.create_family(text, text, text),
  public.update_family(uuid, text, text),
  public.add_family_member(uuid, text, text),
  public.update_family_member(uuid, text, text),
  public.create_invitation(uuid, text, uuid, uuid, text, text, integer),
  public.revoke_invitation(uuid),
  public.get_invitation(text),
  public.accept_invitation(text),
  public.change_member_role(uuid, uuid),
  public.revoke_membership(uuid),
  public.leave_family(uuid),
  public.create_custom_role(uuid, text, text[], text),
  public.update_custom_role(uuid, text, text[], text),
  public.get_my_permissions(uuid)
from public, anon;

grant execute on function
  public.create_family(text, text, text),
  public.update_family(uuid, text, text),
  public.add_family_member(uuid, text, text),
  public.update_family_member(uuid, text, text),
  public.create_invitation(uuid, text, uuid, uuid, text, text, integer),
  public.revoke_invitation(uuid),
  public.get_invitation(text),
  public.accept_invitation(text),
  public.change_member_role(uuid, uuid),
  public.revoke_membership(uuid),
  public.leave_family(uuid),
  public.create_custom_role(uuid, text, text[], text),
  public.update_custom_role(uuid, text, text[], text),
  public.get_my_permissions(uuid)
to authenticated;

-- New private helpers from this migration stay internal.
revoke execute on all functions in schema private from public;
grant execute on function
  private.current_member_id(uuid),
  private.is_active_member(uuid),
  private.has_permission(uuid, text),
  private.my_permissions(uuid),
  private.can_view_record(uuid, text, uuid, text, uuid, uuid[]),
  private.can_edit_record(uuid, text, uuid, text, uuid, uuid[]),
  private.can_create_record(uuid, uuid)
to authenticated;
