-- =============================================================================
-- Milestone 3 · Phase 2 · Private document storage with version history.
--
-- A document is a record like any other: a family, a privacy level, a managing
-- member and legal owners, checked by private.can_view_record /
-- can_edit_record. Its files are versions: a renewal or correction adds a new
-- version and never overwrites an old one. Old versions stay downloadable by
-- whoever can view the document.
--
-- Files live in the private `documents` bucket. Clients get NO storage
-- policies at all: they cannot list, read, write, overwrite or delete objects
-- directly. Two Edge Functions act for them:
--   * document-upload: begin_document_version (as the user) → one-time signed
--     upload → server checks the bytes → complete_document_version or
--     reject_document_version (service role only).
--   * document-url: authorize_document_download (as the user, audited) →
--     signed URL valid for 60 seconds.
-- Object paths (<family>/<document>/<version>) are never used to authorize;
-- every decision starts from these tables.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  category text not null check (category in (
    'identity', 'insurance', 'property', 'investment', 'banking', 'tax', 'medical', 'legal', 'other'
  )),
  privacy text not null default 'private'
    check (privacy in ('private', 'shared', 'family', 'admin_only')),
  managed_by_member_id uuid not null,
  current_version_id uuid,
  created_by_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by_user_id uuid references auth.users (id) on delete set null,
  unique (id, family_id),
  foreign key (managed_by_member_id, family_id) references public.family_members (id, family_id)
    on delete restrict
);

create index documents_family_idx on public.documents (family_id);

-- Legal owners: whose document it is (identity papers, a policy holder).
-- Ownership is separate from management, exactly as for financial records.
create table public.document_owners (
  document_id uuid not null,
  family_id uuid not null,
  member_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (document_id, member_id),
  foreign key (document_id, family_id) references public.documents (id, family_id)
    on delete restrict,
  foreign key (member_id, family_id) references public.family_members (id, family_id)
    on delete restrict
);

create index document_owners_member_idx on public.document_owners (member_id);

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  family_id uuid not null,
  version_number integer not null check (version_number > 0),
  status text not null default 'pending' check (status in ('pending', 'available', 'rejected')),
  object_path text not null unique,
  declared_mime_type text not null check (declared_mime_type in (
    'application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/heif'
  )),
  declared_size_bytes bigint not null check (declared_size_bytes between 1 and 20971520),
  -- Set only after the server has read the stored bytes.
  mime_type text check (mime_type in (
    'application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/heif'
  )),
  size_bytes bigint check (size_bytes between 1 and 20971520),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  original_filename text check (char_length(original_filename) between 1 and 200),
  version_label text check (char_length(btrim(version_label)) between 1 and 80),
  effective_from date,
  effective_to date,
  make_current boolean not null default true,
  rejection_reason text check (rejection_reason in (
    'type_mismatch', 'too_large', 'size_mismatch', 'missing', 'expired'
  )),
  uploaded_by_user_id uuid references auth.users (id) on delete set null,
  upload_expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (document_id, version_number),
  unique (id, document_id),
  foreign key (document_id, family_id) references public.documents (id, family_id)
    on delete restrict,
  check (effective_to is null or effective_from is null or effective_to >= effective_from),
  check (
    (status = 'available') = (mime_type is not null and size_bytes is not null and sha256 is not null)
  ),
  check ((status = 'rejected') = (rejection_reason is not null))
);

create index document_versions_document_idx on public.document_versions (document_id, version_number desc);

alter table public.documents
  add foreign key (current_version_id, id) references public.document_versions (id, document_id)
  on delete restrict;

create trigger documents_touch before update on public.documents
  for each row execute function private.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Integrity triggers. Clients cannot write these tables at all; the
--    triggers keep even the security-definer RPCs from breaking history.
-- -----------------------------------------------------------------------------
create function private.protect_document_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Document versions are kept permanently' using errcode = '42501';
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

create trigger document_versions_protect before update or delete on public.document_versions
  for each row execute function private.protect_document_version();

create function private.protect_document()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Documents are archived, never deleted' using errcode = '42501';
  end if;
  if new.family_id <> old.family_id or new.created_by_user_id is distinct from old.created_by_user_id then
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

create trigger documents_protect before update or delete on public.documents
  for each row execute function private.protect_document();

-- Ownership history is kept: owners are never removed by deleting rows.
create function private.protect_document_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Document ownership rows cannot be changed or deleted' using errcode = '42501';
end;
$$;

create trigger document_owners_protect before update or delete on public.document_owners
  for each row execute function private.protect_document_owner();

