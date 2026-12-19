#!/usr/bin/env node
/**
 * Operator-only lost-device recovery. Deletes one user's MFA factors on the
 * development project, writes an audit row, and leaves family data locked
 * until that user enrolls and verifies a new TOTP factor.
 *
 * Requires identity verification and a second approver. Does not print secrets.
 * Production is refused until production deploys are approved.
 *
 *   SUPABASE_SERVICE_ROLE_KEY=... node scripts/reset-mfa-factors.mjs \
 *     --target development --user-id <uuid> --operator <name> \
 *     --approver <name> --reason lost_device --confirm
 */
import { createClient } from '@supabase/supabase-js';
import { loadTargets, resolveTarget } from './supabase-targets.mjs';

function arg(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? '' : (process.argv[index + 1] ?? '');
}

const target = arg('--target');
const userId = arg('--user-id');
const operator = arg('--operator').trim();
const approver = arg('--approver').trim();
const reason = arg('--reason').trim();
const confirmed = process.argv.includes('--confirm');

if (target !== 'development') {
  console.error('Refusing: MFA recovery is wired only for --target development.');
  process.exit(1);
}
if (!/^[0-9a-f-]{36}$/i.test(userId) || !operator || !approver || !reason || !confirmed) {
  console.error(
    'Usage: --target development --user-id <uuid> --operator <name> --approver <name> --reason <code> --confirm',
  );
  process.exit(1);
}
if (operator === approver) {
  console.error('A second person must approve the reset.');
  process.exit(1);
}

const projectRef = resolveTarget(loadTargets(), 'development');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
if (!serviceKey) {
  console.error('SUPABASE_SERVICE_ROLE_KEY is required in the operator environment.');
  process.exit(1);
}

const admin = createClient(`https://${projectRef}.supabase.co`, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const listed = await admin.auth.admin.mfa.listFactors({ userId });
if (listed.error) {
  console.error('Could not list MFA factors.');
  process.exit(1);
}

for (const factor of listed.data?.factors ?? []) {
  const removed = await admin.auth.admin.mfa.deleteFactor({ userId, id: factor.id });
  if (removed.error) {
    console.error('Could not delete an MFA factor.');
    process.exit(1);
  }
}

const audit = await admin.from('audit_logs').insert({
  family_id: null,
  actor_user_id: null,
  action: 'mfa.factors_reset',
  target_type: 'auth_user',
  target_id: userId,
  metadata: {
    operator,
    approver,
    reason,
    factor_count: listed.data?.factors?.length ?? 0,
  },
});
if (audit.error) {
  console.error('Factors were deleted, but the audit record could not be written.');
  process.exit(1);
}

console.warn('MFA factors removed. The user must enroll and verify a new authenticator.');
