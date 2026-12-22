import {
  DEFAULT_DUE_SOON_DAYS,
  DEFAULT_TIME_ZONE,
  addDays,
  daysBetween,
  reminderDisplayStatus,
  todayIn,
} from '@pokkisham/business-logic';
import type {
  RecordPrivacy,
  ReminderDisplayStatus,
  ReminderKind,
  ReminderLifecycle,
} from '@pokkisham/shared-types';
import type { ReminderListFilters } from '@pokkisham/validation';
import { canEditDocumentUi, isDocumentSteward } from './document-access';
import { loadFamilyPeople } from './document-data';
import { canCompleteReminderUi, canEditReminderUi, isReminderSteward } from './reminder-access';
import { supabase } from './supabase';

export interface ReminderPerson {
  id: string;
  displayName: string;
  ownerAccessPending: boolean;
  linkedUserId: string | null;
}

export interface FamilyReminderSettings {
  timezone: string;
  dueSoonDays: number;
  noticeHour: number;
  noticeOffsets: number[];
}

export interface ReminderListItem {
  id: string;
  title: string;
  displayTitle: string;
  description: string | null;
  kind: ReminderKind;
  dueOn: string;
  dueTime: string | null;
  timezone: string;
  privacy: RecordPrivacy;
  managedByMemberId: string;
  assignedToMemberId: string | null;
  lifecycle: ReminderLifecycle;
  sourceDocumentId: string | null;
  sourceEvent: string | null;
  sourceDocumentTitle: string | null;
  ownerMemberIds: string[];
  displayStatus: ReminderDisplayStatus;
  daysUntilDue: number;
  generated: boolean;
}

export interface ReminderGrantItem {
  id: string;
  granteeMemberId: string;
  accessLevel: 'view' | 'edit';
  grantedByUserId: string | null;
}

export interface ReminderDetail extends ReminderListItem {
  familyId: string;
  noticeOffsets: number[];
  cancelReason: string | null;
  replacesReminderId: string | null;
  completedAt: string | null;
  dismissedAt: string | null;
  cancelledAt: string | null;
  grants: ReminderGrantItem[];
  steward: boolean;
  canEdit: boolean;
  canComplete: boolean;
  canDismiss: boolean;
  canReopen: boolean;
  canCancel: boolean;
  canShare: boolean;
  canReschedule: boolean;
}

export const EMPTY_REMINDER_FILTERS: ReminderListFilters = {
  q: '',
  kind: '',
  privacy: '',
  owner: '',
  manager: '',
  assigned: '',
  view: 'attention',
  layout: 'list',
  month: '2026-01',
};

const LIST_COLUMNS =
  'id, title, description, kind, due_on, due_time, timezone, privacy, managed_by_member_id, assigned_to_member_id, lifecycle, source_document_id, source_event, created_at';

function client() {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
}

export async function loadFamilyReminderSettings(
  familyId: string,
): Promise<FamilyReminderSettings> {
  const db = client();
  const [settings, offsets] = await Promise.all([
    db
      .from('family_reminder_settings')
      .select('timezone, due_soon_days, notice_hour')
      .eq('family_id', familyId)
      .maybeSingle(),
    db
      .from('family_reminder_notice_offsets')
      .select('offset_days')
      .eq('family_id', familyId)
      .order('offset_days', { ascending: false }),
  ]);
  if (settings.error || offsets.error) throw new Error('Could not load reminder settings');
  return {
    timezone: settings.data?.timezone ?? DEFAULT_TIME_ZONE,
    dueSoonDays: settings.data?.due_soon_days ?? DEFAULT_DUE_SOON_DAYS,
    noticeHour: settings.data?.notice_hour ?? 9,
    noticeOffsets: (offsets.data ?? []).map((row) => row.offset_days),
  };
}

function displayTitle(row: {
  title: string;
  sourceDocumentId: string | null;
  sourceDocumentTitle: string | null;
  kind: ReminderKind;
}): string {
  if (!row.sourceDocumentId) return row.title;
  if (!row.sourceDocumentTitle) return row.title;
  const event = row.kind === 'document_renewal' ? 'renewal' : 'expiry';
  return `${row.sourceDocumentTitle} · ${event}`;
}

