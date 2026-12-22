-- =============================================================================
-- Phase 5D.2 · Document reminder integration.
--
-- Additive. Document metadata, privacy, owners, manager and archive already
-- call private.sync_document_reminders. This migration:
--   * makes that sync idempotent after completion or dismissal of the same date
--   * backfills reminders for documents that already have expiry or renewal dates
--
-- Completing a reminder still does not change the source document. Version
-- uploads still do not touch reminder history. Clients cannot run the backfill.
-- =============================================================================

create or replace function private.sync_one_document_event(
  p_document_id uuid,
  p_event text,
  p_due_on date,
  p_archived boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open public.reminders;
  v_latest public.reminders;
  v_replaced uuid;
begin
  select * into v_open
  from public.reminders
  where source_document_id = p_document_id
    and source_event = p_event
    and lifecycle = 'open'
  for update;

  if p_archived then
    if v_open.id is not null then
      perform private.cancel_open_document_reminder(p_document_id, p_event, 'source_archived');
    end if;
    return;
  end if;

  if p_due_on is null then
    if v_open.id is not null then
      perform private.cancel_open_document_reminder(p_document_id, p_event, 'source_date_cleared');
    end if;
    return;
  end if;

  if v_open.id is not null then
    if v_open.due_on = p_due_on then
      return;
    end if;
    v_replaced := private.cancel_open_document_reminder(p_document_id, p_event, 'source_date_changed');
    perform private.create_document_reminder(p_document_id, p_event, p_due_on, v_replaced);
    return;
  end if;

  -- A completed or dismissed reminder for this same date stays historical.
  -- Recreating it would undo the member's action. A later date change still
  -- creates a new open reminder because the stored due date no longer matches.
  select * into v_latest
  from public.reminders
  where source_document_id = p_document_id
    and source_event = p_event
    and lifecycle in ('completed', 'dismissed')
  order by created_at desc, id desc
  limit 1;

  if v_latest.id is not null and v_latest.due_on = p_due_on then
    return;
  end if;

  perform private.create_document_reminder(
    p_document_id,
    p_event,
    p_due_on,
    v_latest.id
  );
end;
$$;

create function private.backfill_document_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc record;
  v_count integer := 0;
begin
  for v_doc in
    select id
    from public.documents
    where expires_on is not null
       or renewal_on is not null
       or archived_at is not null
    order by created_at, id
  loop
    perform private.sync_document_reminders(v_doc.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

select private.backfill_document_reminders();

revoke execute on function
  private.sync_one_document_event(uuid, text, date, boolean),
  private.backfill_document_reminders()
from public, anon, authenticated;
