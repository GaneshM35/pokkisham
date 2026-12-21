export interface StewardshipInput {
  memberId: string;
  managedByMemberId: string;
  ownerMemberIds: string[];
  ownerAccessPending: boolean;
}

export function isDocumentSteward(input: StewardshipInput): boolean {
  if (input.memberId === input.managedByMemberId) return true;
  return input.ownerMemberIds.includes(input.memberId) && !input.ownerAccessPending;
}

export function canEditDocumentUi(input: {
  archived: boolean;
  hasEditPermission: boolean;
  steward: boolean;
  privacy: string;
  hasEditGrant: boolean;
}): boolean {
  if (input.archived || !input.hasEditPermission) return false;
  if (input.steward) return true;
  if (input.privacy === 'family') return true;
  return input.privacy === 'shared' && input.hasEditGrant;
}
