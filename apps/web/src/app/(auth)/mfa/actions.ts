'use server';

import { redirect } from 'next/navigation';
import { safeRedirectPath } from '@pokkisham/validation';
import type { ActionState } from '@/lib/action-state';
import { readAssurance } from '@/lib/assurance';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const CODE = /^\d{6}$/;

function nextPath(formData: FormData) {
  return safeRedirectPath(formData.get('next'));
}

async function verifyCode(factorId: string, code: string): Promise<ActionState | null> {
  if (!CODE.test(code)) {
    return { status: 'error', message: 'Enter the 6-digit code from your authenticator.' };
  }
  const supabase = await createSupabaseServerClient();
  const challenge = await supabase.auth.mfa.challenge({ factorId });
  if (challenge.error || !challenge.data) {
    return { status: 'error', message: 'Could not start authenticator verification. Try again.' };
  }
  const verified = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.data.id,
    code,
  });
  if (verified.error) {
    return { status: 'error', message: 'That code is not valid. Try the current code.' };
  }
  return null;
}

export async function startTotpEnrollment(): Promise<
  { ok: true; factorId: string; qrCode: string; secret: string } | { ok: false; message: string }
> {
  const supabase = await createSupabaseServerClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return { ok: false, message: 'You need to sign in first.' };

  const listed = await supabase.auth.mfa.listFactors();
  for (const factor of listed.data?.all ?? []) {
    if (factor.factor_type === 'totp' && factor.status === 'unverified') {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }

  const enrolled = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'Authenticator app',
  });
  if (enrolled.error || !enrolled.data || enrolled.data.type !== 'totp') {
    return { ok: false, message: 'Could not start authenticator setup. Try again.' };
  }
  return {
    ok: true,
    factorId: enrolled.data.id,
    qrCode: enrolled.data.totp.qr_code,
    secret: enrolled.data.totp.secret,
  };
}

export async function confirmTotpEnrollment(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const factorId = String(formData.get('factorId') ?? '');
  const code = String(formData.get('code') ?? '').trim();
  if (!factorId) return { status: 'error', message: 'Start authenticator setup again.' };
  const failure = await verifyCode(factorId, code);
  if (failure) return failure;
  redirect(nextPath(formData));
}

export async function verifyTotpChallenge(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const factorId = String(formData.get('factorId') ?? '');
  const code = String(formData.get('code') ?? '').trim();
  if (!factorId) return { status: 'error', message: 'Choose an authenticator and try again.' };
  const failure = await verifyCode(factorId, code);
  if (failure) return failure;

  const supabase = await createSupabaseServerClient();
  const assurance = await readAssurance(supabase);
  if (assurance !== 'protected') {
    return { status: 'error', message: 'Authenticator verification did not finish. Try again.' };
  }
  redirect(nextPath(formData));
}

export async function removeTotpFactor(formData: FormData): Promise<void> {
  const factorId = String(formData.get('factorId') ?? '');
  const supabase = await createSupabaseServerClient();
  const assurance = await readAssurance(supabase);
  if (assurance !== 'protected' || !factorId) redirect('/mfa');

  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) redirect('/settings');
  await supabase.auth.refreshSession();
  const next = await readAssurance(supabase);
  redirect(next === 'protected' ? '/settings' : '/mfa/enroll');
}
