import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS, REMINDER_KINDS } from '@pokkisham/shared-types';
import { Button } from '@/components/ui/button';
import type { DocumentPerson } from '@/lib/document-data';
import { reminderKindLabel } from '@/lib/reminder-labels';
import type { ReminderListFilters } from '@/lib/reminder-query';

export function ReminderFilters({
  filters,
  people,
}: {
  filters: ReminderListFilters;
  people: DocumentPerson[];
}) {
  return (
    <form
      method="get"
      className="grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      <input type="hidden" name="layout" value={filters.layout} />
      {filters.layout === 'month' && <input type="hidden" name="month" value={filters.month} />}
      <label className="space-y-1.5 text-sm sm:col-span-2">
        <span className="font-medium text-text">Search</span>
        <input
          name="q"
          defaultValue={filters.q}
          placeholder="Search visible reminders"
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        />
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">View</span>
        <select
          name="view"
          defaultValue={filters.view}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="attention">Needs attention</option>
          <option value="overdue">Overdue</option>
          <option value="upcoming">Upcoming</option>
          <option value="open">All open</option>
          <option value="history">History</option>
        </select>
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">Kind</span>
        <select
          name="kind"
          defaultValue={filters.kind}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="">All kinds</option>
          {REMINDER_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {reminderKindLabel(kind)}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">Privacy</span>
        <select
          name="privacy"
          defaultValue={filters.privacy}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="">All privacy levels</option>
          {PRIVACY_LEVELS.map((privacy) => (
            <option key={privacy} value={privacy}>
              {PRIVACY_LEVEL_LABELS[privacy]}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">Owner</span>
        <select
          name="owner"
          defaultValue={filters.owner}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="">Anyone</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.displayName}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">Assigned to</span>
        <select
          name="assigned"
          defaultValue={filters.assigned}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="">Anyone</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.displayName}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end">
        <Button type="submit" size="sm">
          Apply
        </Button>
      </div>
    </form>
  );
}
