'use client';

import { useActionState } from 'react';
import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';
import {
  archiveDocument,
  grantDocumentAccess,
  revokeDocumentAccess,
  setCurrentDocumentVersion,
  setDocumentManager,
  setDocumentOwners,
  setDocumentPrivacy,
} from '@/app/(app)/documents/actions';
import { FormMessage, SubmitButton } from '@/components/forms/form-controls';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/field';
import type { DocumentGrantItem, DocumentPerson } from '@/lib/document-data';
import { IDLE } from '@/lib/action-state';

export function PrivacyForm({ documentId, privacy }: { documentId: string; privacy: string }) {
  const [state, action] = useActionState(setDocumentPrivacy, IDLE);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="documentId" value={documentId} />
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

export function OwnersForm({
  documentId,
  people,
  ownerMemberIds,
}: {
  documentId: string;
  people: DocumentPerson[];
  ownerMemberIds: string[];
}) {
  const [state, action] = useActionState(setDocumentOwners, IDLE);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="documentId" value={documentId} />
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

export function ManagerForm({
  documentId,
  people,
  managerId,
}: {
  documentId: string;
  people: DocumentPerson[];
  managerId: string;
}) {
  const [state, action] = useActionState(setDocumentManager, IDLE);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="documentId" value={documentId} />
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

export function GrantForm({
  documentId,
  people,
}: {
  documentId: string;
  people: DocumentPerson[];
}) {
  const [state, action] = useActionState(grantDocumentAccess, IDLE);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="documentId" value={documentId} />
      <FormMessage state={state} />
      <SelectField label="Share with" name="granteeMemberId" required>
        <option value="">Choose a person</option>
        {people.map((person) => (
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

export function RevokeGrantButton({
  documentId,
  grantId,
}: {
  documentId: string;
  grantId: string;
}) {
  const [state, action] = useActionState(revokeDocumentAccess, IDLE);
  return (
    <form action={action}>
      <input type="hidden" name="documentId" value={documentId} />
      <input type="hidden" name="grantId" value={grantId} />
      <FormMessage state={state} />
      <SubmitButton variant="danger" size="sm" pendingLabel="Revoking…">
        Revoke
      </SubmitButton>
    </form>
  );
}

export function ArchiveForm({ documentId }: { documentId: string }) {
  const [state, action] = useActionState(archiveDocument, IDLE);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm('Archive this document? It stays stored and visible to stewards.')) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="documentId" value={documentId} />
      <FormMessage state={state} />
      <SubmitButton variant="danger" pendingLabel="Archiving…">
        Archive document
      </SubmitButton>
    </form>
  );
}

export function MakeCurrentButton({
  documentId,
  versionId,
}: {
  documentId: string;
  versionId: string;
}) {
  const [state, action] = useActionState(setCurrentDocumentVersion, IDLE);
  return (
    <form action={action}>
      <input type="hidden" name="documentId" value={documentId} />
      <input type="hidden" name="versionId" value={versionId} />
      <FormMessage state={state} />
      <Button type="submit" variant="secondary" size="sm">
        Make current
      </Button>
    </form>
  );
}

export function GrantList({
  documentId,
  grants,
  people,
}: {
  documentId: string;
  grants: DocumentGrantItem[];
  people: DocumentPerson[];
}) {
  const names = new Map(people.map((person) => [person.id, person.displayName]));
  const namesByUser = new Map(
    people
      .filter((person) => person.linkedUserId)
      .map((person) => [person.linkedUserId as string, person.displayName]),
  );
  if (grants.length === 0) {
    return <p className="text-sm text-text-muted">No explicit shares yet.</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {grants.map((grant) => (
        <li key={grant.id} className="flex items-center justify-between gap-3 py-2 text-sm">
          <span>
            {names.get(grant.granteeMemberId) ?? 'Family member'} · {grant.accessLevel} · Active
            <span className="block text-xs text-text-muted">
              Granted by{' '}
              {grant.grantedByUserId
                ? (namesByUser.get(grant.grantedByUserId) ?? 'A family member')
                : 'A family member'}
            </span>
          </span>
          <RevokeGrantButton documentId={documentId} grantId={grant.id} />
        </li>
      ))}
    </ul>
  );
}
