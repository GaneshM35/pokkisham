-- =============================================================================
-- Phase 5C.2 · Grants only to currently active members.
--
-- Additive. grant_record_access previously accepted any same-family
-- family_members row, including a person whose membership had ended.
-- New grants now require an active membership in the record's family.
-- Steward, MFA, self-grant, privacy and cross-family rules are unchanged.
-- Existing leftover grants to inactive members are revoked, not deleted.
-- Audit rows stay. Member removal and rejoining behaviour stays the same.
-- =============================================================================

-- Close leftover grants created while the old RPC still accepted removed people.
update public.record_access_grants g
   set revoked_at = now()
 where g.revoked_at is null
   and not exists (
     select 1
       from public.family_memberships m
      where m.family_id = g.family_id
        and m.member_id = g.grantee_member_id
        and m.status = 'active'
   );

create function private.check_grant_grantee_active()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.revoked_at is null
     and not exists (
       select 1
         from public.family_memberships m
        where m.family_id = new.family_id
          and m.member_id = new.grantee_member_id
          and m.status = 'active'
     ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger record_access_grants_grantee_active
  before insert or update of family_id, grantee_member_id, revoked_at
  on public.record_access_grants
  for each row execute function private.check_grant_grantee_active();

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
  -- Same-family people without a current active membership cannot receive a grant.
  if not exists (
    select 1
      from public.family_memberships m
     where m.family_id = v_state.family_id
       and m.member_id = p_grantee_member_id
       and m.status = 'active'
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

revoke execute on function public.grant_record_access(text, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.grant_record_access(text, uuid, uuid, text)
  to authenticated;

revoke execute on function private.check_grant_grantee_active()
  from public, anon, authenticated;