-- Sharing grants must point at a registered record in the grant's own family.
create function private.check_grant_record_family()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_manager uuid := private.record_manager_id(new.record_type, new.record_id);
begin
  if v_manager is null or not exists (
    select 1 from public.family_members fm where fm.id = v_manager and fm.family_id = new.family_id
  ) then
    raise exception 'Grant must reference a record in the same family' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger record_access_grants_record_family
  before insert or update of family_id, record_type, record_id on public.record_access_grants
  for each row execute function private.check_grant_record_family();

-- -----------------------------------------------------------------------------
-- 3. Access helpers
-- -----------------------------------------------------------------------------
create function private.document_owner_ids(p_document_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(member_id), '{}') from public.document_owners where document_id = p_document_id;
$$;

-- Steward: the managing member, or a legal owner whose current login is confirmed.
-- Only stewards change privacy, archive, or see archived documents.
create function private.is_document_steward(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select v.member is not null and (
      v.member = d.managed_by_member_id
      or (v.member = any (private.document_owner_ids(d.id))
          and private.owner_access_confirmed(d.family_id, 'document', d.id, v.member))
    )
    from public.documents d
    cross join lateral (select private.current_member_id(d.family_id) as member) v
    where d.id = p_document_id
  ), false);
$$;

create function private.can_view_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when d.archived_at is not null then private.is_document_steward(d.id)
      else private.can_view_record(d.family_id, 'document', d.id, d.privacy,
                                   d.managed_by_member_id, private.document_owner_ids(d.id))
    end
    from public.documents d
    where d.id = p_document_id
  ), false);
$$;

create function private.can_edit_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select d.archived_at is null
       and private.can_edit_record(d.family_id, 'document', d.id, d.privacy,
                                   d.managed_by_member_id, private.document_owner_ids(d.id))
    from public.documents d
    where d.id = p_document_id
  ), false);
$$;

-- Register documents with the owner-confirmation helpers (catalogue-tested).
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
    return (select coalesce(array_agg(member_id), '{}') from public.document_owners
            where document_id = p_record_id);
  end if;
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Privileges and RLS: clients only read, and only what they may see.
-- -----------------------------------------------------------------------------
revoke all on public.documents, public.document_owners, public.document_versions
  from anon, authenticated;
grant select on public.documents, public.document_owners to authenticated;
grant select (
  id, document_id, family_id, version_number, status, mime_type, size_bytes, sha256,
  original_filename, version_label, effective_from, effective_to, make_current,
  rejection_reason, uploaded_by_user_id, created_at, completed_at
) on public.document_versions to authenticated;

alter table public.documents enable row level security;
alter table public.document_owners enable row level security;
alter table public.document_versions enable row level security;

create policy "Read documents you may view" on public.documents
  for select to authenticated
  using (private.can_view_document(id));

create policy "Read owners of documents you may view" on public.document_owners
  for select to authenticated
  using (private.can_view_document(document_id));

-- Pending and rejected uploads are visible only to their uploader.
create policy "Read versions of documents you may view" on public.document_versions
  for select to authenticated
  using (
    private.can_view_document(document_id)
    and (status = 'available' or uploaded_by_user_id = (select auth.uid()))
  );

