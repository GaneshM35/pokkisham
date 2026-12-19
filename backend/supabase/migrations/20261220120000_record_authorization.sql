-- =============================================================================
-- Milestone 3 · Phase 3 · Record-level authorization.
--
-- Sharing, ownership and management change only through audited RPCs.
-- A steward is the record's manager, or a legal owner whose current login the
-- manager has confirmed. Editors, including people with an edit grant, cannot
-- widen access. Family Admin status grants nothing by itself.
--
-- Document owner rows are ended, never deleted, so ownership history stays.
-- Existing document versions are not touched.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ownership history: a removed owner is ended, not deleted.
-- -----------------------------------------------------------------------------
alter table public.document_owners
  add column id uuid not null default gen_random_uuid(),
  add column ended_at timestamptz;

alter table public.document_owners drop constraint document_owners_pkey;
alter table public.document_owners add primary key (id);

create unique index document_owners_active_key
  on public.document_owners (document_id, member_id)
  where ended_at is null;

create or replace function private.protect_document_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Document ownership rows cannot be changed or deleted' using errcode = '42501';
  end if;
  -- The only allowed change is ending an active ownership. The row stays.
  if old.ended_at is null
     and new.ended_at is not null
     and new.id = old.id
     and new.document_id = old.document_id
     and new.family_id = old.family_id
     and new.member_id = old.member_id
     and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'Document ownership rows cannot be changed or deleted' using errcode = '42501';
end;
$$;

create or replace function private.document_owner_ids(p_document_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(member_id), '{}')
  from public.document_owners
  where document_id = p_document_id and ended_at is null;
$$;

-- Owner confirmation and the shared steward rule both read this helper.
-- An ended owner must drop out here, or they would keep steward powers.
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
  return null;
end;
$$;

drop policy "Read owners of documents you may view" on public.document_owners;
create policy "Read owners of documents you may view" on public.document_owners
  for select to authenticated
  using (ended_at is null and private.can_view_document(document_id));

-- -----------------------------------------------------------------------------
-- 2. Shared steward rule, used by documents now and by later record tables.
-- -----------------------------------------------------------------------------
create function private.is_record_steward(p_record_type text, p_record_id uuid)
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
  if v_manager is null then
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

create or replace function private.is_document_steward(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_record_steward('document', p_document_id);
$$;

-- Privacy and family of a registered record. Later record tables add a branch.
create function private.record_access_state(p_record_type text, p_record_id uuid)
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
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Stewards can see grants on their own records. Grantees still see theirs.
-- -----------------------------------------------------------------------------
create policy "Stewards read grants on their records" on public.record_access_grants
  for select to authenticated
  using (private.is_record_steward(record_type, record_id));

-- -----------------------------------------------------------------------------
-- 4. Audited sharing. Only a steward may grant or revoke. Nobody grants to
--    themselves, and an edit grant is not a licence to share further.
-- -----------------------------------------------------------------------------
create function public.grant_record_access(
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
  perform private.require_user();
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

create function public.revoke_record_access(p_grant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant public.record_access_grants;
begin
  perform private.require_user();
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

-- -----------------------------------------------------------------------------
-- 5. Steward-only document owners and manager. Versions are left unchanged.
-- -----------------------------------------------------------------------------
create function public.set_document_owners(p_document_id uuid, p_owner_member_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
  v_owners uuid[];
begin
  perform private.require_user();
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

create function public.set_document_manager(p_document_id uuid, p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
begin
  perform private.require_user();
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
-- 6. Privileges
-- -----------------------------------------------------------------------------
revoke execute on function
  public.grant_record_access(text, uuid, uuid, text),
  public.revoke_record_access(uuid),
  public.set_document_owners(uuid, uuid[]),
  public.set_document_manager(uuid, uuid)
from public, anon, authenticated;

grant execute on function
  public.grant_record_access(text, uuid, uuid, text),
  public.revoke_record_access(uuid),
  public.set_document_owners(uuid, uuid[]),
  public.set_document_manager(uuid, uuid)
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
  private.is_record_steward(text, uuid)
to authenticated;
