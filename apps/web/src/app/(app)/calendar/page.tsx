import type { Metadata } from 'next';
import Link from 'next/link';
import { MonthCalendar } from '@/components/reminders/month-calendar';
import { ReminderFilters } from '@/components/reminders/reminder-filters';
import { ReminderList } from '@/components/reminders/reminder-list';
import { ButtonLink } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { loadFamilyPeople } from '@/lib/document-data';
import { loadVisibleReminders, summarizeReminders } from '@/lib/reminder-data';
import { parseReminderListFilters } from '@/lib/reminder-query';
import { requireWorkspace } from '@/lib/workspace';
import { todayIn } from '@pokkisham/business-logic';

export const metadata: Metadata = { title: 'Calendar' };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { active, permissions } = await requireWorkspace();
  const today = todayIn();
  const rawParams = await searchParams;
  const filters = parseReminderListFilters(rawParams, today.slice(0, 7));
  if (filters.layout === 'month' && typeof rawParams.view !== 'string') {
    filters.view = 'open';
  }
  const [people, listed, open] = await Promise.all([
    loadFamilyPeople(active.familyId),
    loadVisibleReminders(active.familyId, filters),
    loadVisibleReminders(active.familyId, {
      ...filters,
      q: '',
      kind: '',
      privacy: '',
      owner: '',
      manager: '',
      assigned: '',
      view: 'open',
      layout: 'list',
    }),
  ]);
  const summary = summarizeReminders(open.reminders);
  const listHref = `/calendar?${new URLSearchParams({ layout: 'list', view: filters.view }).toString()}`;
  const monthHref = `/calendar?${new URLSearchParams({
    layout: 'month',
    month: filters.month,
    view: 'open',
  }).toString()}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar"
        description="Reminders you are allowed to see. Hidden records never appear here."
        action={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/notifications" variant="secondary">
              Notifications
            </ButtonLink>
            {permissions.has('create') ? (
              <ButtonLink href="/calendar/new">Add reminder</ButtonLink>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium tracking-wide text-text-muted uppercase">Open</p>
          <p className="mt-2 text-2xl font-semibold">{summary.open}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium tracking-wide text-text-muted uppercase">Overdue</p>
          <p className="mt-2 text-2xl font-semibold">{summary.overdue}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium tracking-wide text-text-muted uppercase">Due today</p>
          <p className="mt-2 text-2xl font-semibold">{summary.dueToday}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium tracking-wide text-text-muted uppercase">Due soon</p>
          <p className="mt-2 text-2xl font-semibold">{summary.dueSoon}</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        <ButtonLink
          href={listHref}
          variant={filters.layout === 'list' ? 'primary' : 'secondary'}
          size="sm"
        >
          List
        </ButtonLink>
        <ButtonLink
          href={monthHref}
          variant={filters.layout === 'month' ? 'primary' : 'secondary'}
          size="sm"
        >
          Month
        </ButtonLink>
      </div>

      <ReminderFilters filters={filters} people={people} />

      <Card>
        <CardHeader
          title={filters.layout === 'month' ? 'Month view' : 'Reminders'}
          description={`${listed.reminders.length} visible ${
            listed.reminders.length === 1 ? 'reminder' : 'reminders'
          }. Due dates stay calendar dates in ${listed.settings.timezone}.`}
          action={
            <Link href="/calendar?view=overdue" className="text-xs text-primary hover:underline">
              Overdue
            </Link>
          }
        />
        <CardBody>
          {filters.layout === 'month' ? (
            <MonthCalendar filters={filters} reminders={listed.reminders} today={listed.today} />
          ) : (
            <ReminderList reminders={listed.reminders} empty="No reminders match these filters." />
          )}
        </CardBody>
      </Card>
    </div>
  );
}
