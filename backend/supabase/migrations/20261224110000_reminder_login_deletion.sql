-- =============================================================================
-- Phase 5D.1 follow-up · Account deletion must not be blocked by reminder
-- history.
--
-- reminders.created_by_user_id, completed_by_user_id and dismissed_by_user_id
-- are ON DELETE SET NULL. Clearing those columns when a login is deleted is
-- allowed. The reminder row stays, and every other identity column is unchanged.
-- =============================================================================

create or replace function private.protect_reminder()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Reminders are cancelled, never deleted' using errcode = '42501';
  end if;
  if new.id <> old.id
     or new.family_id <> old.family_id
     or new.created_at <> old.created_at
     or new.source_type is distinct from old.source_type
     or new.source_document_id is distinct from old.source_document_id
     or new.source_event is distinct from old.source_event
     or new.replaces_reminder_id is distinct from old.replaces_reminder_id then
    raise exception 'Reminder identity cannot change' using errcode = '42501';
  end if;
  if new.created_by_user_id is distinct from old.created_by_user_id
     and not (old.created_by_user_id is not null and new.created_by_user_id is null) then
    raise exception 'Reminder identity cannot change' using errcode = '42501';
  end if;
  if old.completed_by_user_id is not null
     and new.completed_by_user_id is not null
     and new.completed_by_user_id <> old.completed_by_user_id then
    raise exception 'Reminder identity cannot change' using errcode = '42501';
  end if;
  if old.dismissed_by_user_id is not null
     and new.dismissed_by_user_id is not null
     and new.dismissed_by_user_id <> old.dismissed_by_user_id then
    raise exception 'Reminder identity cannot change' using errcode = '42501';
  end if;
  if old.lifecycle = 'cancelled' and new.lifecycle <> 'cancelled' then
    raise exception 'A cancelled reminder cannot be reopened' using errcode = '42501';
  end if;
  if old.lifecycle in ('completed', 'dismissed') and new.lifecycle not in ('completed', 'dismissed', 'open') then
    raise exception 'That reminder can only be reopened' using errcode = '42501';
  end if;
  if old.lifecycle = 'open' and new.lifecycle not in ('open', 'completed', 'dismissed', 'cancelled') then
    raise exception 'That reminder transition is not allowed' using errcode = '42501';
  end if;
  if old.lifecycle <> 'open' and new.lifecycle = old.lifecycle
     and (new.title is distinct from old.title
          or new.description is distinct from old.description
          or new.kind is distinct from old.kind
          or new.due_on is distinct from old.due_on
          or new.due_time is distinct from old.due_time
          or new.timezone is distinct from old.timezone
          or new.privacy is distinct from old.privacy
          or new.managed_by_member_id is distinct from old.managed_by_member_id
          or new.assigned_to_member_id is distinct from old.assigned_to_member_id) then
    raise exception 'Completed, dismissed and cancelled reminders cannot be edited' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function private.protect_reminder() from public, anon, authenticated;
