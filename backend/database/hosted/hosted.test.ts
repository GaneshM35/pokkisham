/**
 * End-to-end checks against the linked hosted Supabase project.
 *
 * Opt-in only (`npm run test:hosted`). Everything after user setup goes through
 * the real Auth API and PostgREST with the publishable key, exactly like the
 * apps. Test users and families are synthetic, tagged with a run id, and
 * deleted afterwards. Record-isolation checks run inside a transaction that is
 * always rolled back, because record tables do not exist until Milestone 3.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../tests/support/harness';
import { completeTotp } from './mfa';
import { repoRoot, runRemoteSql, sqlUuid } from './remote-sql';

const enabled = process.env.POKKISHAM_HOSTED_E2E === '1';
const url = process.env.HOSTED_SUPABASE_URL ?? '';
const publishableKey = process.env.HOSTED_SUPABASE_PUBLISHABLE_KEY ?? '';

const run = randomBytes(4).toString('hex');
const password = `E2e-${randomBytes(12).toString('hex')}-9z`;
const emailFor = (name: string) => `e2e-${run}-${name}@example.com`;
const familyName = (name: string) => `E2E ${run} ${name}`;

type Name = 'arjun' | 'priya' | 'kavin' | 'ravi' | 'outsider' | 'lakshmi' | 'unconfirmed';
const NAMES: Name[] = ['arjun', 'priya', 'kavin', 'ravi', 'outsider', 'lakshmi', 'unconfirmed'];
const users = Object.fromEntries(
  NAMES.map((name) => [name, { id: randomUUID(), email: emailFor(name), name: `E2E ${name}` }]),
) as Record<Name, { id: string; email: string; name: string }>;

type Client = SupabaseClient;
const clients = {} as Record<Exclude<Name, 'unconfirmed'>, Client>;

function newClient(): Client {
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function signIn(name: Exclude<Name, 'unconfirmed'>): Promise<Client> {
  const client = newClient();
  const { error } = await client.auth.signInWithPassword({ email: users[name].email, password });
  if (error) throw new Error(`Sign-in failed for ${name}: ${error.message}`);
  await completeTotp(client);
  return client;
}

function createUsersSql(): string {
  const rows = NAMES.map((name) => {
    const u = users[name];
    const confirmed = name === 'unconfirmed' ? 'null' : 'now()';
    return `
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change)
values ('00000000-0000-0000-0000-000000000000', ${sqlUuid(u.id)}, 'authenticated', 'authenticated',
  '${u.email}', extensions.crypt('${password}', extensions.gen_salt('bf')), ${confirmed},
  '{"provider":"email","providers":["email"]}', '{"display_name":"${u.name}"}', now(), now(),
  '', '', '', '');
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values (gen_random_uuid(), ${sqlUuid(u.id)}, '${u.id}',
  jsonb_build_object('sub', '${u.id}', 'email', '${u.email}', 'email_verified', ${confirmed !== 'null'}),
  'email', now(), now(), now());`;
  });
  return `begin;${rows.join('\n')}\ncommit;`;
}

function cleanupSql(): string {
  const families = `(select id from public.families where name like 'E2E ${run} %')`;
  return `begin;
delete from public.record_access_grants where family_id in ${families};
delete from public.notifications where family_id in ${families};
delete from public.family_reminder_notice_offsets where family_id in ${families};
delete from public.family_reminder_settings where family_id in ${families};
delete from public.family_invitations where family_id in ${families};
delete from public.family_memberships where family_id in ${families};
delete from public.family_members where family_id in ${families};
delete from public.roles where family_id in ${families};
delete from public.families where id in ${families};
delete from auth.users where email like 'e2e-${run}-%@example.com';
commit;
select (select count(*) from auth.users where email like 'e2e-${run}-%@example.com')::int as users_left,
       (select count(*) from public.families where name like 'E2E ${run} %')::int as families_left;`;
}

/** Asserts a PostgREST/RPC call was refused by the database. */
function expectDenied(
  result: { error: { code?: string; message: string } | null },
  code = '42501',
) {
  expect(result.error, 'expected the database to refuse this call').not.toBeNull();
  expect(result.error!.code).toBe(code);
}

