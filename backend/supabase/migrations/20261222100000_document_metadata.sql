-- =============================================================================
-- Phase 5A · Document-level metadata.
--
-- Additive only. Existing document rows keep their titles, privacy, versions
-- and history. New columns default to empty so previously stored documents
-- remain valid.
--
-- expires_on / renewal_on are document dates. Version effective_from /
-- effective_to stay on document_versions and are not treated as expiry.
--
-- Reads use the existing documents RLS policies. Writes go through
-- set_document_metadata, which requires a protected session and
-- can_edit_document. Clients still cannot write the table directly.
-- =============================================================================

alter table public.documents
  add column description text,
  add column tags text[] not null default '{}',
  add column expires_on date,
  add column renewal_on date;

comment on column public.documents.expires_on is
  'Document-level expiry date. Not a substitute for document_versions.effective_to.';
comment on column public.documents.renewal_on is
  'Document-level renewal date. Independent of version effective dates.';

create function private.clean_document_description(p_value text)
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

create function private.clean_document_tags(p_tags text[])
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_raw text;
  v_tag text;
  v_seen text[] := '{}';
  v_out text[] := '{}';
begin
  if p_tags is null then
    return '{}';
  end if;
  if cardinality(p_tags) > 12 then
    raise exception 'Use at most 12 tags' using errcode = '22023';
  end if;

  foreach v_raw in array p_tags loop
    if v_raw is null then
      raise exception 'Each tag needs 1 to 32 characters' using errcode = '22023';
    end if;
    if v_raw ~ '[[:cntrl:]]' then
      raise exception 'Tags contain characters that are not allowed' using errcode = '22023';
    end if;
    v_tag := nullif(btrim(v_raw), '');
    if v_tag is null or char_length(v_tag) > 32 then
      raise exception 'Each tag needs 1 to 32 characters' using errcode = '22023';
    end if;
    if lower(v_tag) = any (v_seen) then
      raise exception 'Tags must be unique' using errcode = '22023';
    end if;
    v_seen := v_seen || lower(v_tag);
    v_out := v_out || v_tag;
  end loop;

  return v_out;
end;
$$;

create function private.document_tags_are_valid(p_tags text[])
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  perform private.clean_document_tags(p_tags);
  return p_tags is not null
     and p_tags = private.clean_document_tags(p_tags);
exception
  when sqlstate '22023' then
    return false;
end;
$$;

create function private.check_document_dates(p_expires_on date, p_renewal_on date)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_expires_on is not null
     and (p_expires_on < date '1900-01-01' or p_expires_on > date '2200-12-31') then
    raise exception 'Use an expiry date between 1900 and 2200' using errcode = '22023';
  end if;
  if p_renewal_on is not null
     and (p_renewal_on < date '1900-01-01' or p_renewal_on > date '2200-12-31') then
    raise exception 'Use a renewal date between 1900 and 2200' using errcode = '22023';
  end if;
  if p_expires_on is not null and p_renewal_on is not null and p_renewal_on > p_expires_on then
    raise exception 'Renewal must be on or before the expiry date' using errcode = '22023';
  end if;
end;
$$;

alter table public.documents
  add constraint documents_description_len
    check (
      description is null
      or (
        char_length(description) between 1 and 2000
        and description = btrim(description)
        and description !~ '[\x01-\x08\x0B\x0C\x0E-\x1F]'
      )
    ),
  add constraint documents_tags_valid
    check (private.document_tags_are_valid(tags)),
  add constraint documents_dates_valid
    check (
      (expires_on is null or (expires_on >= date '1900-01-01' and expires_on <= date '2200-12-31'))
      and (renewal_on is null or (renewal_on >= date '1900-01-01' and renewal_on <= date '2200-12-31'))
      and (expires_on is null or renewal_on is null or renewal_on <= expires_on)
    );

create index documents_expires_on_idx
  on public.documents (family_id, expires_on)
  where archived_at is null and expires_on is not null;

-- Replace the metadata fields for a document the caller may edit.
-- Caller identity comes only from the session. No user id argument.
create function public.set_document_metadata(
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

  perform private.write_audit(
    v_doc.family_id,
    'document.metadata_updated',
    'document',
    p_document_id
  );
end;
$$;

revoke execute on function
  private.clean_document_description(text),
  private.clean_document_tags(text[]),
  private.document_tags_are_valid(text[]),
  private.check_document_dates(date, date)
from public, anon, authenticated;

revoke execute on function public.set_document_metadata(uuid, text, text[], date, date)
  from public, anon, authenticated;
grant execute on function public.set_document_metadata(uuid, text, text[], date, date)
  to authenticated;
