import {
  loadEquity,
  submitEquity,
  type PokkishamClient,
} from '../../../packages/api-client/src/index';
/**
 * Record-authorization checks against the development project.
 *
 * Opt-in only (`npm run test:hosted`), after the Phase 3 migration is pushed.
 * Synthetic data only. The suite verifies the development project ref before
 * creating anything. No secret key is used.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkInvestmentRaces } from './investment-races';
import { completeTotp } from './mfa';
import { repoRoot, runRemoteSql, sqlUuid } from './remote-sql';

const enabled = process.env.POKKISHAM_HOSTED_E2E === '1';
const url = process.env.HOSTED_SUPABASE_URL ?? '';
const publishableKey = process.env.HOSTED_SUPABASE_PUBLISHABLE_KEY ?? '';
const projectRef = process.env.HOSTED_PROJECT_REF ?? '';

const run = randomBytes(4).toString('hex');
const password = `E2e-${randomBytes(12).toString('hex')}-9z`;

type Name = 'owner' | 'admin' | 'editor' | 'viewer' | 'outsider';
const NAMES: Name[] = ['owner', 'admin', 'editor', 'viewer', 'outsider'];
const users = Object.fromEntries(
  NAMES.map((name) => [
    name,
    { id: randomUUID(), email: `e2e-${run}-authz-${name}@example.com`, name: `E2E ${name}` },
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
delete from auth.users where email like 'e2e-${run}-authz-%@example.com';
commit;
select count(*)::int as users_left from auth.users where email like 'e2e-${run}-authz-%@example.com';`;
}

async function rpcOk<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} failed: ${error.code} ${error.message}`);
  return data as T;
}

const state = {
  family: '',
  otherFamily: '',
  documentId: '',
  grantId: '',
  members: {} as Record<'owner' | 'admin' | 'editor' | 'viewer' | 'outsider', string>,
};

describe.skipIf(!enabled)(`hosted record authorization (run ${run})`, () => {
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
      p_name: `E2E ${run} Authorization`,
      p_display_name: 'Owner',
    });
    state.otherFamily = await rpcOk<string>(clients.outsider, 'create_family', {
      p_name: `E2E ${run} Other authz`,
      p_display_name: 'Outsider',
    });
    const roles = await clients.owner.from('roles').select('id, kind').is('family_id', null);
    const roleId = (kind: string) => roles.data!.find((r) => r.kind === kind)!.id as string;
    for (const [name, kind] of [
      ['admin', 'admin'],
      ['editor', 'member'],
      ['viewer', 'viewer'],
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
      editor: byName.editor,
      viewer: byName.viewer,
      outsider: outsider.data!.id as string,
    };
    state.documentId = await rpcOk<string>(clients.owner, 'create_document', {
      p_family_id: state.family,
      p_title: `E2E ${run} shared policy`,
      p_category: 'insurance',
      p_privacy: 'shared',
    });
  }, 180_000);

  afterAll(() => {
    if (!enabled || !projectRef) return;
    const [left] = runRemoteSql<{ users_left: number }>(cleanupSql());
    expect(left).toEqual({ users_left: 0 });
  }, 180_000);

  it('runs only against the verified development project', () => {
    expect(verifyDevelopmentTarget()).toBe(projectRef);
    expect(new URL(url).host).toBe(`${projectRef}.supabase.co`);
  });

  it('keeps a private-style shared document hidden until a steward grants access', async () => {
    const adminView = await clients.admin.from('documents').select('id').eq('id', state.documentId);
    expect(adminView.data).toEqual([]);
    const viewerView = await clients.viewer
      .from('documents')
      .select('id')
      .eq('id', state.documentId);
    expect(viewerView.data).toEqual([]);

    state.grantId = await rpcOk<string>(clients.owner, 'grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.viewer,
      p_access_level: 'view',
    });
    const granted = await clients.viewer.from('documents').select('id').eq('id', state.documentId);
    expect(granted.data).toEqual([{ id: state.documentId }]);
  });

  it('refuses grants from an editor, a Family Admin, and another family', async () => {
    for (const who of ['editor', 'admin', 'viewer', 'outsider'] as const) {
      const denied = await clients[who].rpc('grant_record_access', {
        p_record_type: 'document',
        p_record_id: state.documentId,
        p_grantee_member_id: state.members.editor,
        p_access_level: 'view',
      });
      expect(denied.error?.code, who).toBe('42501');
    }
    const selfGrant = await clients.owner.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.owner,
      p_access_level: 'edit',
    });
    expect(selfGrant.error?.code).toBe('42501');
    const cross = await clients.owner.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.outsider,
      p_access_level: 'view',
    });
    expect(cross.error?.code).toBe('42501');
    const direct = await clients.owner.from('record_access_grants').insert({
      family_id: state.family,
      record_type: 'document',
      record_id: state.documentId,
      grantee_member_id: state.members.editor,
    });
    expect(direct.error?.code).toBe('42501');

    await rpcOk(clients.owner, 'grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.editor,
      p_access_level: 'edit',
    });
    const editorSelf = await clients.editor.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.editor,
      p_access_level: 'edit',
    });
    expect(editorSelf.error?.code).toBe('42501');
    const editorWidens = await clients.editor.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.admin,
      p_access_level: 'view',
    });
    expect(editorWidens.error?.code).toBe('42501');
  });

  it('revokes access immediately and audits identifiers only', async () => {
    await rpcOk(clients.owner, 'revoke_record_access', { p_grant_id: state.grantId });
    const viewerView = await clients.viewer
      .from('documents')
      .select('id')
      .eq('id', state.documentId);
    expect(viewerView.data).toEqual([]);

    const log = await clients.owner
      .from('audit_logs')
      .select('action, metadata')
      .eq('target_id', state.documentId)
      .like('action', 'record_access.%')
      .order('id');
    expect(log.data?.map((e) => e.action)).toEqual([
      'record_access.granted',
      'record_access.granted',
      'record_access.revoked',
    ]);
    expect(JSON.stringify(log.data)).not.toContain('shared policy');
  });

  it('lets only the steward change owners and keeps the previous owner row', async () => {
    const denied = await clients.admin.rpc('set_document_owners', {
      p_document_id: state.documentId,
      p_owner_member_ids: [state.members.admin],
    });
    expect(denied.error?.code).toBe('42501');
    await rpcOk(clients.owner, 'set_document_owners', {
      p_document_id: state.documentId,
      p_owner_member_ids: [state.members.editor],
    });
    const [history] = runRemoteSql<{ ended: number; active: number }>(
      `select
         count(*) filter (where ended_at is not null)::int as ended,
         count(*) filter (where ended_at is null)::int as active
       from public.document_owners where document_id = ${sqlUuid(state.documentId)};`,
    );
    expect(history).toEqual({ ended: 1, active: 1 });

    const privateId = await rpcOk<string>(clients.owner, 'create_document', {
      p_family_id: state.family,
      p_title: `E2E ${run} private note`,
      p_category: 'other',
      p_privacy: 'private',
    });
    const adminPrivate = await clients.admin.from('documents').select('id').eq('id', privateId);
    expect(adminPrivate.data).toEqual([]);
    const adminGrant = await clients.admin.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: privateId,
      p_grantee_member_id: state.members.viewer,
    });
    expect(adminGrant.error?.code).toBe('42501');
  });

  it('grants to an active same-family member and refuses inactive or removed members', async () => {
    const active = await clients.owner.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.viewer,
      p_access_level: 'view',
    });
    expect(active.error).toBeNull();
    expect(active.data).toBeTruthy();

    const loginless = await rpcOk<string>(clients.admin, 'add_family_member', {
      p_family_id: state.family,
      p_display_name: `E2E ${run} child`,
    });
    const inactive = await clients.owner.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: loginless,
      p_access_level: 'view',
    });
    expect(inactive.error?.code).toBe('42501');

    const membership = await clients.owner
      .from('family_memberships')
      .select('id')
      .eq('family_id', state.family)
      .eq('user_id', users.viewer.id)
      .eq('status', 'active')
      .single();
    await rpcOk(clients.owner, 'revoke_membership', { p_membership_id: membership.data!.id });
    const removedView = await clients.viewer
      .from('documents')
      .select('id')
      .eq('id', state.documentId);
    expect(removedView.data).toEqual([]);

    const removedGrant = await clients.owner.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.viewer,
      p_access_level: 'view',
    });
    expect(removedGrant.error?.code).toBe('42501');

    const cross = await clients.owner.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.outsider,
      p_access_level: 'view',
    });
    expect(cross.error?.code).toBe('42501');
  });

  it('enforces MFA on grant and revoke, and still lets a steward revoke', async () => {
    const passwordOnly = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const signedIn = await passwordOnly.auth.signInWithPassword({
      email: users.owner.email,
      password,
    });
    expect(signedIn.error).toBeNull();
    const aal1Grant = await passwordOnly.rpc('grant_record_access', {
      p_record_type: 'document',
      p_record_id: state.documentId,
      p_grantee_member_id: state.members.editor,
      p_access_level: 'view',
    });
    expect(aal1Grant.error?.message ?? '').toMatch(/authenticator/i);

    const editorGrant = await clients.owner
      .from('record_access_grants')
      .select('id')
      .eq('record_id', state.documentId)
      .eq('grantee_member_id', state.members.editor)
      .is('revoked_at', null)
      .maybeSingle();
    expect(editorGrant.data?.id).toBeTruthy();
    const aal1Revoke = await passwordOnly.rpc('revoke_record_access', {
      p_grant_id: editorGrant.data!.id,
    });
    expect(aal1Revoke.error?.message ?? '').toMatch(/authenticator/i);

    await rpcOk(clients.owner, 'revoke_record_access', { p_grant_id: editorGrant.data!.id });
    const remaining = await clients.owner
      .from('record_access_grants')
      .select('id')
      .eq('id', editorGrant.data!.id)
      .is('revoked_at', null);
    expect(remaining.data).toEqual([]);
  });

  it('isolates a private ledger, rejects direct writes and serializes concurrent retries', async () => {
    const id = await rpcOk<string>(clients.owner, 'create_investment_account', {
      p_family_id: state.family,
      p_name: 'E2E ' + run,
      p_kind: 'demat',
      p_currency: 'INR',
      p_opened_on: '2020-01-01',
      p_owner: state.members.owner,
    });
    const args = {
      p_account: id,
      p_key: 'deposit',
      p_event: { type: 'deposit', date: '2021-01-01', amount: '9876543210987654.3210' },
    };
    const [one, two] = await Promise.all([
      rpcOk(clients.owner, 'post_investment_event', args),
      rpcOk(clients.owner, 'post_investment_event', args),
    ]);
    expect(one).toEqual(two);
    expect(await rpcOk(clients.owner, 'investment_ledger', { p_account: id })).toMatchObject([
      { lines: [{ amount: args.p_event.amount }] },
    ]);
    for (const client of [clients.admin, clients.outsider]) {
      expect(await rpcOk(client, 'investment_ledger', { p_account: id })).toEqual([]);
      expect((await client.rpc('post_investment_event', args)).error?.code).toBe('42501');
      expect((await client.from('investment_accounts').select('id').eq('id', id)).data).toEqual([]);
    }
    expect(
      (await clients.owner.from('investment_accounts').update({ privacy: 'family' }).eq('id', id))
        .error?.code,
    ).toBe('42501');
  });
  it('serializes competing execution identities and correction chains', async () => {
    await checkInvestmentRaces(clients.owner, state.family, state.members.owner, run);
  });

  it('uses the application commands for a private Indian ETF, dividend and split', async () => {
    const c = clients.owner as PokkishamClient;
    const f = state.family;
    const name = 'ETF account ' + run;
    const initial = await loadEquity(c, f);
    await submitEquity(c, initial, 'account', {
      date: '2020-01-01',
      name,
      ['share_' + state.members.owner]: '100',
    });
    await submitEquity(c, initial, 'listing', {
      name: 'Synthetic ETF',
      kind: 'etf',
      date: '2020-01-01',
      isin: 'INF000000001',
      nse: 'FUND',
      bse: '123456',
    });
    const list = await loadEquity(c, f);
    const id = list.accounts.find((a) => a.name === name)!.id;
    const view = await loadEquity(c, f, id);
    const instrument = view.instruments[0]!.id;
    const date = '2021-01-01';
    await submitEquity(c, view, 'deposit', { amount: '5000', date, reference: 'FUND' });
    const buy = {
      instrument,
      date,
      quantity: '10',
      price: '100',
      amount: '1000',
      reference: 'BUY',
      brokerage: '10',
    };
    await Promise.all([submitEquity(c, view, 'buy', buy), submitEquity(c, view, 'buy', buy)]);
    await submitEquity(c, view, 'split', {
      date: '2021-02-01',
      instrument,
      reference: 'S',
      numerator: '2',
      denominator: '1',
    });
    await submitEquity(c, view, 'dividend', {
      date: '2021-03-01',
      instrument,
      amount: '50',
      withholding: '5',
      deductions: '0',
      reference: 'D',
    });
    await submitEquity(c, view, 'quote', { date: '2021-03-01', instrument, price: '60' });
    const after = (await loadEquity(c, f, id)).detail!;
    expect(after.holdings[0]).toMatchObject({
      quantity: '20',
      quote: expect.stringContaining('Stale'),
    });
    expect(after.transactions).toHaveLength(4);
    expect(after.metrics['Net income']).toContain('45');
    await submitEquity(c, view, 'dividend', {
      date: '2021-04-01',
      instrument,
      reference: 'REINV',
      amount: '60',
      withholding: '5',
      deductions: '0',
      reinvestedUnits: '1',
    });
    const currentView = await loadEquity(c, f, id);
    const reinvested = currentView.detail!;
    expect(reinvested.holdings[0]?.quantity).toBe('21');
    expect(reinvested.metrics.Cash).toBe(after.metrics.Cash);
    expect(reinvested.metrics['Net income']).toContain('100');
    await submitEquity(c, currentView, 'valuation', {
      holding: reinvested.holdings[0]!.id,
      date: '2021-05-01',
      price: '62',
      total: '1302',
      source: 'manual_override',
    });
    for (const privacy of ['shared', 'private']) {
      await submitEquity(c, view, 'manage', { name, privacy });
      const fresh = (await loadEquity(c, f, id)).detail!;
      expect(fresh.account.privacy).toBe(privacy);
      expect(fresh.holdings[0]?.quote).toContain('manual_override');
      expect(fresh.transactions).toHaveLength(reinvested.transactions.length);
    }
    expect((await loadEquity(clients.admin as PokkishamClient, f, id)).detail).toBeNull();
    expect((await loadEquity(clients.outsider as PokkishamClient, f, id)).instruments).toEqual([]);
  });
});