async function rpcOk<T>(client: Client, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} failed: ${error.code} ${error.message}`);
  return data as T;
}

const state = {
  familyA: '',
  familyB: '',
  roles: {} as Record<'admin' | 'member' | 'viewer', string>,
  managerRole: '',
  members: {} as Record<'arjun' | 'priya' | 'kavin' | 'ravi' | 'lakshmi', string>,
  priyaMembership: '',
  outsiderMember: '',
};

async function inviteAndAccept(
  inviter: Client,
  familyId: string,
  invitee: Exclude<Name, 'unconfirmed'>,
  roleId: string,
  options: { displayName?: string; memberId?: string } = {},
): Promise<string> {
  const [inv] = await rpcOk<{ invite_token: string }[]>(inviter, 'create_invitation', {
    p_family_id: familyId,
    p_email: users[invitee].email,
    p_role_id: roleId,
    p_member_id: options.memberId ?? null,
    p_display_name: options.memberId ? null : (options.displayName ?? invitee),
  });
  const joinedFamily = await rpcOk<string>(clients[invitee], 'accept_invitation', {
    p_token: inv!.invite_token,
  });
  expect(joinedFamily).toBe(familyId);
  const { data } = await clients[invitee]
    .from('family_memberships')
    .select('member_id')
    .eq('family_id', familyId)
    .eq('user_id', users[invitee].id)
    .eq('status', 'active')
    .single();
  return data!.member_id as string;
}

describe.skipIf(!enabled)(`hosted Supabase end-to-end (run ${run})`, () => {
  beforeAll(async () => {
    expect(url, 'NEXT_PUBLIC_SUPABASE_URL missing in apps/web/.env.local').toMatch(/^https:\/\//);
    expect(publishableKey, 'publishable key missing in apps/web/.env.local').not.toBe('');
    runRemoteSql(createUsersSql());
    for (const name of NAMES) {
      if (name !== 'unconfirmed') clients[name] = await signIn(name);
    }
  }, 180_000);

  afterAll(() => {
    if (!url) return;
    const [left] = runRemoteSql<{ users_left: number; families_left: number }>(cleanupSql());
    expect(left).toEqual({ users_left: 0, families_left: 0 });
  }, 180_000);

  describe('schema', () => {
    it('matches the repository migrations exactly', async () => {
      const fingerprintSql = readFileSync(
        path.join(repoRoot, 'backend/database/hosted/schema-fingerprint.sql'),
        'utf8',
      );
      const migrationsDir = path.join(repoRoot, 'backend/supabase/migrations');
      const versions = readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .map((f) => f.split('_')[0]!);
      const local = await createTestDatabase([
        `create schema supabase_migrations;
         create table supabase_migrations.schema_migrations (version text primary key);
         insert into supabase_migrations.schema_migrations
           values ${versions.map((v) => `('${v}')`).join(', ')};`,
      ]);
      try {
        const [expected] = await local.root.query<{ fingerprint: string }>(fingerprintSql);
        const [actual] = runRemoteSql<{ fingerprint: string }>(fingerprintSql);
        const want = JSON.parse(expected!.fingerprint) as Record<string, unknown>;
        const got = JSON.parse(actual!.fingerprint) as Record<string, unknown>;
        for (const section of Object.keys(want)) {
          expect(got[section], `hosted ${section} differ from the migrations`).toEqual(
            want[section],
          );
        }
        expect(Object.keys(got).sort()).toEqual(Object.keys(want).sort());
      } finally {
        await local.close();
      }
    });
  });

  describe('authentication', () => {
    it('requires email confirmation and enforces the password policy', async () => {
      const settings = (await (
        await fetch(`${url}/auth/v1/settings`, { headers: { apikey: publishableKey } })
      ).json()) as { mailer_autoconfirm: boolean; external: { email: boolean } };
      expect(settings.external.email).toBe(true);
      expect(settings.mailer_autoconfirm).toBe(false);

      // Checked through a password change: a sign-up would need a deliverable address.
      for (const weak of ['abc12', 'abcdefg12', 'abcdefghijkl']) {
        const { error } = await clients.ravi.auth.updateUser({ password: weak });
        expect(error?.code, `password "${weak}" was accepted`).toBe('weak_password');
      }
    });

    it('rejects wrong passwords and unconfirmed accounts', async () => {
      const wrong = await newClient().auth.signInWithPassword({
        email: users.arjun.email,
        password: `${password}x`,
      });
      expect(wrong.error?.code).toBe('invalid_credentials');

      const unconfirmed = await newClient().auth.signInWithPassword({
        email: users.unconfirmed.email,
        password,
      });
      expect(unconfirmed.error?.code).toBe('email_not_confirmed');
    });

    it('verifies the session server-side and creates a private profile', async () => {
      const { data } = await clients.arjun.auth.getUser();
      expect(data.user?.id).toBe(users.arjun.id);

      const profiles = await clients.arjun.from('user_profiles').select('id, display_name');
      expect(profiles.error).toBeNull();
      expect(profiles.data).toEqual([{ id: users.arjun.id, display_name: users.arjun.name }]);
    });

    it('limits profile changes to your own display name', async () => {
      const own = await clients.arjun
        .from('user_profiles')
        .update({ display_name: 'E2E Arjun Iyer' })
        .eq('id', users.arjun.id)
        .select('display_name');
      expect(own.data).toEqual([{ display_name: 'E2E Arjun Iyer' }]);

      const other = await clients.arjun
        .from('user_profiles')
        .update({ display_name: 'Hijacked' })
        .eq('id', users.priya.id)
        .select('id');
      expect(other.data).toEqual([]);

      expectDenied(
        await clients.arjun
          .from('user_profiles')
          .update({ id: users.priya.id })
          .eq('id', users.arjun.id),
      );
    });

    it('gives anonymous requests no data and no workspace functions', async () => {
      const anon = newClient();
      for (const table of ['families', 'family_members', 'user_profiles', 'audit_logs']) {
        expectDenied(await anon.from(table).select('id'));
      }
      expectDenied(await anon.rpc('create_family', { p_name: 'x', p_display_name: 'x' }));
    });
  });

  describe('family workspaces, invitations and roles', () => {
    it('creates a workspace whose creator holds every permission', async () => {
      state.familyA = await rpcOk<string>(clients.arjun, 'create_family', {
        p_name: familyName('Iyer'),
        p_display_name: 'Arjun',
        p_relationship: 'Self',
      });
      state.familyB = await rpcOk<string>(clients.outsider, 'create_family', {
        p_name: familyName('Other'),
        p_display_name: 'Outsider',
      });

      const roles = await clients.arjun.from('roles').select('id, kind').is('family_id', null);
      for (const r of roles.data ?? []) state.roles[r.kind as 'admin'] = r.id as string;
      expect(Object.keys(state.roles).sort()).toEqual(['admin', 'member', 'viewer']);

      const perms = await rpcOk<string[]>(clients.arjun, 'get_my_permissions', {
        p_family_id: state.familyA,
      });
      expect(perms).toHaveLength(9);
    });

    it('binds invitations to the invited email, once', async () => {
      const [inv] = await rpcOk<{ invite_token: string }[]>(clients.arjun, 'create_invitation', {
        p_family_id: state.familyA,
        p_email: users.priya.email,
        p_role_id: state.roles.member,
        p_display_name: 'Priya',
      });
      const token = inv!.invite_token;
      expect(token).toMatch(/^[0-9a-f]{64}$/);

      expectDenied(await clients.arjun.from('family_invitations').select('token_hash'));
      const pending = await clients.arjun
        .from('family_invitations')
        .select('id, accepted_at, revoked_at')
        .eq('family_id', state.familyA);
      expect(pending.error).toBeNull();
      expect(pending.data).toEqual([
        { id: expect.any(String), accepted_at: null, revoked_at: null },
      ]);

      const outsiderView = await rpcOk<{ email_matches: boolean }[]>(
        clients.outsider,
        'get_invitation',
        { p_token: token },
      );
      expect(outsiderView[0]!.email_matches).toBe(false);
      expect(
        (await clients.outsider.rpc('accept_invitation', { p_token: token })).error,
      ).not.toBeNull();

      const priyaView = await rpcOk<{ email_matches: boolean; family_name: string }[]>(
        clients.priya,
        'get_invitation',
        { p_token: token },
      );
      expect(priyaView[0]).toMatchObject({ email_matches: true, family_name: familyName('Iyer') });

      await rpcOk(clients.priya, 'accept_invitation', { p_token: token });
      expect(
        (await clients.priya.rpc('accept_invitation', { p_token: token })).error,
      ).not.toBeNull();
    });

    it('adds a viewer, an administration-only role and a person without a login', async () => {
      await inviteAndAccept(clients.arjun, state.familyA, 'kavin', state.roles.viewer, {
        displayName: 'Kavin',
      });
      state.managerRole = await rpcOk<string>(clients.arjun, 'create_custom_role', {
        p_family_id: state.familyA,
        p_name: 'Membership manager',
        p_permissions: ['manage_members'],
      });
      await inviteAndAccept(clients.arjun, state.familyA, 'ravi', state.managerRole, {
        displayName: 'Ravi',
      });
      await rpcOk<string>(clients.arjun, 'add_family_member', {
        p_family_id: state.familyA,
        p_display_name: 'Lakshmi',
        p_relationship: 'Mother',
      });

      const people = await clients.priya
        .from('family_members')
        .select('id, display_name, linked_user_id')
        .eq('family_id', state.familyA);
      const byName = Object.fromEntries((people.data ?? []).map((p) => [p.display_name, p]));
      expect(Object.keys(byName).sort()).toEqual(['Arjun', 'Kavin', 'Lakshmi', 'Priya', 'Ravi']);
      expect(byName.Lakshmi.linked_user_id).toBeNull();
      state.members = {
        arjun: byName.Arjun.id,
        priya: byName.Priya.id,
        kavin: byName.Kavin.id,
        ravi: byName.Ravi.id,
        lakshmi: byName.Lakshmi.id,
      };

      const memberships = await clients.arjun
        .from('family_memberships')
        .select('id, user_id')
        .eq('family_id', state.familyA)
        .eq('status', 'active');
      state.priyaMembership = memberships.data!.find((m) => m.user_id === users.priya.id)!.id;

      const other = await clients.outsider
        .from('family_members')
        .select('id')
        .eq('family_id', state.familyB);
      state.outsiderMember = other.data![0]!.id;
    });

    it('stops anyone granting more than they hold', async () => {
      expectDenied(
        await clients.priya.rpc('create_invitation', {
          p_family_id: state.familyA,
          p_email: emailFor('nobody'),
          p_role_id: state.roles.viewer,
          p_display_name: 'Nobody',
        }),
      );
      for (const role of [state.roles.admin, state.roles.member]) {
        expectDenied(
          await clients.ravi.rpc('create_invitation', {
            p_family_id: state.familyA,
            p_email: emailFor('nobody'),
            p_role_id: role,
            p_display_name: 'Nobody',
          }),
        );
      }
      await rpcOk(clients.ravi, 'add_family_member', {
        p_family_id: state.familyA,
        p_display_name: 'New baby',
      });

      const arjunMembership = await clients.arjun
        .from('family_memberships')
        .select('id')
        .eq('family_id', state.familyA)
        .eq('user_id', users.arjun.id)
        .eq('status', 'active')
        .single();
      expectDenied(
        await clients.arjun.rpc('change_member_role', {
          p_membership_id: arjunMembership.data!.id,
          p_role_id: state.roles.viewer,
        }),
      );
      expect(
        (await clients.arjun.rpc('leave_family', { p_family_id: state.familyA })).error,
      ).not.toBeNull();
      expectDenied(
        await clients.priya.rpc('change_member_role', {
          p_membership_id: state.priyaMembership,
          p_role_id: state.roles.admin,
        }),
      );
    });

    it('refuses direct table writes, including to the audit log', async () => {
      expectDenied(
        await clients.priya.from('family_memberships').insert({
          family_id: state.familyA,
          user_id: users.priya.id,
          member_id: state.members.priya,
          role_id: state.roles.admin,
        }),
      );
      expectDenied(
        await clients.arjun.from('families').update({ name: 'x' }).eq('id', state.familyA),
      );
      expectDenied(
        await clients.arjun
          .from('audit_logs')
          .insert({ family_id: state.familyA, action: 'fake', target_type: 'x' }),
      );
      expectDenied(await clients.arjun.from('audit_logs').delete().eq('family_id', state.familyA));
    });

    it('prevents any access across families', async () => {
      for (const table of ['families', 'family_members', 'family_memberships', 'audit_logs']) {
        const column = table === 'families' ? 'id' : 'family_id';
        const rows = await clients.outsider.from(table).select(column).eq(column, state.familyA);
        expect(rows.error).toBeNull();
        expect(rows.data, `${table} leaked across families`).toEqual([]);
      }
      const roles = await clients.outsider
        .from('roles')
        .select('id')
        .eq('family_id', state.familyA);
      expect(roles.data).toEqual([]);
      const invitations = await clients.outsider
        .from('family_invitations')
        .select('id')
        .eq('family_id', state.familyA);
      expect(invitations.data).toEqual([]);

      expectDenied(
        await clients.outsider.rpc('update_family', {
          p_family_id: state.familyA,
          p_name: 'Taken over',
          p_base_currency: 'USD',
        }),
      );
      expectDenied(
        await clients.outsider.rpc('create_invitation', {
          p_family_id: state.familyA,
          p_email: users.outsider.email,
          p_role_id: state.roles.admin,
          p_display_name: 'Me',
        }),
      );
      expectDenied(
        await clients.outsider.rpc('revoke_membership', { p_membership_id: state.priyaMembership }),
      );
      expectDenied(
        await clients.outsider.rpc('add_family_member', {
          p_family_id: state.familyA,
          p_display_name: 'Spy',
        }),
      );

      const fromA = await clients.arjun.from('families').select('id').eq('id', state.familyB);
      expect(fromA.data).toEqual([]);
    });

    it('gives one login a separate role in each family it belongs to', async () => {
      await inviteAndAccept(clients.outsider, state.familyB, 'arjun', state.roles.member, {
        displayName: 'Arjun',
      });
      const families = await clients.arjun.from('families').select('id');
      expect(families.data!.map((f) => f.id).sort()).toEqual([state.familyA, state.familyB].sort());
      const inB = await rpcOk<string[]>(clients.arjun, 'get_my_permissions', {
        p_family_id: state.familyB,
      });
      expect(inB.sort()).toEqual(['create', 'delete', 'edit', 'export', 'view']);
      expectDenied(
        await clients.arjun.rpc('create_invitation', {
          p_family_id: state.familyB,
          p_email: emailFor('nobody'),
          p_role_id: state.roles.viewer,
          p_display_name: 'Nobody',
        }),
      );
      const inA = await rpcOk<string[]>(clients.arjun, 'get_my_permissions', {
        p_family_id: state.familyA,
      });
      expect(inA).toHaveLength(9);
    });
  });

  describe('private-record isolation on the hosted database (rolled back)', () => {
    it('applies the privacy model to records, aggregates, searches, exports and writes', () => {
      const fixture = readFileSync(
        path.join(repoRoot, 'backend/database/tests/support/sample-records.sql'),
        'utf8',
      );
      const A = sqlUuid(state.familyA);
      const m = Object.fromEntries(
        Object.entries(state.members).map(([k, v]) => [k, sqlUuid(v)]),
      ) as Record<keyof typeof state.members, string>;
      const r = {
        priyaPrivate: randomUUID(),
        joint: randomUUID(),
        familyWide: randomUUID(),
        sharedWithKavin: randomUUID(),
        adminOnly: randomUUID(),
        lakshmiPrivate: randomUUID(),
      };
      const keys: string[] = [];
      const capture = (key: string, expr: string) => {
        keys.push(key);
        return `select set_config('e2e.${key}', coalesce((${expr})::text, ''), true);`;
      };
      const as = (name: keyof typeof users) =>
        `set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"${users[name].id}","role":"authenticated","aal":"aal2"}', true);`;
      const back = 'set local role postgres;';
      const titles = `select string_agg(title, '|' order by title) from public.sample_records`;
      const tryInsert = (key: string, familyId: string, managedBy: string) => {
        keys.push(key);
        return `do $do$ begin
  begin
    insert into public.sample_records (family_id, title, amount, privacy, managed_by_member_id)
    values (${familyId}, 'New', 1, 'private', ${managedBy});
    perform set_config('e2e.${key}', 'allowed', true);
  exception when others then
    perform set_config('e2e.${key}', sqlstate, true);
  end;
end $do$;`;
      };
      const tryUpdate = (key: string, id: string) => {
        keys.push(key);
        return `with u as (update public.sample_records set title = title || '!' where id = ${sqlUuid(id)} returning 1)
select set_config('e2e.${key}', count(*)::text, true) from u;`;
      };
      const record = (id: string, title: string, amount: number, privacy: string, by: string) =>
        `insert into public.sample_records (id, family_id, title, amount, privacy, managed_by_member_id)
values (${sqlUuid(id)}, ${A}, '${title}', ${amount}, '${privacy}', ${by});`;
      const owner = (id: string, member: string, share: number) =>
        `insert into public.sample_record_owners (record_id, family_id, member_id, share_percent)
values (${sqlUuid(id)}, ${A}, ${member}, ${share});`;

      const sql = [
        'begin;',
        fixture,
        record(r.priyaPrivate, 'Priya savings', 100000, 'private', m.priya),
        owner(r.priyaPrivate, m.priya, 100),
        record(r.joint, 'Joint deposit', 500000, 'private', m.arjun),
        owner(r.joint, m.arjun, 60),
        owner(r.joint, m.priya, 40),
        record(r.familyWide, 'Family gold', 250000, 'family', m.arjun),
        owner(r.familyWide, m.arjun, 100),
        record(r.sharedWithKavin, 'Priya fund', 75000, 'shared', m.priya),
        owner(r.sharedWithKavin, m.priya, 100),
        record(r.adminOnly, 'Priya will', 1, 'admin_only', m.priya),
        owner(r.adminOnly, m.priya, 100),
        record(r.lakshmiPrivate, 'Lakshmi pension', 300000, 'private', m.priya),
        owner(r.lakshmiPrivate, m.lakshmi, 100),
        `insert into public.record_access_grants (family_id, record_type, record_id, grantee_member_id, granted_by_user_id)
values (${A}, 'sample_record', ${sqlUuid(r.sharedWithKavin)}, ${m.kavin}, ${sqlUuid(users.priya.id)}),
       (${A}, 'sample_record', ${sqlUuid(r.familyWide)}, ${m.priya}, ${sqlUuid(users.arjun.id)});`,
        capture(
          'priya_grants_before_revoke',
          `select count(*) from public.record_access_grants where grantee_member_id = ${m.priya} and revoked_at is null`,
        ),

        as('arjun'),
        capture('v_arjun', titles),
        capture(
          'totals_arjun',
          `select total::text || '/' || records from public.sample_record_totals where family_id = ${A}`,
        ),
        capture(
          'search_arjun',
          `select string_agg(title, '|') from public.sample_records where title ilike '%priya%'`,
        ),
        as('priya'),
        capture('v_priya', titles),
        as('kavin'),
        capture('v_kavin', titles),
        capture(
          'export_kavin',
          'select count(*) from (select row_to_json(r) from public.sample_records r) x',
        ),
        capture('owners_kavin', 'select count(*) from public.sample_record_owners'),
        as('ravi'),
        capture('v_ravi', titles),
        as('outsider'),
        capture('v_outsider', titles),
        capture('owners_outsider', 'select count(*) from public.sample_record_owners'),

        as('priya'),
        tryInsert('w_priya_own', A, m.priya),
        tryInsert('w_priya_for_arjun', A, m.arjun),
        tryUpdate('u_priya_family', r.familyWide),
        as('kavin'),
        tryInsert('w_kavin', A, m.kavin),
        tryUpdate('u_kavin_family', r.familyWide),
        tryUpdate('u_kavin_shared', r.sharedWithKavin),
        as('arjun'),
        tryUpdate('u_arjun_priya_private', r.priyaPrivate),
        as('outsider'),
        tryInsert('w_outsider', A, m.arjun),

        back,
        `do $do$ begin
  begin
    insert into public.sample_record_owners (record_id, family_id, member_id, share_percent)
    values (${sqlUuid(r.familyWide)}, ${A}, ${sqlUuid(state.outsiderMember)}, 10);
    perform set_config('e2e.cross_family_owner', 'allowed', true);
  exception when others then
    perform set_config('e2e.cross_family_owner', sqlstate, true);
  end;
end $do$;`,
        as('arjun'),
        `select public.revoke_membership(${sqlUuid(state.priyaMembership)});`,
        as('priya'),
        capture('v_priya_after_revoke', titles),
        as('arjun'),
        capture('v_arjun_after_revoke', titles),
        back,
        capture(
          'records_after_revoke',
          `select count(*) from public.sample_records where family_id = ${A}`,
        ),
        capture(
          'joint_after_revoke',
          `select string_agg(share_percent::text, '/' order by share_percent desc) from public.sample_record_owners where record_id = ${sqlUuid(r.joint)}`,
        ),
        capture(
          'priya_grants_after_revoke',
          `select count(*) from public.record_access_grants where grantee_member_id = ${m.priya} and revoked_at is null`,
        ),
      ];
      keys.push('cross_family_owner');
      sql.push(
        back,
        `select json_build_object(${keys.map((k) => `'${k}', current_setting('e2e.${k}', true)`).join(', ')})::text as result;`,
        'rollback;',
      );

      const [row] = runRemoteSql<{ result: string }>(sql.join('\n'));
      const got = JSON.parse(row!.result) as Record<string, string>;

      expect(got).toEqual({
        v_arjun: 'Family gold|Joint deposit|Priya will',
        totals_arjun: '750001.0000/3',
        search_arjun: 'Priya will',
        v_priya: 'Family gold|Joint deposit|Lakshmi pension|Priya fund|Priya savings|Priya will',
        v_kavin: 'Family gold|Priya fund',
        export_kavin: '2',
        owners_kavin: '2',
        v_ravi: '',
        v_outsider: '',
        owners_outsider: '0',
        w_priya_own: 'allowed',
        w_priya_for_arjun: '42501',
        u_priya_family: '1',
        w_kavin: '42501',
        u_kavin_family: '0',
        u_kavin_shared: '0',
        u_arjun_priya_private: '0',
        w_outsider: '42501',
        cross_family_owner: '23503',
        v_priya_after_revoke: '',
        v_arjun_after_revoke: 'Family gold!|Joint deposit|Priya will',
        records_after_revoke: '7',
        joint_after_revoke: '60.0000/40.0000',
        priya_grants_before_revoke: '1',
        priya_grants_after_revoke: '0',
      });

      const sample = runRemoteSql<{ exists: boolean }>(
        `select to_regclass('public.sample_records') is not null as exists;`,
      );
      expect(sample).toEqual([{ exists: false }]);
    });
  });

  describe('revocation', () => {
    it('cuts off a removed member immediately while keeping their history', async () => {
      await rpcOk(clients.arjun, 'revoke_membership', { p_membership_id: state.priyaMembership });

      // Same access token as before: access is re-checked on every request.
      for (const table of ['families', 'family_members']) {
        const column = table === 'families' ? 'id' : 'family_id';
        const rows = await clients.priya.from(table).select(column).eq(column, state.familyA);
        expect(rows.data, `${table} still visible after revocation`).toEqual([]);
      }
      // She keeps sight of her own (now revoked) access record, and nobody else's.
      const ownAccess = await clients.priya
        .from('family_memberships')
        .select('user_id, status')
        .eq('family_id', state.familyA);
      expect(ownAccess.data).toEqual([{ user_id: users.priya.id, status: 'revoked' }]);
      // …and of audit entries for actions she performed herself, but no others.
      const ownLog = await clients.priya
        .from('audit_logs')
        .select('actor_user_id')
        .eq('family_id', state.familyA);
      expect(ownLog.data!.length).toBeGreaterThan(0);
      expect(ownLog.data!.every((e) => e.actor_user_id === users.priya.id)).toBe(true);
      expectDenied(
        await clients.priya.rpc('add_family_member', {
          p_family_id: state.familyA,
          p_display_name: 'x',
        }),
      );

      const person = await clients.arjun
        .from('family_members')
        .select('id, linked_user_id')
        .eq('id', state.members.priya)
        .single();
      expect(person.data).toEqual({ id: state.members.priya, linked_user_id: users.priya.id });
      const membership = await clients.arjun
        .from('family_memberships')
        .select('status')
        .eq('id', state.priyaMembership)
        .single();
      expect(membership.data).toEqual({ status: 'revoked' });
    });

    it('reconnects a returning member to the same person record', async () => {
      const memberId = await inviteAndAccept(
        clients.arjun,
        state.familyA,
        'priya',
        state.roles.member,
        { memberId: state.members.priya },
      );
      expect(memberId).toBe(state.members.priya);
      await rpcOk(clients.priya, 'leave_family', { p_family_id: state.familyA });
      const rows = await clients.priya.from('families').select('id').eq('id', state.familyA);
      expect(rows.data).toEqual([]);
    });

    it('links a login to an existing person without a login, keeping the same record', async () => {
      const memberId = await inviteAndAccept(
        clients.arjun,
        state.familyA,
        'lakshmi',
        state.roles.viewer,
        { memberId: state.members.lakshmi },
      );
      expect(memberId).toBe(state.members.lakshmi);

      const person = await clients.arjun
        .from('family_members')
        .select('owner_access_pending')
        .eq('id', state.members.lakshmi)
        .single();
      expect(person.data).toEqual({ owner_access_pending: true });
    });

    it('withholds owner access from a newly linked login until the record’s manager confirms (rolled back)', () => {
      const fixture = readFileSync(
        path.join(repoRoot, 'backend/database/tests/support/sample-records.sql'),
        'utf8',
      );
      const A = sqlUuid(state.familyA);
      const pension = randomUUID();
      const as = (name: keyof typeof users) =>
        `set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"${users[name].id}","role":"authenticated","aal":"aal2"}', true);`;
      const titles = (key: string) =>
        `select set_config('e2e.${key}', coalesce((select string_agg(title, '|' order by title) from public.sample_records), ''), true);`;
      const tryConfirm = (key: string) => `do $do$ begin
  begin
    perform public.confirm_owner_access('sample_record', ${sqlUuid(pension)}, ${sqlUuid(state.members.lakshmi)});
    perform set_config('e2e.${key}', 'allowed', true);
  exception when others then
    perform set_config('e2e.${key}', sqlstate, true);
  end;
end $do$;`;
      const keys = ['before', 'kavin_confirm', 'self_confirm', 'arjun_confirm', 'after'];
      const sql = [
        'begin;',
        fixture,
        `insert into public.sample_records (id, family_id, title, amount, privacy, managed_by_member_id)
values (${sqlUuid(pension)}, ${A}, 'Lakshmi pension', 300000, 'private', ${sqlUuid(state.members.arjun)});`,
        `insert into public.sample_record_owners (record_id, family_id, member_id, share_percent)
values (${sqlUuid(pension)}, ${A}, ${sqlUuid(state.members.lakshmi)}, 100);`,
        as('lakshmi'),
        titles('before'),
        as('kavin'),
        tryConfirm('kavin_confirm'),
        as('lakshmi'),
        tryConfirm('self_confirm'),
        as('arjun'),
        tryConfirm('arjun_confirm'),
        as('lakshmi'),
        titles('after'),
        'set local role postgres;',
        `select json_build_object(${keys.map((k) => `'${k}', current_setting('e2e.${k}', true)`).join(', ')})::text as result;`,
        'rollback;',
      ];
      const [row] = runRemoteSql<{ result: string }>(sql.join('\n'));
      expect(JSON.parse(row!.result)).toEqual({
        before: '',
        kavin_confirm: '42501',
        self_confirm: '42501',
        arjun_confirm: 'allowed',
        after: 'Lakshmi pension',
      });
    });

    it('records administrative actions in an audit log only authorized people can read', async () => {
      const log = await clients.arjun
        .from('audit_logs')
        .select('action, actor_user_id')
        .eq('family_id', state.familyA);
      const actions = new Set(log.data!.map((e) => e.action));
      for (const action of [
        'family.created',
        'invitation.created',
        'membership.joined',
        'role.created',
        'member.added',
        'membership.revoked',
        'membership.left',
      ]) {
        expect(actions, action).toContain(action);
      }

      const kavinLog = await clients.kavin.from('audit_logs').select('actor_user_id');
      expect(kavinLog.data!.every((e) => e.actor_user_id === users.kavin.id)).toBe(true);
      const outsiderLog = await clients.outsider
        .from('audit_logs')
        .select('id')
        .eq('family_id', state.familyA);
      expect(outsiderLog.data).toEqual([]);
    });
  });

  describe('sign-out', () => {
    it('revokes the refresh token', async () => {
      // Kavin already enrolled TOTP in setup. A second signIn() would try to
      // enroll "E2E authenticator" again, which Auth rejects.
      const existing = await clients.kavin.auth.getSession();
      const session = existing.data.session!;
      const client = newClient();
      const restored = await client.auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      });
      expect(restored.error).toBeNull();
      await client.auth.signOut();
      const reuse = await newClient().auth.refreshSession({
        refresh_token: session.refresh_token,
      });
      expect(reuse.error).not.toBeNull();
    });
  });
});
