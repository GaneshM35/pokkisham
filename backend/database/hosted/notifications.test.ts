/**
 * Hosted in-app notification checks against the development project.
 * Synthetic data only. Reminder and notification rows are kept after the run.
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

type Name = 'owner' | 'admin' | 'outsider';
const NAMES: Name[] = ['owner', 'admin', 'outsider'];
const users = Object.fromEntries(
  NAMES.map((name) => [
    name,
    { id: randomUUID(), email: `e2e-${run}-ntf-${name}@example.com`, name: `E2E ${name}` },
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
delete from auth.users where email like 'e2e-${run}-ntf-%@example.com';
commit;
select count(*)::int as users_left from auth.users where email like 'e2e-${run}-ntf-%@example.com';`;
}

async function rpcOk<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} failed: ${error.code} ${error.message}`);
  return data as T;
}

const state = {
  family: '',
  reminderId: '',
  noticeId: '',
};

describe.skipIf(!enabled)(`hosted notifications (run ${run})`, () => {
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
      p_name: `E2E ${run} Notifications`,
      p_display_name: 'Owner',
    });
    await rpcOk<string>(clients.outsider, 'create_family', {
      p_name: `E2E ${run} Other notifications`,
      p_display_name: 'Outsider',
    });
    const roles = await clients.owner.from('roles').select('id, kind').is('family_id', null);
    const adminRole = roles.data!.find((r) => r.kind === 'admin')!.id as string;
    const [inv] = await rpcOk<{ invite_token: string }[]>(clients.owner, 'create_invitation', {
      p_family_id: state.family,
      p_email: users.admin.email,
      p_role_id: adminRole,
      p_display_name: 'admin',
    });
    await rpcOk(clients.admin, 'accept_invitation', { p_token: inv!.invite_token });
  }, 180_000);

  afterAll(() => {
    if (!enabled || !projectRef) return;
    const [left] = runRemoteSql<{ users_left: number }>(cleanupSql());
    expect(left).toEqual({ users_left: 0 });
  }, 180_000);

  it('runs only against the verified development project', () => {
    expect(verifyDevelopmentTarget()).toBe(projectRef);
  });

  it('materializes a generic notice that Family Admin cannot read', async () => {
    state.reminderId = await rpcOk<string>(clients.owner, 'create_reminder', {
      p_family_id: state.family,
      p_title: `E2E ${run} private tax`,
      p_kind: 'tax_deadline',
      p_due_on: '2027-01-21',
    });
    runRemoteSql(
      `select private.materialize_due_notifications('2026-12-22T03:30:00Z'::timestamptz);`,
    );
    const ownerRows = await clients.owner
      .from('notifications')
      .select('id, reminder_id, offset_days, occurrence_on')
      .eq('reminder_id', state.reminderId);
    expect(ownerRows.data).toEqual([
      {
        id: ownerRows.data?.[0]?.id,
        reminder_id: state.reminderId,
        offset_days: 30,
        occurrence_on: '2027-01-21',
      },
    ]);
    state.noticeId = ownerRows.data![0]!.id;
    expect(
      (await clients.admin.from('notifications').select('id').eq('reminder_id', state.reminderId))
        .data,
    ).toEqual([]);
    expect(
      (
        await clients.outsider
          .from('notifications')
          .select('id')
          .eq('reminder_id', state.reminderId)
      ).data,
    ).toEqual([]);
    const columns = runRemoteSql<{ column_name: string }>(`
      select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'notifications'`);
    expect(columns.map((row) => row.column_name)).not.toContain('title');
    expect(columns.map((row) => row.column_name)).not.toContain('body');
  });

  it('stays idempotent and refuses client writes or materialiser calls', async () => {
    runRemoteSql(
      `select private.materialize_due_notifications('2026-12-22T04:30:00Z'::timestamptz);`,
    );
    const rows = await clients.owner
      .from('notifications')
      .select('id')
      .eq('reminder_id', state.reminderId);
    expect(rows.data).toHaveLength(1);

    const insert = await clients.owner.from('notifications').insert({
      family_id: state.family,
      reminder_id: state.reminderId,
      recipient_user_id: users.owner.id,
      recipient_member_id: users.owner.id,
      offset_days: 7,
      occurrence_on: '2027-01-21',
      deliver_after: '2026-12-22T03:30:00Z',
    });
    expect(insert.error).not.toBeNull();

    const materialize = await clients.owner.rpc('materialize_due_notifications' as never);
    expect(materialize.error).not.toBeNull();
  });

  it('lets the recipient mark a notice read and denies AAL1 access', async () => {
    const marked = await clients.owner.rpc('mark_notification_read', {
      p_notification_id: state.noticeId,
    });
    expect(marked.error).toBeNull();
    const read = await clients.owner
      .from('notifications')
      .select('read_at')
      .eq('id', state.noticeId)
      .single();
    expect(read.data?.read_at).toBeTruthy();

    const passwordOnly = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { error } = await passwordOnly.auth.signInWithPassword({
      email: users.owner.email,
      password,
    });
    expect(error).toBeNull();
    expect(
      (await passwordOnly.from('notifications').select('id').eq('id', state.noticeId)).data ?? [],
    ).toEqual([]);
    const rpc = await passwordOnly.rpc('mark_notification_read', {
      p_notification_id: state.noticeId,
    });
    expect(rpc.error?.message ?? '').toMatch(/authenticator/i);
  });
});
