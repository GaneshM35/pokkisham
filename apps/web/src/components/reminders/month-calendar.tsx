import Link from 'next/link';
import { monthGrid, monthLabel, shiftMonth } from '@/lib/reminder-calendar';
import type { ReminderListItem } from '@/lib/reminder-data';
import type { ReminderListFilters } from '@/lib/reminder-query';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function queryFor(filters: ReminderListFilters, month: string): string {
  const params = new URLSearchParams();
  params.set('layout', 'month');
  params.set('month', month);
  if (filters.q) params.set('q', filters.q);
  if (filters.kind) params.set('kind', filters.kind);
  if (filters.privacy) params.set('privacy', filters.privacy);
  if (filters.owner) params.set('owner', filters.owner);
  if (filters.assigned) params.set('assigned', filters.assigned);
  if (filters.view) params.set('view', filters.view);
  return `/calendar?${params.toString()}`;
}

export function MonthCalendar({
  filters,
  reminders,
  today,
}: {
  filters: ReminderListFilters;
  reminders: ReminderListItem[];
  today: string;
}) {
  const byDate = new Map<string, ReminderListItem[]>();
  for (const reminder of reminders) {
    const list = byDate.get(reminder.dueOn) ?? [];
    list.push(reminder);
    byDate.set(reminder.dueOn, list);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={queryFor(filters, shiftMonth(filters.month, -1))}
          className="text-sm text-primary hover:underline"
        >
          Previous month
        </Link>
        <h2 className="text-sm font-semibold">{monthLabel(filters.month)}</h2>
        <Link
          href={queryFor(filters, shiftMonth(filters.month, 1))}
          className="text-sm text-primary hover:underline"
        >
          Next month
        </Link>
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-border bg-border text-xs">
        {WEEKDAYS.map((day) => (
          <div key={day} className="bg-surface-muted px-2 py-2 font-medium text-text-muted">
            {day}
          </div>
        ))}
        {monthGrid(filters.month).map((cell) => {
          const items = byDate.get(cell.date) ?? [];
          return (
            <div
              key={cell.date}
              className={`min-h-24 bg-surface p-2 ${cell.inMonth ? '' : 'opacity-40'} ${
                cell.date === today ? 'ring-1 ring-primary ring-inset' : ''
              }`}
            >
              <p className="font-medium tabular-nums">{Number(cell.date.slice(8))}</p>
              <ul className="mt-1 space-y-1">
                {items.slice(0, 3).map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/calendar/${item.id}`}
                      className="block truncate text-primary hover:underline"
                    >
                      {item.displayTitle}
                    </Link>
                  </li>
                ))}
                {items.length > 3 && <li className="text-text-muted">+{items.length - 3} more</li>}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
