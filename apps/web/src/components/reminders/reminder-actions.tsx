'use client';

import { useActionState } from 'react';
import {
  cancelReminder,
  completeReminder,
  dismissReminder,
  reopenReminder,
} from '@/app/(app)/calendar/actions';
import { FormMessage, SubmitButton } from '@/components/forms/form-controls';
import { IDLE, type ActionState } from '@/lib/action-state';

function ActionForm({
  reminderId,
  action,
  label,
  pendingLabel,
  variant,
  confirmMessage,
}: {
  reminderId: string;
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  label: string;
  pendingLabel: string;
  variant?: 'primary' | 'secondary' | 'danger';
  confirmMessage?: string;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (confirmMessage && !window.confirm(confirmMessage)) event.preventDefault();
      }}
    >
      <input type="hidden" name="reminderId" value={reminderId} />
      <FormMessage state={state} />
      <SubmitButton variant={variant} pendingLabel={pendingLabel}>
        {label}
      </SubmitButton>
    </form>
  );
}

export function ReminderLifecycleActions({
  reminderId,
  canComplete,
  canDismiss,
  canReopen,
  canCancel,
}: {
  reminderId: string;
  canComplete: boolean;
  canDismiss: boolean;
  canReopen: boolean;
  canCancel: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {canComplete && (
        <ActionForm
          reminderId={reminderId}
          action={completeReminder}
          label="Mark complete"
          pendingLabel="Saving…"
          confirmMessage="Mark this reminder complete? The source document or record will not be changed."
        />
      )}
      {canDismiss && (
        <ActionForm
          reminderId={reminderId}
          action={dismissReminder}
          label="Dismiss"
          pendingLabel="Saving…"
          variant="secondary"
        />
      )}
      {canReopen && (
        <ActionForm
          reminderId={reminderId}
          action={reopenReminder}
          label="Reopen"
          pendingLabel="Saving…"
          variant="secondary"
        />
      )}
      {canCancel && (
        <ActionForm
          reminderId={reminderId}
          action={cancelReminder}
          label="Cancel reminder"
          pendingLabel="Cancelling…"
          variant="danger"
          confirmMessage="Cancel this reminder? History is kept and the reminder is not deleted."
        />
      )}
    </div>
  );
}
