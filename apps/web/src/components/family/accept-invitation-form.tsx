'use client';

import { useActionState } from 'react';
import { acceptInvitation } from '@/app/invite/[token]/actions';
import { FormMessage, SubmitButton } from '@/components/forms/form-controls';
import { IDLE } from '@/lib/action-state';

export function AcceptInvitationForm({ token }: { token: string }) {
  const [state, action] = useActionState(acceptInvitation, IDLE);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingLabel="Joining…">
        Accept invitation
      </SubmitButton>
    </form>
  );
}
