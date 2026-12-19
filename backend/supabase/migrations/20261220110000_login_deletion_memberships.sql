-- =============================================================================
-- Deleting a login must not rewrite membership history, and it must not be
-- blocked by that history either.
--
-- family_memberships.revoked_by_user_id is ON DELETE SET NULL. When the login
-- that revoked someone is deleted, Postgres clears that column. The
-- consistency trigger treated every update of a revoked row as forbidden, so
-- account deletion failed after the hosted document tests revoked a member.
--
-- Clearing revoked_by_user_id is allowed. The membership stays revoked, and
-- every other column stays as it was.
-- =============================================================================

create or replace function private.check_membership_consistency()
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
    if old.revoked_by_user_id is not null
       and new.revoked_by_user_id is null
       and new.id = old.id
       and new.family_id = old.family_id
       and new.user_id = old.user_id
       and new.member_id = old.member_id
       and new.role_id = old.role_id
       and new.status = old.status
       and new.revoked_at is not distinct from old.revoked_at
       and new.created_at = old.created_at then
      return new;
    end if;
    raise exception 'A revoked membership cannot be changed; invite the person again'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
