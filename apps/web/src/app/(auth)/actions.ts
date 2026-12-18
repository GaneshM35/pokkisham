'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  newPasswordFormSchema,
  passwordResetRequestSchema,
  safeRedirectPath,
  signInSchema,
  signUpSchema,
} from '@pokkisham/validation';
import { fieldErrorState, formValues, type ActionState } from '@/lib/action-state';
import { siteUrl } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { ACTIVE_FAMILY_COOKIE, getCurrentUser } from '@/lib/workspace';

function confirmUrl(next: string) {
  return `${siteUrl()}/auth/confirm?next=${encodeURIComponent(next)}`;
}

export async function signIn(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signInSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Same message for unknown email and wrong password.
    return {
      status: 'error',
      message:
        error.code === 'email_not_confirmed'
          ? 'Confirm your email address first — check your inbox for the link.'
          : 'Email or password is incorrect.',
    };
  }
  redirect(safeRedirectPath(formData.get('next')));
}

export async function signUp(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = signUpSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);
  const next = safeRedirectPath(formData.get('next'), '/onboarding');

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { display_name: parsed.data.displayName },
      emailRedirectTo: confirmUrl(next),
    },
  });
  if (error) {
    return {
      status: 'error',
      message:
        error.code === 'weak_password'
          ? 'Choose a stronger password.'
          : 'We could not create the account. Please try again.',
    };
  }
  // With email confirmation on (recommended) there is no session yet.
  if (!data.session) redirect('/check-email');
  redirect(next);
}

export async function requestPasswordReset(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = passwordResetRequestSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: confirmUrl('/reset-password'),
  });
  // Identical response whether or not the address has an account.
  return {
    status: 'success',
    message: 'If an account exists for that address, a reset link is on its way.',
  };
}

/** Sends a reset link to the signed-in user's own address (used from Settings). */
export async function sendMyPasswordResetLink(): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user?.email) return { status: 'error', message: 'You need to sign in first.' };
  const supabase = await createSupabaseServerClient();
  await supabase.auth.resetPasswordForEmail(user.email, {
    redirectTo: confirmUrl('/reset-password'),
  });
  return { status: 'success', message: `We sent a password reset link to ${user.email}.` };
}

export async function updatePassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = newPasswordFormSchema.safeParse(formValues(formData));
  if (!parsed.success) return fieldErrorState(parsed.error);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    return {
      status: 'error',
      message:
        error.code === 'same_password'
          ? 'Choose a password you have not used for this account.'
          : error.code === 'reauthentication_needed'
            ? 'For security, request a new reset link from Settings and use it to change your password.'
            : 'We could not update your password. Please request a new reset link.',
    };
  }
  redirect('/');
}

export async function signOut(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  (await cookies()).delete(ACTIVE_FAMILY_COOKIE);
  redirect('/login');
}
