'use client';

import { useState } from 'react';
import { removeTotpFactor } from '@/app/(auth)/mfa/actions';
import { TotpEnrollForm } from '@/components/auth/mfa-forms';
import { Button } from '@/components/ui/button';

export function MfaSettings({ factors }: { factors: { id: string; name: string }[] }) {
  const [adding, setAdding] = useState(false);

  return (
    <div className="space-y-4">
      <p className="text-xs text-text-muted">
        An authenticator is required. Add a second one so a lost device does not lock you out.
        Family Admins cannot reset someone else’s authenticator.
      </p>
      <ul className="space-y-2">
        {factors.map((factor) => (
          <li key={factor.id} className="flex items-center justify-between gap-3 text-sm">
            <span>{factor.name}</span>
            <form action={removeTotpFactor}>
              <input type="hidden" name="factorId" value={factor.id} />
              <Button type="submit" variant="danger" size="sm">
                Remove
              </Button>
            </form>
          </li>
        ))}
      </ul>
      {adding ? (
        <TotpEnrollForm next="/settings" />
      ) : (
        <Button type="button" variant="secondary" onClick={() => setAdding(true)}>
          Add another authenticator
        </Button>
      )}
    </div>
  );
}
