#!/usr/bin/env node
/**
 * Local Auth, MFA and authorization checks after a rehearsal restore.
 * Prints pass/fail only. Does not print emails, passwords, or MFA secrets.
 */
import { spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { BackupError } from './backup/errors.mjs';
import { info } from './backup/log.mjs';
import { localCredentials } from './restore-local.mjs';

function dbContainer() {
  return 'supabase_db_backend';
}

function query(sql) {
  const result = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      dbContainer(),
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-t',
      '-A',
      '-c',
      sql,
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) throw new BackupError('Local Auth query failed.');
  return (result.stdout ?? '').trim();
}

function base32Decode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const char of clean) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function totpCode(secret, now = Date.now()) {
  const counter = Math.floor(now / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x1_0000_0000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export async function verifyLocalAuth() {
  const { createClient } = await import('@supabase/supabase-js');
  const local = localCredentials();
  const admin = createClient(local.url, local.serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const factor = JSON.parse(
    query(`
      select json_build_object(
        'userId', f.user_id,
        'factorId', f.id,
        'status', f.status,
        'secret', f.secret,
        'email', u.email
      )
      from auth.mfa_factors f
      join auth.users u on u.id = f.user_id
      where f.factor_type = 'totp' and f.status = 'verified'
      limit 1;
    `),
  );
  if (!factor?.userId || !factor.secret) {
    throw new BackupError('No restored verified TOTP factor was found.');
  }

  const wrong = createClient(local.url, local.anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const wrongLogin = await wrong.auth.signInWithPassword({
    email: factor.email,
    password: `wrong-${randomBytes(8).toString('hex')}`,
  });
  if (!wrongLogin.error) throw new BackupError('Wrong password was accepted.');

  const tempPassword = `Reh-${randomBytes(12).toString('hex')}-9z`;
  const updated = await admin.auth.admin.updateUserById(factor.userId, { password: tempPassword });
  if (updated.error) throw new BackupError('Could not set a local rehearsal password.');

  const user = createClient(local.url, local.anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signedIn = await user.auth.signInWithPassword({
    email: factor.email,
    password: tempPassword,
  });
  if (signedIn.error || !signedIn.data.session) {
    throw new BackupError('Restored user could not sign in after a local password reset.');
  }

  const aal1 = await user.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal1.data?.currentLevel !== 'aal1') {
    throw new BackupError('Password sign-in did not produce an AAL1 session.');
  }

  const challenge = await user.auth.mfa.challenge({ factorId: factor.factorId });
  if (challenge.error || !challenge.data) {
    throw new BackupError('Restored TOTP factor could not be challenged.');
  }
  let verified = await user.auth.mfa.verify({
    factorId: factor.factorId,
    challengeId: challenge.data.id,
    code: totpCode(factor.secret),
  });
  if (verified.error) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const retry = await user.auth.mfa.challenge({ factorId: factor.factorId });
    verified = await user.auth.mfa.verify({
      factorId: factor.factorId,
      challengeId: retry.data.id,
      code: totpCode(factor.secret),
    });
  }
  if (verified.error) throw new BackupError('Restored TOTP secret did not verify.');

  const aal2 = await user.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal2.data?.currentLevel !== 'aal2') {
    throw new BackupError('Restored TOTP verification did not produce AAL2.');
  }

  const version = JSON.parse(
    query(`
      select json_build_object(
        'versionId', v.id,
        'familyId', v.family_id,
        'userId', m.user_id,
        'email', u.email
      )
      from public.document_versions v
      join public.family_memberships m
        on m.family_id = v.family_id
       and m.status = 'active'
      join auth.users u on u.id = m.user_id
      where v.status = 'available'
      limit 1;
    `),
  );
  if (!version?.versionId) {
    throw new BackupError('No available document version has an active family member.');
  }

  const viewer = createClient(local.url, local.anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await admin.auth.admin.updateUserById(version.userId, { password: tempPassword });
  const viewerLogin = await viewer.auth.signInWithPassword({
    email: version.email,
    password: tempPassword,
  });
  if (viewerLogin.error) throw new BackupError('Document member could not sign in locally.');

  const aal1Download = await fetch(`${local.url}/functions/v1/document-url`, {
    method: 'POST',
    headers: {
      apikey: local.anon,
      authorization: `Bearer ${viewerLogin.data.session.access_token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ versionId: version.versionId }),
  });
  if (aal1Download.status === 200) {
    throw new BackupError('AAL1 download was allowed.');
  }

  const enrolled = await viewer.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'Rehearsal authenticator',
  });
  if (enrolled.error || !enrolled.data?.totp?.secret) {
    throw new BackupError('Local TOTP enrollment failed for the document member.');
  }
  const enrolledChallenge = await viewer.auth.mfa.challenge({ factorId: enrolled.data.id });
  const enrolledVerify = await viewer.auth.mfa.verify({
    factorId: enrolled.data.id,
    challengeId: enrolledChallenge.data.id,
    code: totpCode(enrolled.data.totp.secret),
  });
  if (enrolledVerify.error) throw new BackupError('Local TOTP enrollment could not be verified.');

  const token = (await viewer.auth.getSession()).data.session?.access_token;
  const authorized = await fetch(`${local.url}/functions/v1/document-url`, {
    method: 'POST',
    headers: {
      apikey: local.anon,
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ versionId: version.versionId }),
  });

  const outsiderClient = createClient(local.url, local.anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const outsiderUser = JSON.parse(
    query(`
      select json_build_object('userId', u.id, 'email', u.email)
      from auth.users u
      where u.email_confirmed_at is not null
        and not exists (
          select 1 from public.family_memberships m
          where m.user_id = u.id and m.family_id = '${version.familyId}' and m.status = 'active'
        )
      limit 1;
    `),
  );
  await admin.auth.admin.updateUserById(outsiderUser.userId, { password: tempPassword });
  const outsiderLogin = await outsiderClient.auth.signInWithPassword({
    email: outsiderUser.email,
    password: tempPassword,
  });
  const outsiderToken = outsiderLogin.data.session?.access_token;
  const outsiderDownload = await fetch(`${local.url}/functions/v1/document-url`, {
    method: 'POST',
    headers: {
      apikey: local.anon,
      authorization: `Bearer ${outsiderToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ versionId: version.versionId }),
  });

  const anonDownload = await fetch(`${local.url}/functions/v1/document-url`, {
    method: 'POST',
    headers: {
      apikey: local.anon,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ versionId: version.versionId }),
  });

  const visibleFamilies = await viewer.from('families').select('id');
  const familyCount = visibleFamilies.data?.length ?? 0;
  const outsiderFamilies = await outsiderClient.from('families').select('id');
  const outsiderSeesTarget = (outsiderFamilies.data ?? []).some(
    (row) => row.id === version.familyId,
  );

  const result = {
    wrongPasswordRejected: Boolean(wrongLogin.error),
    restoredUserSignedInAfterLocalReset: true,
    originalPasswordDemonstrated: false,
    totpVerified: true,
    aal2: true,
    authorizedDownloadStatus: authorized.status,
    aal1DownloadStatus: aal1Download.status,
    outsiderDownloadStatus: outsiderDownload.status,
    anonDownloadStatus: anonDownload.status,
    visibleFamilies: familyCount,
    outsiderSeesTargetFamily: outsiderSeesTarget,
    restoredMfaUserHadViewableDocument: false,
  };

  if (authorized.status !== 200) {
    throw new BackupError('Authorized document download failed after MFA.');
  }
  if (outsiderDownload.status === 200) {
    throw new BackupError('Outsider download was allowed.');
  }
  if (anonDownload.status === 200) {
    throw new BackupError('Anonymous download was allowed.');
  }
  if (familyCount < 1) {
    throw new BackupError('Restored member could not read any family.');
  }
  if (outsiderSeesTarget) {
    throw new BackupError('Family isolation failed.');
  }

  info(
    `Auth verify: wrong-password rejected, TOTP AAL2 ok, authorized download ${authorized.status}, outsider ${outsiderDownload.status}, anon ${anonDownload.status}, visible families ${familyCount}.`,
  );
  return result;
}

async function main() {
  await verifyLocalAuth();
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`\n  ${error instanceof BackupError ? error.message : error.message}\n`);
    process.exit(1);
  });
}
