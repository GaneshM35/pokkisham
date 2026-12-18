'use client';

import { useActionState, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { formatDate } from '@pokkisham/business-logic';
import {
  addPerson,
  changeMemberRole,
  createInvitation,
  leaveFamily,
  revokeInvitation,
  revokeMembership,
  type InviteResult,
} from '@/app/(app)/family/actions';
import { FormMessage, SubmitButton, fieldError } from '@/components/forms/form-controls';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from '@/components/ui/field';
import { IDLE, type ActionState } from '@/lib/action-state';

export interface RoleOption {
  id: string;
  name: string;
}

export interface PersonOption {
  id: string;
  name: string;
}

function confirmSubmit(message: string) {
  return (event: React.FormEvent<HTMLFormElement>) => {
    if (!window.confirm(message)) event.preventDefault();
  };
}

export function InviteForm({
  familyId,
  roles,
  linkablePeople,
}: {
  familyId: string;
  roles: RoleOption[];
  linkablePeople: PersonOption[];
}) {
  const [state, action] = useActionState<ActionState<InviteResult>, FormData>(
    createInvitation,
    IDLE,
  );
  const [memberId, setMemberId] = useState('');

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4" noValidate>
        <input type="hidden" name="familyId" value={familyId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Email address"
            name="email"
            type="email"
            autoComplete="off"
            required
            error={fieldError(state, 'email')}
          />
          <SelectField label="Role" name="roleId" required error={fieldError(state, 'roleId')}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </SelectField>
        </div>
        {linkablePeople.length > 0 && (
          <SelectField
            label="Who is this?"
            name="memberId"
            value={memberId}
            onChange={(e) => setMemberId(e.target.value)}
            hint="Link a login to someone already in the family (they keep their ownership), or add a new person."
          >
            <option value="">A new person</option>
            {linkablePeople.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
        )}
        {memberId === '' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Their name"
              name="displayName"
              required
              error={fieldError(state, 'displayName')}
            />
            <TextField
              label="Relationship"
              name="relationship"
              placeholder="e.g. Spouse"
              error={fieldError(state, 'relationship')}
            />
          </div>
        )}
        {state.status === 'error' && <FormMessage state={state} />}
        <SubmitButton pendingLabel="Creating link…">Create invitation link</SubmitButton>
      </form>
      {state.status === 'success' && state.data && <InviteLink result={state.data} />}
    </div>
  );
}

function InviteLink({ result }: { result: InviteResult }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2 rounded-md border border-primary/30 bg-primary-soft p-4 text-sm">
      <p className="font-medium text-text">Invitation link for {result.email}</p>
      <div className="flex gap-2">
        <input
          readOnly
          value={result.link}
          aria-label="Invitation link"
          className="h-9 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 font-mono text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button
          size="sm"
          variant="secondary"
          className="h-9"
          onClick={async () => {
            await navigator.clipboard.writeText(result.link);
            setCopied(true);
          }}
        >
          {copied ? (
            <Check className="size-4" aria-hidden />
          ) : (
            <Copy className="size-4" aria-hidden />
          )}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p className="text-xs text-text-muted">
        Send it privately. It works once, only for {result.email}, until{' '}
        {formatDate(result.expiresAt.slice(0, 10))}. It is shown only now — create a new one if it
        is lost.
      </p>
    </div>
  );
}

export function AddPersonForm({ familyId }: { familyId: string }) {
  const [state, action] = useActionState(addPerson, IDLE);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="familyId" value={familyId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Name"
          name="displayName"
          required
          error={fieldError(state, 'displayName')}
        />
        <TextField
          label="Relationship"
          name="relationship"
          placeholder="e.g. Mother, Son"
          error={fieldError(state, 'relationship')}
        />
      </div>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">
        Add person
      </SubmitButton>
    </form>
  );
}

export function RoleSelectForm({
  membershipId,
  currentRoleId,
  roles,
  personName,
}: {
  membershipId: string;
  currentRoleId: string;
  roles: RoleOption[];
  personName: string;
}) {
  const [state, action] = useActionState(changeMemberRole, IDLE);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="membershipId" value={membershipId} />
      <label className="sr-only" htmlFor={`role-${membershipId}`}>
        Role for {personName}
      </label>
      <select
        id={`role-${membershipId}`}
        name="roleId"
        defaultValue={currentRoleId}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="h-8 rounded-md border border-border bg-surface px-2 text-xs"
      >
        {roles.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
      {state.status === 'error' && <p className="text-xs text-negative">{state.message}</p>}
    </form>
  );
}

export function RevokeAccessButton({
  membershipId,
  personName,
}: {
  membershipId: string;
  personName: string;
}) {
  const [state, action] = useActionState(revokeMembership, IDLE);
  return (
    <form
      action={action}
      onSubmit={confirmSubmit(
        `Remove ${personName}’s access? Their records, legal ownership and history stay unchanged.`,
      )}
      className="flex flex-col items-end gap-1"
    >
      <input type="hidden" name="membershipId" value={membershipId} />
      <SubmitButton variant="danger" size="sm" pendingLabel="Removing…">
        Remove access
      </SubmitButton>
      {state.status === 'error' && <p className="text-xs text-negative">{state.message}</p>}
    </form>
  );
}

export function RevokeInvitationButton({ invitationId }: { invitationId: string }) {
  const [state, action] = useActionState(revokeInvitation, IDLE);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="invitationId" value={invitationId} />
      <SubmitButton variant="ghost" size="sm" pendingLabel="Cancelling…">
        Cancel
      </SubmitButton>
      {state.status === 'error' && <p className="text-xs text-negative">{state.message}</p>}
    </form>
  );
}

export function LeaveFamilyButton({
  familyId,
  familyName,
}: {
  familyId: string;
  familyName: string;
}) {
  const [state, action] = useActionState(leaveFamily, IDLE);
  return (
    <form
      action={action}
      onSubmit={confirmSubmit(
        `Leave ${familyName}? You will lose access immediately. Records you own stay in the family.`,
      )}
      className="flex flex-col items-end gap-1"
    >
      <input type="hidden" name="familyId" value={familyId} />
      <SubmitButton variant="ghost" size="sm" pendingLabel="Leaving…">
        Leave family
      </SubmitButton>
      {state.status === 'error' && (
        <p className="max-w-56 text-right text-xs text-negative">{state.message}</p>
      )}
    </form>
  );
}
