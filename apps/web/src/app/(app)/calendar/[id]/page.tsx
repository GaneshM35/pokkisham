import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatDate } from '@pokkisham/business-logic';
import { PrivacyBadge } from '@/components/documents/privacy-badge';
import { ReminderLifecycleActions } from '@/components/reminders/reminder-actions';
import { ReminderStatusBadge } from '@/components/reminders/reminder-status-badge';
import {
  ReminderGrantForm,
  ReminderGrantList,
  ReminderManagerForm,
  ReminderOwnersForm,
  ReminderPrivacyForm,
} from '@/components/reminders/share-forms';
import { ButtonLink } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { loadFamilyPeople } from '@/lib/document-data';
import { loadReminderDetail } from '@/lib/reminder-data';
import { formatDueTime, reminderKindLabel } from '@/lib/reminder-labels';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Reminder' };

export default async function ReminderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { active, permissions } = await requireWorkspace();
  const [reminder, people] = await Promise.all([
    loadReminderDetail(active.familyId, id, active.memberId, { edit: permissions.has('edit') }),
    loadFamilyPeople(active.familyId),
  ]);
  if (!reminder) notFound();

  const peopleById = new Map(people.map((person) => [person.id, person.displayName]));
  const dueTime = formatDueTime(reminder.dueTime);

  return (
    <div className="space-y-6">
      <PageHeader
        title={reminder.displayTitle}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{reminderKindLabel(reminder.kind)}</span>
            <PrivacyBadge privacy={reminder.privacy} />
            <ReminderStatusBadge
              status={reminder.displayStatus}
              daysUntilDue={reminder.daysUntilDue}
            />
          </span>
        }
        action={
          reminder.canEdit ? (
            <ButtonLink href={`/calendar/${reminder.id}/edit`} variant="secondary">
              Edit reminder
            </ButtonLink>
          ) : null
        }
      />

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Details" />
          <CardBody className="space-y-3 text-sm">
            <p className="whitespace-pre-wrap text-text">
              {reminder.description || 'No description yet.'}
            </p>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-text-muted uppercase">Due date</dt>
                <dd>
                  {formatDate(reminder.dueOn)}
                  {dueTime ? ` · ${dueTime}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted uppercase">Timezone</dt>
                <dd>{reminder.timezone}</dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted uppercase">Legal owners</dt>
                <dd>
                  {reminder.ownerMemberIds
                    .map((ownerId) => peopleById.get(ownerId) ?? 'Member')
                    .join(', ') || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted uppercase">Record manager</dt>
                <dd>{peopleById.get(reminder.managedByMemberId) ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted uppercase">Assigned to</dt>
                <dd>
                  {reminder.assignedToMemberId
                    ? (peopleById.get(reminder.assignedToMemberId) ?? 'Member')
                    : 'Unassigned'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted uppercase">Notice offsets</dt>
                <dd>
                  {reminder.noticeOffsets
                    .map((offset) => (offset === 0 ? 'due date' : `${offset}d`))
                    .join(', ') || '—'}
                </dd>
              </div>
            </dl>
            {reminder.sourceDocumentId && reminder.sourceDocumentTitle && (
              <p>
                Source document:{' '}
                <Link
                  href={`/documents/${reminder.sourceDocumentId}`}
                  className="text-primary hover:underline"
                >
                  {reminder.sourceDocumentTitle}
                </Link>
                . Completing this reminder does not mark the document renewed.
              </p>
            )}
            {reminder.generated && !reminder.sourceDocumentTitle && (
              <p className="text-text-muted">The source document is not available to you.</p>
            )}
            {reminder.replacesReminderId && (
              <p>
                Replaces an earlier reminder:{' '}
                <Link
                  href={`/calendar/${reminder.replacesReminderId}`}
                  className="text-primary hover:underline"
                >
                  view history
                </Link>
              </p>
            )}
            {reminder.cancelReason && (
              <p className="text-text-muted">Cancellation reason: {reminder.cancelReason}</p>
            )}
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader
            title="Actions"
            description="A reminder is done only when someone confirms it."
          />
          <CardBody>
            <ReminderLifecycleActions
              reminderId={reminder.id}
              canComplete={reminder.canComplete}
              canDismiss={reminder.canDismiss}
              canReopen={reminder.canReopen}
              canCancel={reminder.canCancel}
            />
          </CardBody>
        </Card>
      </div>

      {reminder.canShare && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader
              title="Privacy and ownership"
              description="Family Admin has no automatic access to private reminders."
            />
            <CardBody className="space-y-6">
              <ReminderPrivacyForm reminderId={reminder.id} privacy={reminder.privacy} />
              <ReminderOwnersForm
                reminderId={reminder.id}
                people={people}
                ownerMemberIds={reminder.ownerMemberIds}
              />
              <ReminderManagerForm
                reminderId={reminder.id}
                people={people}
                managerId={reminder.managedByMemberId}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title="Sharing"
              description="Sharing is separate from assignment. Set privacy to Shared before granting access."
            />
            <CardBody className="space-y-4">
              {reminder.privacy === 'shared' ? (
                <ReminderGrantForm reminderId={reminder.id} people={people} />
              ) : (
                <p className="text-sm text-text-muted">
                  Change privacy to Shared before granting access.
                </p>
              )}
              <ReminderGrantList
                reminderId={reminder.id}
                grants={reminder.grants}
                people={people}
              />
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}
