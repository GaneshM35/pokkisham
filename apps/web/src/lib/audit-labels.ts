/** Human wording for audit actions. Unknown actions fall back to the raw key. */
const AUDIT_LABELS: Record<string, string> = {
  'family.created': 'created the family workspace',
  'family.updated': 'changed workspace settings',
  'member.added': 'added a person',
  'member.updated': 'edited a person’s details',
  'invitation.created': 'created an invitation',
  'invitation.revoked': 'cancelled an invitation',
  'membership.joined': 'joined the family',
  'membership.role_changed': 'changed a member’s role',
  'membership.revoked': 'removed a member’s access',
  'membership.left': 'left the family',
  'role.created': 'created a custom role',
  'role.updated': 'edited a custom role',
};

export function auditLabel(action: string): string {
  return AUDIT_LABELS[action] ?? action;
}
