-- Serialize sharing against the same parent rows as privacy and ownership.
-- Membership termination takes only its membership and then grant rows.
create function private.lock_permission_members(p_family uuid, p_other uuid default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform m.id from public.family_memberships m
    where m.family_id=p_family and m.status='active'
      and (m.user_id=auth.uid() or m.member_id=p_other)
    order by m.id for share;
  if not found then perform private.deny(); end if;
  if not exists (select 1 from public.family_memberships m where m.family_id=p_family
      and m.user_id=auth.uid() and m.status='active' for share)
  then perform private.deny(); end if;
  perform private.require_protected_session();
end;
$$;

create function private.lock_permission_record(k text, r uuid, recipient uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare f uuid;
begin
  perform private.require_protected_session();
  if private.is_record_steward(k,r) is not true then perform private.deny(); end if;
  case k
    when 'investment' then select family_id into f from public.investment_accounts where id=r for update;
    when 'document' then select family_id into f from public.documents where id=r for update;
    when 'reminder' then select family_id into f from public.reminders where id=r for update;
    else perform private.deny();
  end case;
  if f is null then perform private.deny(); end if;
  perform private.lock_permission_members(f,recipient);
end;
$$;
revoke execute on function private.lock_permission_record, private.lock_permission_members
  from public,anon,authenticated,service_role;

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
  perform private.lock_permission_record(p_record_type,p_record_id,p_grantee_member_id);
  select * into v_state from private.record_access_state(p_record_type, p_record_id);
  if not found or v_state.archived or not private.is_record_steward(p_record_type, p_record_id) then
    perform private.deny();
  end if;
  if p_record_type = 'reminder' and exists (
    select 1 from public.reminders r
    where r.id = p_record_id and r.source_document_id is not null
  ) then
    raise exception 'Share the document to share its reminders' using errcode = '22023';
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
  if not exists (
    select 1
      from public.family_memberships m
     where m.family_id = v_state.family_id
       and m.member_id = p_grantee_member_id
       and m.status = 'active' for share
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
  -- Discover the immutable parent key only. Re-read the grant after locking.
  select * into v_grant from public.record_access_grants where id=p_grant_id;
  if not found then perform private.deny(); end if;
  perform private.lock_permission_record(v_grant.record_type,v_grant.record_id,v_grant.grantee_member_id);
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
  perform private.lock_permission_record(p_record_type,p_record_id,p_member_id);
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
create or replace function private.lock_investment(p_id uuid,p_steward boolean default false)
returns public.investment_accounts language plpgsql security definer set search_path='' as $$
declare a public.investment_accounts;
begin
  perform private.require_protected_session();
  select * into a from public.investment_accounts where id=p_id for update;
  if not found then perform private.deny(); end if;
  perform private.lock_permission_members(a.family_id);
  if a.archived_at is not null
    or private.can_edit_record(a.family_id,'investment',a.id,a.privacy,a.managed_by_member_id,
       private.record_owner_ids('investment',a.id)) is not true
    or (p_steward and not private.is_record_steward('investment',a.id))
  then perform private.deny(); end if;
  return a;
end;
$$;
create or replace function public.manage_investment_account(p_account uuid,p_name text default null,
  p_manager uuid default null,p_privacy text default null,p_archive boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare a public.investment_accounts;
begin
  perform private.require_protected_session();
  select * into a from public.investment_accounts where id=p_account for update;
  if not found then perform private.deny(); end if;
  perform private.lock_permission_members(a.family_id,p_manager);
  if a.archived_at is not null or not private.is_record_steward('investment',p_account)
    or not private.can_edit_record(a.family_id,'investment',a.id,a.privacy,a.managed_by_member_id,
      private.record_owner_ids('investment',a.id))
    or (p_manager is not null and not exists(select 1 from public.family_memberships m
      where m.family_id=a.family_id and m.member_id=p_manager and m.status='active' for share))
    or (p_archive and not private.has_permission(a.family_id,'delete'))
  then perform private.deny(); end if;
  update public.investment_accounts set name=coalesce(p_name,name),privacy=coalesce(p_privacy,privacy),
    managed_by_member_id=coalesce(p_manager,managed_by_member_id),
    archived_at=case when p_archive then now() end where id=a.id;
  perform private.write_audit(a.family_id,case when p_archive then 'investment.archived' else 'investment.updated' end,'investment',a.id);
end;
$$;

-- Also close dormant grants on re-entry to sharing. No historical backfill.
create function private.close_record_grants() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.record_access_grants
     set revoked_at=now(), revoked_by_user_id=auth.uid()
   where record_type=tg_argv[0] and record_id=new.id and revoked_at is null;
  return new;
end;
$$;
revoke execute on function private.close_record_grants from public,anon,authenticated,service_role;
create trigger close_document_grants after update of privacy,archived_at on public.documents
  for each row when (old.privacy<>new.privacy or old.archived_at is distinct from new.archived_at)
  execute function private.close_record_grants('document');
create trigger close_reminder_grants after update of privacy,lifecycle on public.reminders
  for each row when (old.privacy<>new.privacy or (old.lifecycle<>new.lifecycle and new.lifecycle='cancelled'))
  execute function private.close_record_grants('reminder');
create trigger close_investment_grants after update of privacy,archived_at on public.investment_accounts
  for each row when (old.privacy<>new.privacy or old.archived_at is distinct from new.archived_at)
  execute function private.close_record_grants('investment');
