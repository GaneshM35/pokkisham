'use client';

import { useActionState } from 'react';
import { createFamily } from '@/app/onboarding/actions';
import { FormMessage, SubmitButton, fieldError } from '@/components/forms/form-controls';
import { TextField } from '@/components/ui/field';
import { IDLE } from '@/lib/action-state';

export function CreateFamilyForm({ defaultDisplayName }: { defaultDisplayName: string }) {
  const [state, action] = useActionState(createFamily, IDLE);
  return (
    <form action={action} className="space-y-4" noValidate>
      <TextField
        label="Family name"
        name="familyName"
        placeholder="e.g. Iyer Family"
        required
        error={fieldError(state, 'familyName')}
      />
      <TextField
        label="Your name in this family"
        name="displayName"
        defaultValue={defaultDisplayName}
        required
        error={fieldError(state, 'displayName')}
      />
      <TextField
        label="Relationship"
        name="relationship"
        defaultValue="Self"
        hint="Optional. How the family refers to you."
        error={fieldError(state, 'relationship')}
      />
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingLabel="Creating…">
        Create workspace
      </SubmitButton>
    </form>
  );
}
