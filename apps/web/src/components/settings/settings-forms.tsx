'use client';

import { useActionState } from 'react';
import {
  ADMIN_PERMISSIONS,
  DATA_PERMISSIONS,
  PERMISSION_LABELS,
  SUPPORTED_CURRENCIES,
  type Permission,
} from '@pokkisham/shared-types';
import { sendMyPasswordResetLink } from '@/app/(auth)/actions';
import {
  createCustomRole,
  updateFamilySettings,
  updateProfile,
} from '@/app/(app)/settings/actions';
import { FormMessage, SubmitButton, fieldError } from '@/components/forms/form-controls';
import { SelectField, TextField } from '@/components/ui/field';
import { IDLE } from '@/lib/action-state';

export function ProfileForm({ displayName }: { displayName: string }) {
  const [state, action] = useActionState(updateProfile, IDLE);
  return (
    <form action={action} className="space-y-3" noValidate>
      <TextField
        label="Display name"
        name="displayName"
        defaultValue={displayName}
        required
        hint="Your account name. Each family can also know you by a different name."
        error={fieldError(state, 'displayName')}
      />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">
        Save profile
      </SubmitButton>
    </form>
  );
}

export function PasswordResetLinkForm() {
  const [state, action] = useActionState(sendMyPasswordResetLink, IDLE);
  return (
    <form action={action} className="space-y-3">
      <FormMessage state={state} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="Sending…">
        Email me a password reset link
      </SubmitButton>
    </form>
  );
}

export function FamilySettingsForm({
  familyId,
  familyName,
  baseCurrency,
}: {
  familyId: string;
  familyName: string;
  baseCurrency: string;
}) {
  const [state, action] = useActionState(updateFamilySettings, IDLE);
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="familyId" value={familyId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Family name"
          name="familyName"
          defaultValue={familyName}
          required
          error={fieldError(state, 'familyName')}
        />
        <SelectField
          label="Base currency"
          name="baseCurrency"
          defaultValue={baseCurrency}
          hint="Totals are reported in this currency."
        >
          {SUPPORTED_CURRENCIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </SelectField>
      </div>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="Saving…">
        Save workspace
      </SubmitButton>
    </form>
  );
}

export function CustomRoleForm({
  familyId,
  myPermissions,
}: {
  familyId: string;
  myPermissions: Permission[];
}) {
  const [state, action] = useActionState(createCustomRole, IDLE);
  const groups = [
    { title: 'Data', keys: DATA_PERMISSIONS },
    { title: 'Administration', keys: ADMIN_PERMISSIONS },
  ];
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="familyId" value={familyId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Role name" name="name" required error={fieldError(state, 'name')} />
        <TextField
          label="Description"
          name="description"
          placeholder="Optional"
          error={fieldError(state, 'description')}
        />
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Permissions</legend>
        <p className="mt-0.5 text-xs text-text-muted">
          You can only grant permissions you hold. None of these lets anyone see another member’s
          private records.
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="mb-1.5 text-xs font-medium tracking-wide text-text-subtle uppercase">
                {group.title}
              </p>
              <ul className="space-y-1.5">
                {group.keys.map((key) => {
                  const allowed = myPermissions.includes(key);
                  return (
                    <li key={key}>
                      <label className="flex items-center gap-2 text-sm has-disabled:opacity-50">
                        <input
                          type="checkbox"
                          name="permissions"
                          value={key}
                          disabled={!allowed}
                          className="size-4 accent-primary"
                        />
                        {PERMISSION_LABELS[key]}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        {fieldError(state, 'permissions') && (
          <p className="mt-2 text-xs text-negative">{fieldError(state, 'permissions')}</p>
        )}
      </fieldset>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="Creating…">
        Create role
      </SubmitButton>
    </form>
  );
}
