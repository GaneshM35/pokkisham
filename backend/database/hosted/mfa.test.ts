/**
 * Hosted MFA checks. Synthetic users only. Requires TOTP enrollment and
 * verification to be enabled on the development project.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { completeTotp } from './mfa';
import { runRemoteSql, sqlUuid } from './remote-sql';

const enabled = process.env.POKKISHAM_HOSTED_E2E === '1';
const url = process.env.HOSTED_SUPABASE_URL ?? '';
const publishableKey = process.env.HOSTED_SUPABASE_PUBLISHABLE_KEY ?? '';

const run = randomBytes(4).toString('hex');
const password = `E2e-${randomBytes(12).toString('hex')}-9z`;
const user = {
  id: randomUUID(),
  email: `e2e-${run}-mfa@example.com`,
};

function newClient(): SupabaseClient {
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

describe.skipIf(!enabled)(`hosted MFA (run ${run})`, () => {
  beforeAll(() => {
    runRemoteSql(`begin;
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
values ('00000000-0000-0000-0000-000000000000', ${sqlUuid(user.id)}, 'authenticated', 'authenticated',
  '${user.email}', extensions.crypt('${password}', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{"display_name":"E2E mfa"}', now(), now(),
  '', '', '', '');
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values (gen_random_uuid(), ${sqlUuid(user.id)}, '${user.id}',
  jsonb_build_object('sub', '${user.id}', 'email', '${user.email}', 'email_verified', true),
  'email', now(), now(), now());
commit;`);
  }, 120_000);

  afterAll(() => {
    if (!url) return;
    const families = `(select id from public.families where created_by_user_id = ${sqlUuid(user.id)})`;
    runRemoteSql(`begin;
delete from public.record_access_grants where family_id in ${families};
delete from public.notifications where family_id in ${families};
delete from public.family_reminder_notice_offsets where family_id in ${families};
delete from public.family_reminder_settings where family_id in ${families};
delete from public.family_invitations where family_id in ${families};
delete from public.family_memberships where family_id in ${families};
delete from public.family_members where family_id in ${families};
delete from public.roles where family_id in ${families};
delete from public.families where id in ${families};
delete from auth.users where id = ${sqlUuid(user.id)};
commit;`);
  }, 120_000);

  it('keeps family data closed after password sign-in until TOTP is verified', async () => {
    const client = newClient();
    const signedIn = await client.auth.signInWithPassword({ email: user.email, password });
    expect(signedIn.error).toBeNull();

    const before = await client.from('families').select('id');
    expect(before.data ?? []).toEqual([]);
    const created = await client.rpc('create_family', {
      p_name: `E2E ${run} MFA`,
      p_display_name: 'MFA',
    });
    expect(created.error?.code).toBe('42501');

    const profile = await client.from('user_profiles').select('display_name').eq('id', user.id);
    expect(profile.data).toEqual([{ display_name: 'E2E mfa' }]);

    await completeTotp(client);
    const familyId = await client.rpc('create_family', {
      p_name: `E2E ${run} MFA`,
      p_display_name: 'MFA',
    });
    expect(familyId.error).toBeNull();

    const refreshed = await client.auth.refreshSession();
    expect(refreshed.error).toBeNull();
    const visible = await client.from('families').select('id');
    expect((visible.data ?? []).map((row) => row.id)).toContain(familyId.data);

    const factors = await client.auth.mfa.listFactors();
    const factorId = factors.data?.totp?.[0]?.id;
    expect(factorId).toBeTruthy();
    const removed = await client.auth.mfa.unenroll({ factorId: factorId! });
    expect(removed.error).toBeNull();
    await client.auth.refreshSession();
    const after = await client.from('families').select('id');
    expect(after.data ?? []).toEqual([]);
  });
});
