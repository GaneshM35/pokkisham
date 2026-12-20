-- =============================================================================
-- Phase 4A follow-up. Upload finish must prove a live protected session and
-- current edit rights before the Edge Function reads or deletes Storage.
--
-- The service-role lookup pending_document_upload stays unavailable to clients.
-- This preflight runs as the verified user, so AAL2 alone is not enough: the
-- verified TOTP factor must still exist, and the existing uploader, expiry and
-- document-edit rules still apply. It returns the storage path only after
-- those checks succeed.
-- =============================================================================

create function public.authorize_document_upload_finish(p_version_id uuid)
returns table (
  object_path text,
  declared_mime_type text,
  declared_size_bytes bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_protected_session();
  v_version public.document_versions;
begin
  select * into v_version from public.document_versions where id = p_version_id;
  if not found
     or v_version.status <> 'pending'
     or v_version.uploaded_by_user_id is distinct from v_uid
     or not private.can_edit_document(v_version.document_id) then
    perform private.deny();
  end if;
  if v_version.upload_expires_at <= now() then
    raise exception 'This upload has expired; start again' using errcode = 'P0001';
  end if;

  return query
    select v_version.object_path, v_version.declared_mime_type, v_version.declared_size_bytes;
end;
$$;

revoke execute on function public.authorize_document_upload_finish(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.authorize_document_upload_finish(uuid) to authenticated;
