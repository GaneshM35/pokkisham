-- =============================================================================
-- Phase 5D.5 · In-app reminder notifications.
--
-- Additive only. Notification rows store identifiers and schedule metadata.
-- They never store document titles, amounts, file names or other private
-- details. The in-app list shows a generic sentence until the recipient opens
-- the authorized reminder after MFA.
--
-- The materialiser is SQL-only and is not executable by clients. pg_cron is
-- not enabled by this migration, so a later production push cannot start
-- scheduling by itself. Enable Cron on the development project only, after
-- this foundation and its RLS tests exist.
-- =============================================================================

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete restrict,
  reminder_id uuid not null,
  recipient_user_id uuid not null references auth.users (id) on delete cascade,
  recipient_member_id uuid not null,
  channel text not null default 'in_app' check (channel = 'in_app'),
  offset_days integer not null check (offset_days between 0 and 365),
  occurrence_on date not null,
  status text not null default 'delivered'
    check (status in ('pending', 'delivered', 'failed', 'cancelled')),
  deliver_after timestamptz not null,
  delivered_at timestamptz,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error_code text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (reminder_id, recipient_user_id, channel, offset_days, occurrence_on),
  foreign key (reminder_id, family_id) references public.reminders (id, family_id)
    on delete restrict,
  foreign key (recipient_member_id, family_id) references public.family_members (id, family_id)
    on delete restrict
);

create index notifications_recipient_created_idx
  on public.notifications (recipient_user_id, created_at desc);
create index notifications_reminder_status_idx
  on public.notifications (reminder_id, status);

create function private.protect_notification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if current_user in ('authenticated', 'anon') then
      raise exception 'Notifications cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;
  if new.id <> old.id
     or new.family_id <> old.family_id
     or new.reminder_id <> old.reminder_id
     or new.recipient_user_id <> old.recipient_user_id
     or new.recipient_member_id <> old.recipient_member_id
     or new.channel <> old.channel
     or new.offset_days <> old.offset_days
     or new.occurrence_on <> old.occurrence_on
     or new.created_at <> old.created_at then
    raise exception 'Notification identity cannot change' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger notifications_protect
  before update or delete on public.notifications
  for each row execute function private.protect_notification();

create function private.family_local_hour(p_timezone text, p_at timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  select extract(hour from timezone(p_timezone, p_at))::integer;
$$;

create function private.materialize_due_notifications(p_at timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer := 0;
  v_row record;
  v_today date;
  v_hour integer;
  v_offset integer;
  v_notice_on date;
  v_deliver_after timestamptz;
  v_recipient record;
begin
  -- Hide notices the recipient can no longer open. Delivered rows stay, but
  -- RLS still requires current reminder visibility.
  update public.notifications n
     set status = 'cancelled'
   where n.status in ('pending', 'delivered')
     and n.read_at is null
     and (
       not exists (
         select 1 from public.reminders r
          where r.id = n.reminder_id and r.lifecycle = 'open'
       )
       or not private.member_can_view_reminder(n.reminder_id, n.recipient_member_id)
     );

  for v_row in
    select r.id, r.family_id, r.due_on, s.timezone, s.notice_hour
      from public.reminders r
      join public.family_reminder_settings s on s.family_id = r.family_id
     where r.lifecycle = 'open'
  loop
    v_today := private.calendar_date_in_timezone(v_row.timezone, p_at);
    v_hour := private.family_local_hour(v_row.timezone, p_at);
    v_offset := null;
    v_notice_on := null;

    select o.offset_days, (v_row.due_on - o.offset_days)
      into v_offset, v_notice_on
      from public.reminder_notice_offsets o
     where o.reminder_id = v_row.id
       and (
         (v_row.due_on - o.offset_days) < v_today
         or (
           (v_row.due_on - o.offset_days) = v_today
           and v_hour >= v_row.notice_hour
         )
       )
     order by (v_row.due_on - o.offset_days) desc, o.offset_days asc
     limit 1;

    if v_offset is null then
      continue;
    end if;

    v_deliver_after := (
      (v_notice_on::timestamp + make_interval(hours => v_row.notice_hour))
      at time zone v_row.timezone
    );

    for v_recipient in
      select m.member_id, m.user_id
        from public.family_memberships m
       where m.family_id = v_row.family_id
         and m.status = 'active'
         and private.member_can_view_reminder(v_row.id, m.member_id)
    loop
      insert into public.notifications (
        family_id, reminder_id, recipient_user_id, recipient_member_id,
        channel, offset_days, occurrence_on, status, deliver_after, delivered_at
      ) values (
        v_row.family_id, v_row.id, v_recipient.user_id, v_recipient.member_id,
        'in_app', v_offset, v_row.due_on, 'delivered', v_deliver_after, p_at
      )
      on conflict (reminder_id, recipient_user_id, channel, offset_days, occurrence_on)
      do nothing;
      if found then
        v_inserted := v_inserted + 1;
      end if;
    end loop;
  end loop;

  return v_inserted;
end;
$$;

create function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.notifications;
begin
  perform private.require_protected_session();
  select * into v_row from public.notifications where id = p_notification_id for update;
  if not found
     or v_row.recipient_user_id <> auth.uid()
     or v_row.status = 'cancelled'
     or not private.can_view_reminder(v_row.reminder_id)
     or not exists (
       select 1 from public.reminders r
        where r.id = v_row.reminder_id and r.lifecycle = 'open'
     ) then
    perform private.deny();
  end if;
  if v_row.read_at is null then
    update public.notifications set read_at = now() where id = p_notification_id;
  end if;
end;
$$;

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

alter table public.notifications enable row level security;

create policy "Read your own visible notifications" on public.notifications
  for select to authenticated
  using (
    recipient_user_id = auth.uid()
    and status <> 'cancelled'
    and private.can_view_reminder(reminder_id)
    and exists (
      select 1 from public.reminders r
       where r.id = reminder_id and r.lifecycle = 'open'
    )
  );

create policy "Require a protected session" on public.notifications
  as restrictive for all to authenticated
  using (private.has_protected_session())
  with check (private.has_protected_session());

revoke execute on function public.mark_notification_read(uuid) from public, anon, authenticated;
grant execute on function public.mark_notification_read(uuid) to authenticated;

revoke execute on function private.materialize_due_notifications(timestamptz)
  from public, anon, authenticated;
revoke execute on function private.family_local_hour(text, timestamptz)
  from public, anon, authenticated;
revoke execute on function private.protect_notification()
  from public, anon, authenticated;
