-- =============================================================================
-- Milestone 2 · Identity, families, people, memberships, roles, invitations.
--
-- Three separate concepts (see docs/database-schema/conceptual-schema.md):
--   auth.users / user_profiles  global login identity (one per human)
--   family_members              a person inside ONE family; may never log in;
--                               the only thing legal ownership points at
--   family_memberships          an access grant: login → family, with a role
--
-- Clients get read access through RLS (next migration). Every write goes
-- through security-definer RPCs that check permissions and write audit logs.
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;

-- -----------------------------------------------------------------------------
-- Shared trigger: keep updated_at honest.
-- -----------------------------------------------------------------------------
create function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- user_profiles: 1:1 with auth.users. Global, not family-scoped.
-- -----------------------------------------------------------------------------
create table public.user_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger user_profiles_touch before update on public.user_profiles
  for each row execute function private.touch_updated_at();

create function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));
begin
  if v_name = '' then
    v_name := split_part(coalesce(new.email, 'Member'), '@', 1);
  end if;
  insert into public.user_profiles (id, display_name)
  values (new.id, left(v_name, 80));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- -----------------------------------------------------------------------------
-- families: the tenancy boundary. Every family-owned row carries family_id.
-- -----------------------------------------------------------------------------
create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  base_currency char(3) not null default 'INR' check (base_currency in ('INR', 'USD')),
  created_by_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger families_touch before update on public.families
  for each row execute function private.touch_updated_at();

-- -----------------------------------------------------------------------------
-- family_members: people. Legal owners of records. A person may never log in.
--
-- linked_user_id binds the person to ONE login identity, permanently. Once set
-- it cannot change, so nobody (including an admin) can re-point a person — and
-- therefore their legal ownership and private records — at a different login.
-- -----------------------------------------------------------------------------
create table public.family_members (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  relationship text check (char_length(relationship) <= 40),
  linked_user_id uuid references auth.users (id) on delete set null,
  created_by_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Target for composite foreign keys that pin a member to the same family.
  unique (id, family_id),
  -- One person per login per family.
  unique (family_id, linked_user_id)
);

create index family_members_family_idx on public.family_members (family_id);
create index family_members_linked_user_idx on public.family_members (linked_user_id);

create trigger family_members_touch before update on public.family_members
  for each row execute function private.touch_updated_at();

create function private.protect_member_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.family_id is distinct from old.family_id then
    raise exception 'A family member cannot move to another family' using errcode = '42501';
  end if;
  -- Allowed: null → user (first link) and user → null (auth account deleted).
  if old.linked_user_id is not null and new.linked_user_id is not null
     and new.linked_user_id <> old.linked_user_id then
    raise exception 'This person is already linked to a different login' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger family_members_protect_identity before update on public.family_members
  for each row execute function private.protect_member_identity();

-- -----------------------------------------------------------------------------
-- permissions: a fixed catalogue. Data and administration are separate so that
-- managing a workspace never implies reading anyone's records.
-- -----------------------------------------------------------------------------
create table public.permissions (
  key text primary key check (key ~ '^[a-z_]{2,40}$'),
  category text not null check (category in ('data', 'administration')),
  description text not null
);

insert into public.permissions (key, category, description) values
  ('view',           'data',           'View family-wide records and records shared with you'),
  ('create',         'data',           'Create records'),
  ('edit',           'data',           'Edit records you are allowed to see and change'),
  ('delete',         'data',           'Delete or archive records you own or manage'),
  ('export',         'data',           'Export records you are allowed to see'),
  ('manage_members', 'administration', 'Invite people, change roles and revoke access'),
  ('manage_roles',   'administration', 'Create and edit custom roles'),
  ('manage_family',  'administration', 'Change workspace settings; see admin-only records'),
  ('view_audit_log', 'administration', 'Read the workspace audit log');

-- -----------------------------------------------------------------------------
-- roles: three system roles (family_id null) plus per-family custom roles.
-- -----------------------------------------------------------------------------
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  family_id uuid references public.families (id) on delete restrict,
  kind text not null check (kind in ('admin', 'member', 'viewer', 'custom')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text check (char_length(description) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'custom') = (family_id is not null))
);

create unique index roles_system_kind_key on public.roles (kind) where family_id is null;
create unique index roles_family_name_key on public.roles (family_id, lower(name))
  where family_id is not null;

create trigger roles_touch before update on public.roles
  for each row execute function private.touch_updated_at();

create table public.role_permissions (
  role_id uuid not null references public.roles (id) on delete cascade,
  permission_key text not null references public.permissions (key) on delete restrict,
  primary key (role_id, permission_key)
);

with system_roles as (
  insert into public.roles (kind, name, description) values
    ('admin',  'Family Admin', 'Manages the workspace and its members. Does not see other members'' private records.'),
    ('member', 'Member',       'Adds and manages their own records; sees family-wide and shared records.'),
    ('viewer', 'Viewer',       'Read-only access to family-wide and shared records.')
  returning id, kind
)
insert into public.role_permissions (role_id, permission_key)
select r.id, p.key
from system_roles r
join public.permissions p on
  (r.kind = 'admin')
  or (r.kind = 'member' and p.category = 'data')
  or (r.kind = 'viewer' and p.key = 'view');

