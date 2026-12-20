import { RETENTION } from './constants.mjs';

function utcDay(date) {
  return date.toISOString().slice(0, 10);
}

function utcMonth(date) {
  return date.toISOString().slice(0, 7);
}

function isoWeek(date) {
  const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = copy.getUTCDay() || 7;
  copy.setUTCDate(copy.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((copy - yearStart) / 86400000 + 1) / 7);
  return `${copy.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function newestPer(backups, keyFn, limit) {
  const groups = new Map();
  for (const backup of backups) {
    const key = keyFn(backup.createdAt);
    const current = groups.get(key);
    if (!current || backup.createdAt > current.createdAt) groups.set(key, backup);
  }
  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .slice(0, limit)
    .map((entry) => entry[1].id);
}

/**
 * Keep 14 daily, 8 weekly and 12 monthly backups by promotion, not by copying.
 * The newest backup and the recorded known-good backup are never removed.
 */
export function selectRetainedBackups(backups, knownGoodId, policy = RETENTION) {
  const good = backups
    .filter((backup) => backup.status === 'good')
    .map((backup) => ({ ...backup, createdAt: new Date(backup.createdAt) }))
    .sort((a, b) => b.createdAt - a.createdAt);

  const keep = new Set();
  if (good[0]) keep.add(good[0].id);
  if (knownGoodId) keep.add(knownGoodId);

  for (const id of newestPer(good, utcDay, policy.daily)) keep.add(id);
  for (const id of newestPer(good, isoWeek, policy.weekly)) keep.add(id);
  for (const id of newestPer(good, utcMonth, policy.monthly)) keep.add(id);

  return {
    keep: [...keep],
    remove: good.filter((backup) => !keep.has(backup.id)).map((backup) => backup.id),
  };
}
