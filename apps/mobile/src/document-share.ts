export interface SharePerson {
  id: string;
  displayName: string;
  linkedUserId: string | null;
}

export interface ActiveMembership {
  memberId: string;
  userId: string;
}

/** Recipients must be active members of this family, excluding the caller. */
export function activeShareRecipients(
  people: SharePerson[],
  activeMemberIds: string[],
  selfMemberId: string,
): SharePerson[] {
  const active = new Set(activeMemberIds);
  return people.filter((person) => person.id !== selfMemberId && active.has(person.id));
}

export function grantorDisplayName(
  grantedByUserId: string | null,
  people: SharePerson[],
  memberships: ActiveMembership[],
): string {
  if (!grantedByUserId) return 'A family member';
  const membership = memberships.find((row) => row.userId === grantedByUserId);
  if (membership) {
    return (
      people.find((person) => person.id === membership.memberId)?.displayName ?? 'A family member'
    );
  }
  return (
    people.find((person) => person.linkedUserId === grantedByUserId)?.displayName ??
    'A family member'
  );
}

export function uploadDateLabel(completedAt: string | null, createdAt: string): string {
  return (completedAt ?? createdAt).slice(0, 10);
}