-- -----------------------------------------------------------------------------
-- family_memberships: access periods. Revoking keeps the row for history.
-- -----------------------------------------------------------------------------
create table public.family_memberships (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  user_id uuid not null references auth.users (id) on delete cascade,
  member_id uuid not null,
  role_id uuid not null references public.roles (id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'revoked')),
  joined_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (member_id, family_id) references public.family_members (id, family_id)
    on delete restrict,
  check ((status = 'revoked') = (revoked_at is not null))
);

create unique index family_memberships_active_user_key on public.family_memberships (family_id, user_id)
  where status = 'active';
create unique index family_memberships_active_member_key on public.family_memberships (member_id)
  where status = 'active';
create index family_memberships_user_idx on public.family_memberships (user_id);
create index family_memberships_family_idx on public.family_memberships (family_id);

create trigger family_memberships_touch before update on public.family_memberships
  for each row execute function private.touch_updated_at();

-- Keeps memberships consistent with people and roles regardless of write path.
create function private.check_membership_consistency()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_linked uuid;
  v_role_family uuid;
begin
  select linked_user_id into v_linked from public.family_members where id = new.member_id;
  if v_linked is distinct from new.user_id then
    raise exception 'Membership must belong to the login linked to this person' using errcode = '42501';
  end if;

  select family_id into v_role_family from public.roles where id = new.role_id;
  if v_role_family is not null and v_role_family <> new.family_id then
    raise exception 'Role belongs to a different family' using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and (new.family_id <> old.family_id or new.user_id <> old.user_id
                           or new.member_id <> old.member_id) then
    raise exception 'Membership identity cannot change' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and old.status = 'revoked' then
    raise exception 'A revoked membership cannot be changed; invite the person again'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger family_memberships_consistency before insert or update on public.family_memberships
  for each row execute function private.check_membership_consistency();

-- -----------------------------------------------------------------------------
-- family_invitations: single-use, expiring, hashed tokens bound to an email.
-- The plaintext token is returned once to the inviter and never stored.
-- -----------------------------------------------------------------------------
create table public.family_invitations (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  email text not null check (
    email = lower(btrim(email))
    and char_length(email) <= 254
    and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  ),
  role_id uuid not null references public.roles (id) on delete restrict,
  member_id uuid,
  new_member_display_name text check (char_length(btrim(new_member_display_name)) between 1 and 80),
  new_member_relationship text check (char_length(new_member_relationship) <= 40),
  token_hash bytea not null unique,
  invited_by_user_id uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by_user_id uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  revoked_by_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (member_id, family_id) references public.family_members (id, family_id)
    on delete restrict,
  check (member_id is not null or new_member_display_name is not null),
  check (not (accepted_at is not null and revoked_at is not null))
);

create unique index family_invitations_pending_key on public.family_invitations (family_id, email)
  where accepted_at is null and revoked_at is null;
create index family_invitations_family_idx on public.family_invitations (family_id);

create trigger family_invitations_touch before update on public.family_invitations
  for each row execute function private.touch_updated_at();

-- -----------------------------------------------------------------------------
-- record_access_grants: explicit per-record sharing ("shared" privacy level).
-- Record tables arrive in Milestone 3+; each adds a trigger checking that the
-- record belongs to the same family as the grant.
-- -----------------------------------------------------------------------------
create table public.record_access_grants (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  record_type text not null check (record_type ~ '^[a-z_]{2,40}$'),
  record_id uuid not null,
  grantee_member_id uuid not null,
  access_level text not null default 'view' check (access_level in ('view', 'edit')),
  granted_by_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by_user_id uuid references auth.users (id) on delete set null,
  foreign key (grantee_member_id, family_id) references public.family_members (id, family_id)
    on delete restrict
);

create unique index record_access_grants_active_key
  on public.record_access_grants (record_type, record_id, grantee_member_id)
  where revoked_at is null;
create index record_access_grants_grantee_idx on public.record_access_grants (grantee_member_id)
  where revoked_at is null;

-- -----------------------------------------------------------------------------
-- audit_logs: append-only. Stores who did what to which row — never amounts,
-- names, emails, identity numbers or document contents.
-- No foreign keys, so history survives account deletion.
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  family_id uuid,
  actor_user_id uuid,
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  target_type text check (target_type ~ '^[a-z_]{2,40}$'),
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb check (
    jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 2048
  ),
  created_at timestamptz not null default now()
);

create index audit_logs_family_created_idx on public.audit_logs (family_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_user_id, created_at desc);

create function private.audit_logs_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only' using errcode = '42501';
end;
$$;

create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function private.audit_logs_append_only();

create function private.write_audit(
  p_family_id uuid,
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (family_id, actor_user_id, action, target_type, target_id, metadata)
  values (p_family_id, auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb));
$$;
