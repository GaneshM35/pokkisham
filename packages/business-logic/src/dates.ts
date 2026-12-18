import type { ISODate } from '@pokkisham/shared-types';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
export const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

export class InvalidDateError extends Error {
  constructor(value: string) {
    super(`Invalid ISO date: ${JSON.stringify(value)}`);
    this.name = 'InvalidDateError';
  }
}

/** Parses YYYY-MM-DD into a UTC-midnight epoch, rejecting impossible dates. */
function toUtcMs(date: ISODate): number {
  const match = ISO_DATE_PATTERN.exec(date);
  if (!match) throw new InvalidDateError(date);
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new InvalidDateError(date);
  }
  return ms;
}

function fromUtcMs(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isValidISODate(value: string): boolean {
  try {
    toUtcMs(value);
    return true;
  } catch {
    return false;
  }
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

export function addDays(date: ISODate, days: number): ISODate {
  return fromUtcMs(toUtcMs(date) + days * MS_PER_DAY);
}

/** India observes no daylight saving, so a fixed offset is exact. */
const IST_OFFSET_MS = 330 * 60_000;

/** The calendar date at `now` in the given IANA time zone. */
export function todayIn(timeZone: string = DEFAULT_TIME_ZONE, now: Date = new Date()): ISODate {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch (error) {
    // Some JS engines (e.g. older Hermes builds) lack full time-zone support.
    if (timeZone === DEFAULT_TIME_ZONE) return fromUtcMs(now.getTime() + IST_OFFSET_MS);
    throw error;
  }
}

/** "18 Dec 2026". Deterministic across platforms (no locale data needed). */
export function formatDate(date: ISODate): string {
  const d = new Date(toUtcMs(date));
  return `${d.getUTCDate()} ${MONTH_SHORT_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
