/**
 * Hosted reminder-foundation checks against the development project.
 * Synthetic data only. Reminders are kept after the run, like documents.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { completeTotp } from './mfa';
import { repoRoot, runRemoteSql, sqlUuid } from './remote-sql';

const enabled = process.env.POKKISHAM_HOSTED_E2E === '1';
const url = process.env.HOSTED_SUPABASE_URL ?? '';
const publishableKey = process.env.HOSTED_SUPABASE_PUBLISHABLE_KEY ?? '';
const projectRef = process.env.HOSTED_PROJECT_REF ?? '';

const run = randomBytes(4).toString('hex');
const password = `E2e-${randomBytes(12).toString('hex')}-9z`;

type Name = 'owner' | 'admin' | 'member' | 'outsider';
const NAMES: Name[] = ['owner', 'admin', 'member', 'outsider'];
const users = Object.fromEntries(
  NAMES.map((name) => [
    name,
    { id: randomUUID(), email: `e2e-${run}-rem-${name}@example.com`, name: `E2E ${name}` },
  ]),
) as Record<Name, { id: string; email: string; name: string }>;
const clients = {} as Record<Name, SupabaseClient>;

function verifyDevelopmentTarget(): string {
  if (!/^[a-z0-9]{20}$/.test(projectRef)) {
    throw new Error('No verified development project ref. Run with npm run test:hosted.');
  }
  const targets = JSON.parse(
    readFileSync(path.join(repoRoot, 'backend/supabase/targets.local.json'), 'utf8'),
  ) as Record<string, { projectRef?: string } | undefined>;
  const developmentRef = targets.development?.projectRef?.trim() ?? '';
  if (developmentRef !== projectRef) {
    throw new Error('The hosted ref is not the configured development project. Refusing to run.');
  }
  if (targets.production?.projectRef && targets.production.projectRef === projectRef) {
    throw new Error('The hosted ref is the production project. Refusing to run.');
  }
  if (new URL(url).host !== `${projectRef}.supabase.co`) {
    throw new Error('The app URL is not the development project. Refusing to run.');
  }
  return developmentRef;
}

if (enabled) verifyDevelopmentTarget();

function createUsersSql(): string {
  const rows = NAMES.map((name) => {
    const u = users[name];
    return `
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
values ('00000000-0000-0000-0000-000000000000', ${sqlUuid(u.id)}, 'authenticated', 'authenticated',
  '${u.email}', extensions.crypt('${password}', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{"display_name":"${u.name}"}', now(), now(),
  '', '', '', '');
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values (gen_random_uuid(), ${sqlUuid(u.id)}, '${u.id}',
  jsonb_build_object('sub', '${u.id}', 'email', '${u.email}', 'email_verified', true),
  'email', now(), now(), now());`;
  });
  return `begin;${rows.join('\n')}\ncommit;`;
}

function cleanupSql(): string {
  return `begin;
delete from auth.users where email like 'e2e-${run}-rem-%@example.com';
commit;
select count(*)::int as users_left from auth.users where email like 'e2e-${run}-rem-%@example.com';`;
}

async function rpcOk<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} failed: ${error.code} ${error.message}`);
  return data as T;
}

const state = {
  family: '',
  otherFamily: '',
  reminderId: '',
  documentId: '',
  members: {} as Record<'owner' | 'admin' | 'member' | 'outsider', string>,
};

describe.skipIf(!enabled)(`hosted reminders (run ${run})`, () => {
  beforeAll(async () => {
    verifyDevelopmentTarget();
    expect(publishableKey, 'publishable key missing in apps/web/.env.local').not.toBe('');
    runRemoteSql(createUsersSql());
    for (const name of NAMES) {
      const client = createClient(url, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { error } = await client.auth.signInWithPassword({
        email: users[name].email,
        password,
      });
      if (error) throw new Error(`Sign-in failed for ${name}: ${error.message}`);
      await completeTotp(client);
      clients[name] = client;
    }
    state.family = await rpcOk<string>(clients.owner, 'create_family', {
      p_name: `E2E ${run} Reminders`,
      p_display_name: 'Owner',
    });
    state.otherFamily = await rpcOk<string>(clients.outsider, 'create_family', {
      p_name: `E2E ${run} Other reminders`,
      p_display_name: 'Outsider',
    });
    const roles = await clients.owner.from('roles').select('id, kind').is('family_id', null);
    const roleId = (kind: string) => roles.data!.find((r) => r.kind === kind)!.id as string;
    for (const [name, kind] of [
      ['admin', 'admin'],
      ['member', 'member'],
    ] as const) {
      const [inv] = await rpcOk<{ invite_token: string }[]>(clients.owner, 'create_invitation', {
        p_family_id: state.family,
        p_email: users[name].email,
        p_role_id: roleId(kind),
        p_display_name: name,
      });
      await rpcOk(clients[name], 'accept_invitation', { p_token: inv!.invite_token });
    }
    const people = await clients.owner
      .from('family_members')
      .select('id, display_name')
      .eq('family_id', state.family);
    const byName = Object.fromEntries((people.data ?? []).map((p) => [p.display_name, p.id]));
    const outsider = await clients.outsider
      .from('family_members')
      .select('id')
      .eq('family_id', state.otherFamily)
      .single();
    state.members = {
      owner: byName.Owner,
      admin: byName.admin,
      member: byName.member,
      outsider: outsider.data!.id as string,
    };
  }, 180_000);

  afterAll(() => {
    if (!enabled || !projectRef) return;
    const [left] = runRemoteSql<{ users_left: number }>(cleanupSql());
    expect(left).toEqual({ users_left: 0 });
  }, 180_000);

  it('runs only against the verified development project', () => {
    expect(verifyDevelopmentTarget()).toBe(projectRef);
  });

  it('creates a private reminder that Family Admin and other families cannot read', async () => {
    state.reminderId = await rpcOk<string>(clients.owner, 'create_reminder', {
      p_family_id: state.family,
      p_title: `E2E ${run} private reminder`,
      p_kind: 'tax_deadline',
      p_due_on: '2026-12-31',
    });
    const ownerRows = await clients.owner
      .from('reminders')
      .select('id, due_on')
      .eq('id', state.reminderId);
    expect(ownerRows.data).toEqual([{ id: state.reminderId, due_on: '2026-12-31' }]);
    expect(
      (await clients.admin.from('reminders').select('id').eq('id', state.reminderId)).data,
    ).toEqual([]);
    expect(
      (await clients.member.from('reminders').select('id').eq('id', state.reminderId)).data,
    ).toEqual([]);
    expect(
      (await clients.outsider.from('reminders').select('id').eq('id', state.reminderId)).data,
    ).toEqual([]);
  });

  it('refuses assignment without existing view access and refuses direct writes', async () => {
    const assigned = await clients.owner.rpc('update_reminder', {
      p_reminder_id: state.reminderId,
      p_title: `E2E ${run} private reminder`,
      p_kind: 'tax_deadline',
      p_assigned_to_member_id: state.members.member,
    });
    expect(assigned.error?.code).toBe('42501');

    const insert = await clients.owner.from('reminders').insert({
      family_id: state.family,
      title: 'Nope',
      kind: 'other',
      due_on: '2026-12-31',
      timezone: 'Asia/Kolkata',
      managed_by_member_id: state.members.owner,
    });
    expect(insert.error).not.toBeNull();
  });

  it('generates independent document expiry and renewal reminders and keeps history on date change', async () => {
    state.documentId = await rpcOk<string>(clients.owner, 'create_document', {
      p_family_id: state.family,
      p_title: `E2E ${run} passport`,
      p_category: 'identity',
      p_privacy: 'private',
    });
    await rpcOk(clients.owner, 'set_document_metadata', {
      p_document_id: state.documentId,
      p_expires_on: '2026-12-31',
      p_renewal_on: '2026-12-01',
    });
    const generated = await clients.owner
      .from('reminders')
      .select('kind, due_on, source_event, lifecycle')
      .eq('source_document_id', state.documentId)
      .order('source_event');
    expect(generated.data).toEqual([
      { kind: 'document_expiry', due_on: '2026-12-31', source_event: 'expiry', lifecycle: 'open' },
      {
        kind: 'document_renewal',
        due_on: '2026-12-01',
        source_event: 'renewal',
        lifecycle: 'open',
      },
    ]);
    expect(
      (
        await clients.admin
          .from('reminders')
          .select('id')
          .eq('source_document_id', state.documentId)
      ).data,
    ).toEqual([]);

    await rpcOk(clients.owner, 'set_document_metadata', {
      p_document_id: state.documentId,
      p_expires_on: '2027-06-30',
      p_renewal_on: '2026-12-01',
    });
    const history = await clients.owner
      .from('reminders')
      .select('source_event, due_on, lifecycle, cancel_reason, replaces_reminder_id')
      .eq('source_document_id', state.documentId)
      .order('created_at');
    const expiry = (history.data ?? []).filter((row) => row.source_event === 'expiry');
    expect(expiry).toHaveLength(2);
    expect(expiry[0]).toMatchObject({
      due_on: '2026-12-31',
      lifecycle: 'cancelled',
      cancel_reason: 'source_date_changed',
    });
    expect(expiry[1]).toMatchObject({ due_on: '2027-06-30', lifecycle: 'open' });
    expect(expiry[1]!.replaces_reminder_id).toBeTruthy();
  });

  it('completes a reminder without changing the source document dates', async () => {
    const open = await clients.owner
      .from('reminders')
      .select('id')
      .eq('source_document_id', state.documentId)
      .eq('source_event', 'renewal')
      .eq('lifecycle', 'open')
      .single();
    await rpcOk(clients.owner, 'complete_reminder', { p_reminder_id: open.data!.id });
    const doc = await clients.owner
      .from('documents')
      .select('expires_on, renewal_on')
      .eq('id', state.documentId)
      .single();
    expect(doc.data).toEqual({ expires_on: '2027-06-30', renewal_on: '2026-12-01' });
  });

  it('does not recreate a completed document reminder when the same dates are saved again', async () => {
    const open = await clients.owner
      .from('reminders')
      .select('id')
      .eq('source_document_id', state.documentId)
      .eq('source_event', 'expiry')
      .eq('lifecycle', 'open')
      .single();
    await rpcOk(clients.owner, 'complete_reminder', { p_reminder_id: open.data!.id });
    await rpcOk(clients.owner, 'set_document_metadata', {
      p_document_id: state.documentId,
      p_expires_on: '2027-06-30',
      p_renewal_on: '2026-12-01',
    });
    const expiry = await clients.owner
      .from('reminders')
      .select('lifecycle, due_on')
      .eq('source_document_id', state.documentId)
      .eq('source_event', 'expiry')
      .order('created_at');
    expect(expiry.data).toEqual([
      { lifecycle: 'cancelled', due_on: '2026-12-31' },
      { lifecycle: 'completed', due_on: '2027-06-30' },
    ]);
  });

  it('requires MFA for reminder reads', async () => {
    const passwordOnly = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { error } = await passwordOnly.auth.signInWithPassword({
      email: users.owner.email,
      password,
    });
    expect(error).toBeNull();
    const rows = await passwordOnly.from('reminders').select('id').eq('id', state.reminderId);
    expect(rows.data ?? []).toEqual([]);
    const rpc = await passwordOnly.rpc('complete_reminder', { p_reminder_id: state.reminderId });
    expect(rpc.error?.message ?? '').toMatch(/authenticator/i);
  });
});
