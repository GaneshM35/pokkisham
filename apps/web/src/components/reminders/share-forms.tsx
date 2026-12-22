'use client';

import { useActionState } from 'react';
import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';
import {
  grantReminderAccess,
  revokeReminderAccess,
  setReminderManager,
  setReminderOwners,
  setReminderPrivacy,
} from '@/app/(app)/calendar/actions';
import { FormMessage, SubmitButton } from '@/components/forms/form-controls';
import { SelectField } from '@/components/ui/field';
import type { DocumentPerson } from '@/lib/document-data';
import type { ReminderGrantItem } from '@/lib/reminder-data';
import { IDLE } from '@/lib/action-state';

export function ReminderPrivacyForm({
  reminderId,
  privacy,
}: {
  reminderId: string;
  privacy: string;
}) {
  const [state, action] = useActionState(setReminderPrivacy, IDLE);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="reminderId" value={reminderId} />
      <FormMessage state={state} />
      <SelectField key={privacy} label="Who can see this" name="privacy" defaultValue={privacy}>
        {PRIVACY_LEVELS.map((value) => (
          <option key={value} value={value}>
            {PRIVACY_LEVEL_LABELS[value]}
          </option>
        ))}
      </SelectField>
      <SubmitButton pendingLabel="Saving…">Update privacy</SubmitButton>
    </form>
  );
}

export function ReminderOwnersForm({
  reminderId,
  people,
  ownerMemberIds,
}: {
  reminderId: string;
  people: DocumentPerson[];
  ownerMemberIds: string[];
}) {
  const [state, action] = useActionState(setReminderOwners, IDLE);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="reminderId" value={reminderId} />
      <FormMessage state={state} />
      <fieldset key={ownerMemberIds.join(',')} className="space-y-2">
        <legend className="text-sm font-medium">Legal owners</legend>
        {people.map((person) => (
          <label key={person.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="ownerMemberIds"
              value={person.id}
              defaultChecked={ownerMemberIds.includes(person.id)}
            />
            {person.displayName}
          </label>
        ))}
      </fieldset>
      <SubmitButton pendingLabel="Saving…">Update owners</SubmitButton>
    </form>
  );
}

export function ReminderManagerForm({
  reminderId,
  people,
  managerId,
}: {
  reminderId: string;
  people: DocumentPerson[];
  managerId: string;
}) {
  const [state, action] = useActionState(setReminderManager, IDLE);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="reminderId" value={reminderId} />
      <FormMessage state={state} />
      <SelectField key={managerId} label="Record manager" name="memberId" defaultValue={managerId}>
        {people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.displayName}
          </option>
        ))}
      </SelectField>
      <SubmitButton pendingLabel="Saving…">Update manager</SubmitButton>
    </form>
  );
}

export function ReminderGrantForm({
  reminderId,
  people,
}: {
  reminderId: string;
  people: DocumentPerson[];
}) {
  const [state, action] = useActionState(grantReminderAccess, IDLE);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="reminderId" value={reminderId} />
      <FormMessage state={state} />
      <SelectField label="Share with" name="granteeMemberId" required>
        <option value="">Choose a person</option>
        {people
          .filter((person) => person.linkedUserId && !person.ownerAccessPending)
          .map((person) => (
            <option key={person.id} value={person.id}>
              {person.displayName}
            </option>
          ))}
      </SelectField>
      <SelectField label="Access" name="accessLevel" defaultValue="view">
        <option value="view">View</option>
        <option value="edit">Edit</option>
      </SelectField>
      <SubmitButton pendingLabel="Sharing…">Grant access</SubmitButton>
    </form>
  );
}

function RevokeGrantButton({ reminderId, grantId }: { reminderId: string; grantId: string }) {
  const [state, action] = useActionState(revokeReminderAccess, IDLE);
  return (
    <form action={action}>
      <input type="hidden" name="reminderId" value={reminderId} />
      <input type="hidden" name="grantId" value={grantId} />
      <FormMessage state={state} />
      <SubmitButton variant="danger" size="sm" pendingLabel="Revoking…">
        Revoke
      </SubmitButton>
    </form>
  );
}

export function ReminderGrantList({
  reminderId,
  grants,
  people,
}: {
  reminderId: string;
  grants: ReminderGrantItem[];
  people: DocumentPerson[];
}) {
  const names = new Map(people.map((person) => [person.id, person.displayName]));
  if (grants.length === 0) {
    return <p className="text-sm text-text-muted">No explicit shares yet.</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {grants.map((grant) => (
        <li key={grant.id} className="flex items-center justify-between gap-3 py-2 text-sm">
          <span>
            {names.get(grant.granteeMemberId) ?? 'Family member'} · {grant.accessLevel} · Active
          </span>
          <RevokeGrantButton reminderId={reminderId} grantId={grant.id} />
        </li>
      ))}
    </ul>
  );
}