-- -----------------------------------------------------------------------------
-- 5. RPCs for signed-in users
-- -----------------------------------------------------------------------------
create function public.create_document(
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
  perform private.require_user();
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

-- Reserves the next version and its storage path. The file itself is uploaded
-- through the document-upload Edge Function, which verifies it before the
-- version becomes available.
create function public.begin_document_version(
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
  perform private.require_user();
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

create function public.set_current_document_version(p_document_id uuid, p_version_id uuid)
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
  perform private.require_user();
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

create function public.update_document(p_document_id uuid, p_title text, p_category text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.documents;
  v_title text := private.clean_text(p_title, 120);
begin
  perform private.require_user();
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

-- Privacy decides who else can see a document, so only its steward changes it.
create function public.set_document_privacy(p_document_id uuid, p_privacy text)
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

-- Archiving hides a document from everyone except its stewards. Every version
-- and every stored file is kept.
create function public.archive_document(p_document_id uuid)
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
     or not private.is_document_steward(p_document_id)
     or not private.has_permission(v_doc.family_id, 'delete') then
    perform private.deny();
  end if;
  update public.documents set archived_at = now(), archived_by_user_id = auth.uid()
  where id = p_document_id;
  perform private.write_audit(v_doc.family_id, 'document.archived', 'document', p_document_id);
end;
$$;

-- Called by the document-url Edge Function with the user's own session. The
-- function then signs a 60-second URL for the returned path.
create function public.authorize_document_download(p_version_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.document_versions;
begin
  perform private.require_user();
  select * into v_version from public.document_versions where id = p_version_id;
  if not found or v_version.status <> 'available' or not private.can_view_document(v_version.document_id) then
    perform private.deny();
  end if;
  perform private.write_audit(v_version.family_id, 'document.downloaded', 'document',
    v_version.document_id, jsonb_build_object('version', v_version.version_number));
  return v_version.object_path;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Service-role RPCs (document-upload Edge Function only). The function has
--    verified the stored bytes; these re-check the actor's CURRENT rights by
--    evaluating them as that user for the rest of this transaction.
-- -----------------------------------------------------------------------------
create function private.act_as(p_user_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_user_id is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
end;
$$;

create function public.complete_document_version(
  p_version_id uuid,
  p_actor_user_id uuid,
  p_mime_type text,
  p_size_bytes bigint,
  p_sha256 text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.document_versions;
  v_doc public.documents;
  v_previous integer;
begin
  perform private.act_as(p_actor_user_id);
  select * into v_version from public.document_versions where id = p_version_id for update;
  if not found or v_version.status <> 'pending'
     or v_version.uploaded_by_user_id is distinct from p_actor_user_id then
    perform private.deny();
  end if;
  if v_version.upload_expires_at <= now() then
    raise exception 'This upload has expired; start again' using errcode = 'P0001';
  end if;
  if p_size_bytes is distinct from v_version.declared_size_bytes
     or p_sha256 is null or lower(p_sha256) !~ '^[0-9a-f]{64}$'
     or not (p_mime_type = v_version.declared_mime_type
             or (p_mime_type in ('image/heic', 'image/heif')
                 and v_version.declared_mime_type in ('image/heic', 'image/heif'))) then
    perform private.deny();
  end if;
  select * into v_doc from public.documents where id = v_version.document_id for update;
  if not private.can_edit_document(v_doc.id) then
    perform private.deny();
  end if;

  update public.document_versions
     set status = 'available', mime_type = p_mime_type, size_bytes = p_size_bytes,
         sha256 = lower(p_sha256), completed_at = now()
   where id = p_version_id;

  if v_version.make_current then
    select v.version_number into v_previous from public.document_versions v
    where v.id = v_doc.current_version_id;
    update public.documents set current_version_id = p_version_id where id = v_doc.id;
  end if;

  perform private.write_audit(v_doc.family_id, 'document.version_added', 'document', v_doc.id,
    jsonb_build_object('version', v_version.version_number, 'made_current', v_version.make_current,
                       'replaced_version', v_previous));
  return v_version.version_number;
end;
$$;

create function public.reject_document_version(
  p_version_id uuid,
  p_actor_user_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.document_versions;
begin
  perform private.act_as(p_actor_user_id);
  select * into v_version from public.document_versions where id = p_version_id for update;
  if not found or v_version.status <> 'pending'
     or v_version.uploaded_by_user_id is distinct from p_actor_user_id then
    perform private.deny();
  end if;
  update public.document_versions
     set status = 'rejected', rejection_reason = p_reason, completed_at = now()
   where id = p_version_id;
  perform private.write_audit(v_version.family_id, 'document.version_rejected', 'document',
    v_version.document_id, jsonb_build_object('version', v_version.version_number, 'reason', p_reason));
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Storage bucket: private, 20 MB, PDF / JPEG / PNG / HEIC. No policies on
--    storage.objects reference it, so clients can do nothing with it directly.
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 20971520,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/heif'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- 8. Execute privileges
-- -----------------------------------------------------------------------------
revoke execute on function
  public.create_document(uuid, text, text, text, uuid[]),
  public.begin_document_version(uuid, text, bigint, text, text, date, date, boolean),
  public.set_current_document_version(uuid, uuid),
  public.update_document(uuid, text, text),
  public.set_document_privacy(uuid, text),
  public.archive_document(uuid),
  public.authorize_document_download(uuid),
  public.complete_document_version(uuid, uuid, text, bigint, text),
  public.reject_document_version(uuid, uuid, text)
from public, anon, authenticated;

grant execute on function
  public.create_document(uuid, text, text, text, uuid[]),
  public.begin_document_version(uuid, text, bigint, text, text, date, date, boolean),
  public.set_current_document_version(uuid, uuid),
  public.update_document(uuid, text, text),
  public.set_document_privacy(uuid, text),
  public.archive_document(uuid),
  public.authorize_document_download(uuid)
to authenticated;

grant execute on function
  public.complete_document_version(uuid, uuid, text, bigint, text),
  public.reject_document_version(uuid, uuid, text)
to service_role;

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.current_member_id(uuid),
  private.is_active_member(uuid),
  private.has_permission(uuid, text),
  private.my_permissions(uuid),
  private.can_view_record(uuid, text, uuid, text, uuid, uuid[]),
  private.can_edit_record(uuid, text, uuid, text, uuid, uuid[]),
  private.can_create_record(uuid, uuid),
  private.can_view_document(uuid)
to authenticated;
