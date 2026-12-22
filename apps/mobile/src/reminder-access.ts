export function isReminderSteward(input: {
  memberId: string;
  managedByMemberId: string;
  ownerMemberIds: string[];
  ownerAccessPending: boolean;
}): boolean {
  if (input.memberId === input.managedByMemberId) return true;
  return input.ownerMemberIds.includes(input.memberId) && !input.ownerAccessPending;
}

export function canEditReminderUi(input: {
  lifecycle: string;
  hasEditPermission: boolean;
  steward: boolean;
  privacy: string;
  hasEditGrant: boolean;
  generated: boolean;
  canEditSourceDocument: boolean;
}): boolean {
  if (input.lifecycle !== 'open') return false;
  if (input.generated) return input.canEditSourceDocument;
  if (!input.hasEditPermission) return false;
  if (input.steward) return true;
  if (input.privacy === 'family') return true;
  return input.privacy === 'shared' && input.hasEditGrant;
}

export function canCompleteReminderUi(input: {
  lifecycle: string;
  canEdit: boolean;
  assignedToMemberId: string | null;
  memberId: string;
}): boolean {
  if (input.lifecycle !== 'open') return false;
  if (input.canEdit) return true;
  return input.assignedToMemberId === input.memberId;
}
