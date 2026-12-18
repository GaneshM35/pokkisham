import type { Money, Ownership, UUID } from '@pokkisham/shared-types';
import { D, type Dec, dec } from './decimal';
import { multiplyMoney, zeroMoney } from './money';

const HUNDRED = new D(100);

export type OwnershipIssue =
  'no_owners' | 'duplicate_owner' | 'share_out_of_range' | 'shares_do_not_total_100';

/** Returns problems with an owner list; an empty array means it is valid. */
export function validateOwnership(owners: readonly Ownership[]): OwnershipIssue[] {
  if (owners.length === 0) return ['no_owners'];
  const issues = new Set<OwnershipIssue>();
  const seen = new Set<UUID>();
  let total = new D(0);
  for (const owner of owners) {
    if (seen.has(owner.memberId)) issues.add('duplicate_owner');
    seen.add(owner.memberId);
    const share = dec(owner.sharePercent);
    if (share.lte(0) || share.gt(HUNDRED)) issues.add('share_out_of_range');
    total = total.plus(share);
  }
  if (!total.eq(HUNDRED)) issues.add('shares_do_not_total_100');
  return [...issues];
}

/** A member's legal share of a record as a fraction between 0 and 1. */
export function ownershipFraction(owners: readonly Ownership[], memberId: UUID): Dec {
  const owner = owners.find((o) => o.memberId === memberId);
  return owner ? dec(owner.sharePercent).dividedBy(HUNDRED) : new D(0);
}

/** The portion of `value` legally owned by `memberId`. */
export function apportion(value: Money, owners: readonly Ownership[], memberId: UUID): Money {
  const fraction = ownershipFraction(owners, memberId);
  return fraction.isZero() ? zeroMoney(value.currency) : multiplyMoney(value, fraction);
}
