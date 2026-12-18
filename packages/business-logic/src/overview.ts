import type { FamilySnapshot, ISODate } from '@pokkisham/shared-types';
import { summarizeCoverage } from './insurance';
import {
  calculateAllocation,
  calculateMemberBreakdown,
  calculateNetWorth,
  summarizeInvestments,
} from './portfolio';
import { upcomingReminders } from './reminders';

export type FamilyOverview = ReturnType<typeof buildFamilyOverview>;

/** Every figure on the family dashboard, derived from one snapshot. Shared by web and mobile. */
export function buildFamilyOverview(snapshot: FamilySnapshot, today: ISODate) {
  const ctx = { baseCurrency: snapshot.baseCurrency, fx: snapshot.fx };
  const membersById = new Map(snapshot.members.map((m) => [m.id, m]));
  const nameOf = (id: string) => membersById.get(id)?.displayName ?? 'Unknown member';

  return {
    today,
    familyName: snapshot.family.name,
    fx: snapshot.fx,
    netWorth: calculateNetWorth(snapshot.assets, snapshot.liabilities, ctx),
    investments: summarizeInvestments(snapshot.assets, ctx),
    allocation: calculateAllocation(snapshot.assets, ctx),
    members: calculateMemberBreakdown(
      snapshot.members,
      snapshot.assets,
      snapshot.liabilities,
      ctx,
    ).map((m) => ({ ...m, relationship: membersById.get(m.memberId)?.relationship ?? '' })),
    coverage: summarizeCoverage(snapshot.policies, { ...ctx, today }),
    reminders: upcomingReminders(snapshot.reminders, today, { windowDays: 45, limit: 6 }).map(
      (r) => ({ ...r, ownerName: r.ownerMemberId ? nameOf(r.ownerMemberId) : null }),
    ),
    activity: [...snapshot.activity]
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .map((a) => ({ ...a, actorName: nameOf(a.actorMemberId) })),
  };
}