async function attachContext(
  familyId: string,
  rows: {
    id: string;
    title: string;
    description: string | null;
    kind: string;
    due_on: string;
    due_time: string | null;
    timezone: string;
    privacy: RecordPrivacy;
    managed_by_member_id: string;
    assigned_to_member_id: string | null;
    lifecycle: ReminderLifecycle;
    source_document_id: string | null;
    source_event: string | null;
  }[],
  settings: FamilyReminderSettings,
): Promise<ReminderListItem[]> {
  if (rows.length === 0) return [];
  const db = client();
  const ids = rows.map((row) => row.id);
  const documentIds = [
    ...new Set(rows.map((row) => row.source_document_id).filter((id): id is string => Boolean(id))),
  ];
  const [owners, documents] = await Promise.all([
    db.from('reminder_owners').select('reminder_id, member_id').in('reminder_id', ids),
    documentIds.length
      ? db.from('documents').select('id, title').eq('family_id', familyId).in('id', documentIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (owners.error || documents.error) throw new Error('Could not load reminders');

  const ownersByReminder = new Map<string, string[]>();
  for (const row of owners.data ?? []) {
    const list = ownersByReminder.get(row.reminder_id) ?? [];
    list.push(row.member_id);
    ownersByReminder.set(row.reminder_id, list);
  }
  const titles = new Map((documents.data ?? []).map((row) => [row.id, row.title]));
  const today = todayIn(settings.timezone);

  return rows.map((row) => {
    const sourceDocumentTitle = row.source_document_id
      ? (titles.get(row.source_document_id) ?? null)
      : null;
    const item = {
      id: row.id,
      title: row.title,
      displayTitle: '',
      description: row.description,
      kind: row.kind as ReminderKind,
      dueOn: row.due_on,
      dueTime: row.due_time,
      timezone: row.timezone,
      privacy: row.privacy,
      managedByMemberId: row.managed_by_member_id,
      assignedToMemberId: row.assigned_to_member_id,
      lifecycle: row.lifecycle,
      sourceDocumentId: row.source_document_id,
      sourceEvent: row.source_event,
      sourceDocumentTitle,
      ownerMemberIds: ownersByReminder.get(row.id) ?? [],
      displayStatus: reminderDisplayStatus(
        { lifecycle: row.lifecycle, dueOn: row.due_on },
        today,
        settings.dueSoonDays,
      ),
      daysUntilDue: daysBetween(today, row.due_on),
      generated: row.source_document_id !== null,
    };
    return {
      ...item,
      displayTitle: displayTitle({
        title: item.title,
        sourceDocumentId: item.sourceDocumentId,
        sourceDocumentTitle: item.sourceDocumentTitle,
        kind: item.kind,
      }),
    };
  });
}

function matchesFilters(item: ReminderListItem, filters: ReminderListFilters): boolean {
  if (filters.kind && item.kind !== filters.kind) return false;
  if (filters.privacy && item.privacy !== filters.privacy) return false;
  if (filters.owner && !item.ownerMemberIds.includes(filters.owner)) return false;
  if (filters.manager && item.managedByMemberId !== filters.manager) return false;
  if (filters.assigned && item.assignedToMemberId !== filters.assigned) return false;
  if (filters.q) {
    const haystack = `${item.displayTitle} ${item.title}`.toLowerCase();
    if (!haystack.includes(filters.q.toLowerCase())) return false;
  }
  if (filters.layout === 'month' && !item.dueOn.startsWith(`${filters.month}-`)) return false;
  if (filters.view === 'history') return item.lifecycle !== 'open';
  if (item.lifecycle !== 'open') return false;
  if (filters.view === 'overdue') return item.displayStatus === 'overdue';
  if (filters.view === 'upcoming') {
    return item.displayStatus === 'upcoming' || item.displayStatus === 'due_soon';
  }
  if (filters.view === 'attention') {
    return (
      item.displayStatus === 'overdue' ||
      item.displayStatus === 'due_today' ||
      item.displayStatus === 'due_soon'
    );
  }
  return true;
}

export async function loadVisibleReminders(
  familyId: string,
  filters: ReminderListFilters,
): Promise<{ settings: FamilyReminderSettings; reminders: ReminderListItem[]; today: string }> {
  const db = client();
  const settings = await loadFamilyReminderSettings(familyId);
  const { data, error } = await db
    .from('reminders')
    .select(LIST_COLUMNS)
    .eq('family_id', familyId)
    .order('due_on', { ascending: true });
  if (error) throw new Error('Could not load reminders');
  const reminders = (await attachContext(familyId, data ?? [], settings))
    .filter((item) => matchesFilters(item, filters))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.displayTitle.localeCompare(b.displayTitle));
  return { settings, reminders, today: todayIn(settings.timezone) };
}

export async function loadOverviewReminders(familyId: string): Promise<{
  today: string;
  timezone: string;
  reminders: ReminderListItem[];
}> {
  const settings = await loadFamilyReminderSettings(familyId);
  const today = todayIn(settings.timezone);
  const horizon = addDays(today, 45);
  const filters: ReminderListFilters = {
    q: '',
    kind: '',
    privacy: '',
    owner: '',
    manager: '',
    assigned: '',
    view: 'open',
    layout: 'list',
    month: today.slice(0, 7),
  };
  const { reminders } = await loadVisibleReminders(familyId, filters);
  return {
    today,
    timezone: settings.timezone,
    reminders: reminders.filter((item) => item.dueOn <= horizon).slice(0, 6),
  };
}

export function summarizeReminders(reminders: ReminderListItem[]) {
  return {
    overdue: reminders.filter((item) => item.displayStatus === 'overdue').length,
    dueToday: reminders.filter((item) => item.displayStatus === 'due_today').length,
    dueSoon: reminders.filter((item) => item.displayStatus === 'due_soon').length,
    open: reminders.filter((item) => item.lifecycle === 'open').length,
  };
}

export async function loadReminderDetail(
  familyId: string,
  reminderId: string,
  memberId: string,
  permissions: { edit: boolean },
): Promise<ReminderDetail | null> {
  const db = client();
  const settings = await loadFamilyReminderSettings(familyId);
  const { data: reminder, error } = await db
    .from('reminders')
    .select(
      `${LIST_COLUMNS}, family_id, cancel_reason, replaces_reminder_id, completed_at, dismissed_at, cancelled_at`,
    )
    .eq('family_id', familyId)
    .eq('id', reminderId)
    .maybeSingle();
  if (error) throw new Error('Could not load the reminder');
  if (!reminder) return null;

  const [item] = await attachContext(familyId, [reminder], settings);
  if (!item) return null;

  const [offsets, grants, people, sourceDocument] = await Promise.all([
    db.from('reminder_notice_offsets').select('offset_days').eq('reminder_id', reminderId),
    db
      .from('record_access_grants')
      .select('id, grantee_member_id, access_level, granted_by_user_id, revoked_at')
      .eq('record_type', 'reminder')
      .eq('record_id', reminderId)
      .is('revoked_at', null),
    loadFamilyPeople(familyId),
    item.sourceDocumentId
      ? db
          .from('documents')
          .select('id, archived_at, managed_by_member_id, privacy')
          .eq('id', item.sourceDocumentId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (offsets.error || grants.error || sourceDocument.error) {
    throw new Error('Could not load the reminder');
  }

  const me = people.find((person) => person.id === memberId);
  const steward = isReminderSteward({
    memberId,
    managedByMemberId: item.managedByMemberId,
    ownerMemberIds: item.ownerMemberIds,
    ownerAccessPending: me?.ownerAccessPending ?? true,
  });
  const myGrant = (grants.data ?? []).find((grant) => grant.grantee_member_id === memberId);

  let canEditSourceDocument = false;
  if (item.sourceDocumentId && sourceDocument.data) {
    const { data: owners } = await db
      .from('document_owners')
      .select('member_id')
      .eq('document_id', item.sourceDocumentId);
    const { data: documentGrants } = await db
      .from('record_access_grants')
      .select('grantee_member_id, access_level, revoked_at')
      .eq('record_type', 'document')
      .eq('record_id', item.sourceDocumentId)
      .is('revoked_at', null);
    const ownerMemberIds = (owners ?? []).map((row) => row.member_id);
    const documentSteward = isDocumentSteward({
      memberId,
      managedByMemberId: sourceDocument.data.managed_by_member_id,
      ownerMemberIds,
      ownerAccessPending: me?.ownerAccessPending ?? true,
    });
    const documentGrant = (documentGrants ?? []).find(
      (grant) => grant.grantee_member_id === memberId,
    );
    canEditSourceDocument = canEditDocumentUi({
      archived: sourceDocument.data.archived_at !== null,
      hasEditPermission: permissions.edit,
      steward: documentSteward,
      privacy: sourceDocument.data.privacy,
      hasEditGrant: documentGrant?.access_level === 'edit',
    });
  }

  const canEdit = canEditReminderUi({
    lifecycle: item.lifecycle,
    hasEditPermission: permissions.edit,
    steward,
    privacy: item.privacy,
    hasEditGrant: myGrant?.access_level === 'edit',
    generated: item.generated,
    canEditSourceDocument,
  });

  return {
    ...item,
    familyId: reminder.family_id,
    noticeOffsets: (offsets.data ?? []).map((row) => row.offset_days).sort((a, b) => b - a),
    cancelReason: reminder.cancel_reason,
    replacesReminderId: reminder.replaces_reminder_id,
    completedAt: reminder.completed_at,
    dismissedAt: reminder.dismissed_at,
    cancelledAt: reminder.cancelled_at,
    grants:
      steward && !item.generated
        ? (grants.data ?? []).map((row) => ({
            id: row.id,
            granteeMemberId: row.grantee_member_id,
            accessLevel: row.access_level,
            grantedByUserId: row.granted_by_user_id,
          }))
        : [],
    steward,
    canEdit,
    canComplete: canCompleteReminderUi({
      lifecycle: item.lifecycle,
      canEdit,
      assignedToMemberId: item.assignedToMemberId,
      memberId,
    }),
    canDismiss: item.lifecycle === 'open',
    canReopen: steward && (item.lifecycle === 'completed' || item.lifecycle === 'dismissed'),
    canCancel: steward && !item.generated && item.lifecycle === 'open',
    canShare: steward && !item.generated && item.lifecycle === 'open',
    canReschedule: canEdit && !item.generated,
  };
}
