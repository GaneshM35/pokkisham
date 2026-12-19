'use client';

import { useActionState, useEffect, useState } from 'react';
import {
  confirmTotpEnrollment,
  startTotpEnrollment,
  verifyTotpChallenge,
} from '@/app/(auth)/mfa/actions';
import { FormMessage, SubmitButton, fieldError } from '@/components/forms/form-controls';
import { TextField } from '@/components/ui/field';
import { IDLE } from '@/lib/action-state';

export function TotpChallengeForm({ factorId, next }: { factorId: string; next: string }) {
  const [state, action] = useActionState(verifyTotpChallenge, IDLE);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="factorId" value={factorId} />
      <input type="hidden" name="next" value={next} />
      <TextField
        label="Authenticator code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        error={fieldError(state, 'code')}
      />
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingLabel="Checking…">
        Verify
      </SubmitButton>
    </form>
  );
}

export function TotpEnrollForm({ next }: { next: string }) {
  const [setup, setSetup] = useState<
    | { status: 'loading' }
    | { status: 'error'; message: string }
    | { status: 'ready'; factorId: string; qrCode: string; secret: string }
  >({ status: 'loading' });
  const [state, action] = useActionState(confirmTotpEnrollment, IDLE);

  useEffect(() => {
    let cancelled = false;
    startTotpEnrollment().then((result) => {
      if (cancelled) return;
      if (!result.ok) setSetup({ status: 'error', message: result.message });
      else setSetup({ status: 'ready', ...result });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (setup.status === 'loading') {
    return <p className="text-sm text-text-muted">Preparing authenticator setup…</p>;
  }
  if (setup.status === 'error') {
    return <p className="text-sm text-negative">{setup.message}</p>;
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted">
        Scan this code with an authenticator app, or enter the setup key. The key is shown only now.
      </p>
      {/* The QR is a data URL produced for this enrollment only. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={setup.qrCode} alt="Authenticator QR code" className="mx-auto h-44 w-44" />
      <p className="break-all rounded-md bg-surface-muted px-3 py-2 font-mono text-xs">
        {setup.secret}
      </p>
      <form action={action} className="space-y-4" noValidate>
        <input type="hidden" name="factorId" value={setup.factorId} />
        <input type="hidden" name="next" value={next} />
        <TextField
          label="Authenticator code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          error={fieldError(state, 'code')}
        />
        <FormMessage state={state} />
        <SubmitButton className="w-full" pendingLabel="Verifying…">
          Confirm authenticator
        </SubmitButton>
      </form>
    </div>
  );
}
