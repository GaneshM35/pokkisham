import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { EditReminderForm } from '@/components/reminders/edit-reminder-form';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { loadFamilyPeople } from '@/lib/document-data';
import { loadReminderDetail } from '@/lib/reminder-data';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Edit reminder' };

export default async function EditReminderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { active, permissions } = await requireWorkspace();
  const [reminder, people] = await Promise.all([
    loadReminderDetail(active.familyId, id, active.memberId, { edit: permissions.has('edit') }),
    loadFamilyPeople(active.familyId),
  ]);
  if (!reminder) notFound();
  if (!reminder.canEdit) redirect(`/calendar/${id}`);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title={`Edit ${reminder.displayTitle}`}
        description="Editors can change details. Sharing stays with stewards."
      />
      <Card>
        <CardHeader title="Reminder details" />
        <CardBody>
          <EditReminderForm reminder={reminder} people={people} />
        </CardBody>
      </Card>
    </div>
  );
}
