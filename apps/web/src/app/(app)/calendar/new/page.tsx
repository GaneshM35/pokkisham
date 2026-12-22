import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CreateReminderForm } from '@/components/reminders/create-reminder-form';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { loadFamilyPeople } from '@/lib/document-data';
import { loadFamilyReminderSettings } from '@/lib/reminder-data';
import { requireWorkspace } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Add reminder' };

export default async function NewReminderPage() {
  const { active, permissions } = await requireWorkspace();
  if (!permissions.has('create')) redirect('/calendar');
  const [people, settings] = await Promise.all([
    loadFamilyPeople(active.familyId),
    loadFamilyReminderSettings(active.familyId),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Add reminder"
        description="Standalone reminders only. Document expiry and renewal reminders are created from document dates."
      />
      <Card>
        <CardHeader title="Reminder details" />
        <CardBody>
          <CreateReminderForm
            familyId={active.familyId}
            currentMemberId={active.memberId}
            people={people}
            timezone={settings.timezone}
          />
        </CardBody>
      </Card>
    </div>
  );
}
