-- =============================================================================
-- Milestone 2 · Authorization helpers, RLS policies and table privileges.
--
-- Rules (docs/security/security-model.md):
--   * Every check starts from an ACTIVE membership of the caller in that family.
--     No membership → no access, whatever role the caller holds elsewhere.
--   * Administration permissions never imply data access. There is no admin
--     override anywhere in record visibility.
--   * Clients may only SELECT. All writes go through RPCs (next migration),
--     except a user editing their own display name.
-- =============================================================================

grant usage on schema private to authenticated;
revoke execute on all functions in schema private from public;
alter default privileges in schema private revoke execute on functions from public;

-- -----------------------------------------------------------------------------
-- Membership helpers. security definer so policies can consult memberships
-- without recursing into their own RLS. All are scoped to auth.uid().
-- -----------------------------------------------------------------------------
create function private.current_member_id(p_family_id uuid)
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
    and m.status = 'active';
$$;

create function private.is_active_member(p_family_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.family_memberships m
    where m.family_id = p_family_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  );
$$;

create function private.has_permission(p_family_id uuid, p_permission text)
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
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and rp.permission_key = p_permission
  );
$$;

create function private.my_permissions(p_family_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(rp.permission_key order by rp.permission_key), '{}')
  from public.family_memberships m
  join public.role_permissions rp on rp.role_id = m.role_id
  where m.family_id = p_family_id
    and m.user_id = (select auth.uid())
    and m.status = 'active';
$$;

-- -----------------------------------------------------------------------------
-- Record-level helpers used by every family-owned record table (Milestone 3+).
--
--   private     owners + manager only
--   shared      owners + manager + members with an active grant (and `view`)
--   family      owners + manager + active members with `view`
--   admin_only  owners + manager + members with `view` AND `manage_family`
--               (the owner opts in by choosing this level; never a default)
--
-- Owners and the manager always see their own records while their membership
-- is active. Everyone else additionally needs the `view` data permission.
-- -----------------------------------------------------------------------------
create function private.can_view_record(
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
  if v_member = p_managed_by_member_id or v_member = any (coalesce(p_owner_member_ids, '{}')) then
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

create function private.can_edit_record(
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
  if v_member = p_managed_by_member_id or v_member = any (coalesce(p_owner_member_ids, '{}')) then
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

-- Creating a record: needs `create`, and the caller must be its manager.
-- Owners may be any person in the same family (enforced by composite FKs).
create function private.can_create_record(p_family_id uuid, p_managed_by_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission(p_family_id, 'create')
     and private.current_member_id(p_family_id) = p_managed_by_member_id;
$$;

grant execute on function
  private.current_member_id(uuid),
  private.is_active_member(uuid),
  private.has_permission(uuid, text),
  private.my_permissions(uuid),
  private.can_view_record(uuid, text, uuid, text, uuid, uuid[]),
  private.can_edit_record(uuid, text, uuid, text, uuid, uuid[]),
  private.can_create_record(uuid, uuid)
to authenticated;

-- -----------------------------------------------------------------------------
-- Table privileges. Supabase grants ALL on public tables to anon and
-- authenticated by default; start from nothing and add back only reads.
-- -----------------------------------------------------------------------------
revoke all on
  public.user_profiles,
  public.families,
  public.family_members,
  public.permissions,
  public.roles,
  public.role_permissions,
  public.family_memberships,
  public.family_invitations,
  public.record_access_grants,
  public.audit_logs
from anon, authenticated;

grant select on
  public.user_profiles,
  public.families,
  public.family_members,
  public.permissions,
  public.roles,
  public.role_permissions,
  public.family_memberships,
  public.record_access_grants,
  public.audit_logs
to authenticated;

grant update (display_name) on public.user_profiles to authenticated;

-- Invitations: everything except the token hash.
grant select (
  id, family_id, email, role_id, member_id, new_member_display_name, new_member_relationship,
  invited_by_user_id, expires_at, accepted_at, accepted_by_user_id, revoked_at,
  revoked_by_user_id, created_at, updated_at
) on public.family_invitations to authenticated;

-- -----------------------------------------------------------------------------
-- Row Level Security.
-- -----------------------------------------------------------------------------
alter table public.user_profiles enable row level security;
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.family_memberships enable row level security;
alter table public.family_invitations enable row level security;
alter table public.record_access_grants enable row level security;
alter table public.audit_logs enable row level security;

-- Profiles are private to their user. Names inside a family come from
-- family_members, so nobody needs to read another user's profile.
create policy "Users read their own profile" on public.user_profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy "Users update their own profile" on public.user_profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Active members read their family" on public.families
  for select to authenticated
  using (private.is_active_member(id));

create policy "Active members read people in their family" on public.family_members
  for select to authenticated
  using (private.is_active_member(family_id));

create policy "Signed-in users read the permission catalogue" on public.permissions
  for select to authenticated
  using (true);

create policy "Read system roles and own families' custom roles" on public.roles
  for select to authenticated
  using (family_id is null or private.is_active_member(family_id));

create policy "Read permissions of visible roles" on public.role_permissions
  for select to authenticated
  using (
    exists (
      select 1 from public.roles r
      where r.id = role_id
        and (r.family_id is null or private.is_active_member(r.family_id))
    )
  );

-- Own memberships in any state (so a user can see they were removed);
-- active memberships of families they belong to; full history for managers.
create policy "Read memberships" on public.family_memberships
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (status = 'active' and private.is_active_member(family_id))
    or private.has_permission(family_id, 'manage_members')
  );

create policy "Member managers read invitations" on public.family_invitations
  for select to authenticated
  using (private.has_permission(family_id, 'manage_members'));

-- Record owners/managers gain visibility of grants on their records together
-- with the record tables (Milestone 3+).
create policy "Grantees read their own grants" on public.record_access_grants
  for select to authenticated
  using (grantee_member_id = private.current_member_id(family_id));

create policy "Audit readers and actors read audit entries" on public.audit_logs
  for select to authenticated
  using (
    actor_user_id = (select auth.uid())
    or (family_id is not null and private.has_permission(family_id, 'view_audit_log'))
  );
