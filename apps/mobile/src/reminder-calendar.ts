import { isValidISODate } from '@pokkisham/business-logic';

export interface CalendarCell {
  date: string;
  inMonth: boolean;
}

/** Month grid using date-only arithmetic. Due dates are never timezone-converted. */
export function monthGrid(month: string): CalendarCell[] {
  const start = `${month}-01`;
  if (!isValidISODate(start)) return [];
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const firstWeekday = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cells: CalendarCell[] = [];
  for (let i = 0; i < firstWeekday; i += 1) {
    const date = shiftDate(start, i - firstWeekday);
    cells.push({ date, inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ date: `${month}-${String(day).padStart(2, '0')}`, inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const last = cells[cells.length - 1]?.date ?? start;
    cells.push({ date: shiftDate(last, 1), inMonth: false });
  }
  return cells;
}

export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const next = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
}

function shiftDate(date: string, days: number): string {
  const [year, monthNumber, day] = date.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(year, monthNumber - 1, day + days));
  return next.toISOString().slice(0, 10);
}

export function monthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const names = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return `${names[monthNumber - 1] ?? month} ${year}`;
}
