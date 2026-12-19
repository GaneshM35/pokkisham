-- =============================================================================
-- Milestone 3 · Phase 2 follow-up.
--
-- The document migration 20261220090000 is already on the development project,
-- so this is a new migration.
--
-- 1. The upload function must read a pending version, including object_path,
--    which clients cannot select. Hosted finish calls returned "Not allowed"
--    before the file was checked, which matches that lookup returning nothing.
--    A service-role-only RPC returns the pending row without granting clients
--    the path and without depending on table SELECT for the service role.
-- 2. Deleting a login sets documents.created_by_user_id and
--    document_versions.uploaded_by_user_id to null. The history triggers
--    treated that as an identity change and blocked account deletion.
--    Clearing those two columns is allowed. Any other identity change is not.
-- =============================================================================

create or replace function private.protect_document_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Document versions are kept permanently' using errcode = '42501';
  end if;
  -- Login deletion: uploaded_by_user_id may only become null. Nothing else changes.
  if old.uploaded_by_user_id is not null
     and new.uploaded_by_user_id is null
     and new.id = old.id
     and new.document_id = old.document_id
     and new.family_id = old.family_id
     and new.version_number = old.version_number
     and new.status = old.status
     and new.object_path = old.object_path
     and new.declared_mime_type = old.declared_mime_type
     and new.declared_size_bytes = old.declared_size_bytes
     and new.mime_type is not distinct from old.mime_type
     and new.size_bytes is not distinct from old.size_bytes
     and new.sha256 is not distinct from old.sha256
     and new.original_filename is not distinct from old.original_filename
     and new.version_label is not distinct from old.version_label
     and new.effective_from is not distinct from old.effective_from
     and new.effective_to is not distinct from old.effective_to
     and new.make_current = old.make_current
     and new.rejection_reason is not distinct from old.rejection_reason
     and new.upload_expires_at = old.upload_expires_at
     and new.created_at = old.created_at
     and new.completed_at is not distinct from old.completed_at then
    return new;
  end if;
  if old.status <> 'pending' then
    raise exception 'A finished document version cannot change' using errcode = '42501';
  end if;
  if new.document_id <> old.document_id or new.family_id <> old.family_id
     or new.version_number <> old.version_number or new.object_path <> old.object_path
     or new.uploaded_by_user_id is distinct from old.uploaded_by_user_id
     or new.declared_mime_type <> old.declared_mime_type
     or new.declared_size_bytes <> old.declared_size_bytes then
    raise exception 'Document version identity cannot change' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function private.protect_document()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Documents are archived, never deleted' using errcode = '42501';
  end if;
  if new.family_id <> old.family_id then
    raise exception 'Document identity cannot change' using errcode = '42501';
  end if;
  if new.created_by_user_id is distinct from old.created_by_user_id
     and not (old.created_by_user_id is not null and new.created_by_user_id is null) then
    raise exception 'Document identity cannot change' using errcode = '42501';
  end if;
  if new.current_version_id is distinct from old.current_version_id
     and new.current_version_id is not null
     and not exists (
       select 1 from public.document_versions v
       where v.id = new.current_version_id and v.document_id = new.id and v.status = 'available'
     ) then
    raise exception 'Only a verified version can be current' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Called only by document-upload. Returns the columns finish needs, including
-- the storage path that authenticated clients cannot select.
create function public.pending_document_upload(p_version_id uuid)
returns table (
  object_path text,
  declared_mime_type text,
  declared_size_bytes bigint,
  uploaded_by_user_id uuid,
  status text
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.object_path, v.declared_mime_type, v.declared_size_bytes,
         v.uploaded_by_user_id, v.status
  from public.document_versions v
  where v.id = p_version_id;
$$;

revoke execute on function public.pending_document_upload(uuid) from public, anon, authenticated;
grant execute on function public.pending_document_upload(uuid) to service_role;

grant select on public.document_versions to service_role;
