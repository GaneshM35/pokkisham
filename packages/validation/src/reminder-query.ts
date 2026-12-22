import { PRIVACY_LEVELS, REMINDER_KINDS } from '@pokkisham/shared-types';
import { isValidISODate } from '@pokkisham/business-logic';

export const REMINDER_VIEWS = ['attention', 'upcoming', 'overdue', 'open', 'history'] as const;
export type ReminderView = (typeof REMINDER_VIEWS)[number];

export const REMINDER_LAYOUTS = ['list', 'month'] as const;
export type ReminderLayout = (typeof REMINDER_LAYOUTS)[number];

export interface ReminderListFilters {
  q: string;
  kind: string;
  privacy: string;
  owner: string;
  manager: string;
  assigned: string;
  view: ReminderView;
  layout: ReminderLayout;
  month: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-\d{2}$/;

export function parseReminderListFilters(
  params: Record<string, string | string[] | undefined>,
  todayMonth: string,
): ReminderListFilters {
  const one = (key: string) => {
    const value = params[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  const kind = one('kind');
  const privacy = one('privacy');
  const view = one('view');
  const layout = one('layout');
  const month = one('month');
  const monthValue = MONTH.test(month) && isValidISODate(`${month}-01`) ? month : todayMonth;
  return {
    q: one('q').slice(0, 120),
    kind: (REMINDER_KINDS as readonly string[]).includes(kind) ? kind : '',
    privacy: (PRIVACY_LEVELS as readonly string[]).includes(privacy) ? privacy : '',
    owner: UUID.test(one('owner')) ? one('owner') : '',
    manager: UUID.test(one('manager')) ? one('manager') : '',
    assigned: UUID.test(one('assigned')) ? one('assigned') : '',
    view: (REMINDER_VIEWS as readonly string[]).includes(view)
      ? (view as ReminderView)
      : 'attention',
    layout: (REMINDER_LAYOUTS as readonly string[]).includes(layout)
      ? (layout as ReminderLayout)
      : 'list',
    month: monthValue,
  };
}
