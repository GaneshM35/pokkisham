/**
 * Structural guarantees that must hold for EVERY table, view and function —
 * including ones added in later milestones. If one of these fails, a new
 * migration forgot RLS, leaked a privilege or created a bypass.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DOCUMENT_BUCKET,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MIME_TYPES,
} from '../../supabase/functions/_shared/document-rules.ts';
import { createTestDatabase, type TestDatabase } from './support/harness';
import { incompleteRecordTables, unregisteredRecordTables } from './support/record-registry';

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase();
}, 120_000);

afterAll(() => db?.close());

describe('database catalogue', () => {
  it('enables RLS on every table in public', async () => {
    const rows = await db.root.query<{ relname: string }>(`
      select c.relname from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
    `);
    expect(rows).toEqual([]);
  });

  it('gives anon no table privileges and no function access', async () => {
    const tables = await db.root.query(`
      select table_name, privilege_type from information_schema.role_table_grants
      where grantee in ('anon', 'PUBLIC') and table_schema in ('public', 'private')
    `);
    expect(tables).toEqual([]);

    const functions = await db.root.query<{ proname: string }>(`
      select p.proname from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private')
        and (has_function_privilege('anon', p.oid, 'execute'))
    `);
    expect(functions).toEqual([]);
  });

  it('lets authenticated users execute only the private helpers that RLS policies need', async () => {
    const rows = await db.root.query<{ proname: string }>(`
      select p.proname from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')
      order by 1
    `);
    expect(rows.map((r) => r.proname)).toEqual([
      'can_create_record',
      'can_edit_record',
      'can_edit_reminder',
      'can_view_document',
      'can_view_investment',
      'can_view_record',
      'can_view_reminder',
      'current_member_id',
      'has_permission',
      'has_protected_session',
      'is_active_member',
      'is_record_steward',
      'my_permissions',
    ]);
  });

  it('requires a protected session on every protected table for every command', async () => {
    const rows = await db.root.query<{ tablename: string; cmd: string; permissive: string }>(`
      select tablename, cmd, permissive from pg_policies
      where schemaname = 'public'
        and policyname = 'Require a protected session'
      order by tablename
    `);
    expect(rows.map((row) => row.tablename)).toEqual([
      'account_valuations',
      'audit_logs',
      'document_owners',
      'document_versions',
      'documents',
      'families',
      'family_invitations',
      'family_members',
      'family_memberships',
      'family_reminder_notice_offsets',
      'family_reminder_settings',
      'fx_rates',
      'indian_listings',
      'institutions',
      'instrument_identifiers',
      'instrument_listings',
      'instruments',
      'investment_account_holders',
      'investment_account_owners',
      'investment_accounts',
      'investment_event_charges',
      'investment_event_lines',
      'investment_events',
      'investment_holding_owners',
      'investment_holdings',
      'market_prices',
      'notifications',
      'owner_access_confirmations',
      'permissions',
      'record_access_grants',
      'reminder_notice_offsets',
      'reminder_owners',
      'reminders',
      'role_permissions',
      'roles',
    ]);
    expect(rows.every((row) => row.cmd === 'ALL' && row.permissive === 'RESTRICTIVE')).toBe(true);

    const profiles = await db.root.query(`
      select 1 from pg_policies
      where schemaname = 'public' and tablename = 'user_profiles'
        and policyname = 'Require a protected session'
    `);
    expect(profiles).toEqual([]);
  });

  it('reserves upload completion for the service role (Edge Functions)', async () => {
    const rows = await db.root.query<{ proname: string; auth: boolean; service: boolean }>(`
      select p.proname,
             has_function_privilege('authenticated', p.oid, 'execute') as auth,
             has_function_privilege('service_role', p.oid, 'execute') as service
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in (
          'complete_document_version', 'reject_document_version', 'pending_document_upload'
        )
      order by 1
    `);
    expect(rows).toEqual([
      { proname: 'complete_document_version', auth: false, service: true },
      { proname: 'pending_document_upload', auth: false, service: true },
      { proname: 'reject_document_version', auth: false, service: true },
    ]);
  });

  it('lets only the verified user preflight an upload finish', async () => {
    const [row] = await db.root.query<{ auth: boolean; anon: boolean; service: boolean }>(`
      select has_function_privilege('authenticated', p.oid, 'execute') as auth,
             has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('service_role', p.oid, 'execute') as service
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'authorize_document_upload_finish'
    `);
    expect(row).toEqual({ auth: true, anon: false, service: false });
  });

  it('keeps every storage bucket private, with the same limits the upload function enforces, and no client storage policies', async () => {
    const buckets = await db.root.query(
      `select id, public, file_size_limit::int as limit, allowed_mime_types as types
       from storage.buckets order by id`,
    );
    expect(buckets).toEqual([
      {
        id: DOCUMENT_BUCKET,
        public: false,
        limit: DOCUMENT_MAX_BYTES,
        types: [...DOCUMENT_MIME_TYPES],
      },
    ]);
    const policies = await db.root.query(
      `select policyname from pg_policies where schemaname = 'storage'`,
    );
    expect(policies).toEqual([]);
  });

  it('registers every record and owner table with the owner-confirmation helpers', async () => {
    expect(await unregisteredRecordTables(db.root)).toEqual([]);
  });

  it('requires every record table to enforce privacy through the shared helpers', async () => {
    expect(await incompleteRecordTables(db.root)).toEqual([]);
  });

  it('lets authenticated users write to no table directly, except their display name', async () => {
    const tableWrites = await db.root.query(`
      select table_name, privilege_type from information_schema.role_table_grants
      where grantee = 'authenticated' and table_schema = 'public'
        and privilege_type <> 'SELECT'
    `);
    expect(tableWrites).toEqual([]);

    const columnWrites = await db.root.query<{ table_name: string; column_name: string }>(`
      select table_name, column_name from information_schema.column_privileges
      where grantee = 'authenticated' and table_schema = 'public'
        and privilege_type <> 'SELECT'
      order by 1, 2
    `);
    expect(columnWrites).toEqual([{ table_name: 'user_profiles', column_name: 'display_name' }]);
  });

  it('never exposes invitation token hashes to clients', async () => {
    const rows = await db.root.query(`
      select 1 from information_schema.column_privileges
      where grantee = 'authenticated' and table_name = 'family_invitations'
        and column_name = 'token_hash'
    `);
    expect(rows).toEqual([]);
  });

  it('scopes every policy to the authenticated role', async () => {
    const rows = await db.root.query<{ tablename: string; policyname: string }>(`
      select tablename, policyname from pg_policies
      where schemaname = 'public' and roles <> '{authenticated}'
    `);
    expect(rows).toEqual([]);
  });

  it('pins search_path on every security-definer function', async () => {
    const rows = await db.root.query<{ proname: string }>(`
      select p.proname from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosecdef
        and not exists (
          select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%'
        )
    `);
    expect(rows).toEqual([]);
  });

  it('requires views in public to run with the caller’s permissions', async () => {
    const rows = await db.root.query<{ relname: string }>(`
      select c.relname from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'v'
        and not coalesce(c.reloptions @> '{security_invoker=true}', false)
    `);
    expect(rows).toEqual([]);
  });

  it('keeps administration and data permissions in separate categories', async () => {
    const rows = await db.root.query<{ key: string; category: string }>(
      `select key, category from public.permissions order by category, key`,
    );
    expect(rows).toEqual([
      { key: 'manage_family', category: 'administration' },
      { key: 'manage_members', category: 'administration' },
      { key: 'manage_roles', category: 'administration' },
      { key: 'view_audit_log', category: 'administration' },
      { key: 'create', category: 'data' },
      { key: 'delete', category: 'data' },
      { key: 'edit', category: 'data' },
      { key: 'export', category: 'data' },
      { key: 'view', category: 'data' },
    ]);
  });

  it('seeds the three system roles with the documented permissions', async () => {
    const rows = await db.root.query<{ kind: string; perms: string[] }>(`
      select r.kind, array_agg(rp.permission_key order by rp.permission_key) as perms
      from public.roles r join public.role_permissions rp on rp.role_id = r.id
      where r.family_id is null group by r.kind order by r.kind
    `);
    expect(rows).toEqual([
      {
        kind: 'admin',
        perms: [
          'create',
          'delete',
          'edit',
          'export',
          'manage_family',
          'manage_members',
          'manage_roles',
          'view',
          'view_audit_log',
        ],
      },
      { kind: 'member', perms: ['create', 'delete', 'edit', 'export', 'view'] },
      { kind: 'viewer', perms: ['view'] },
    ]);
  });

  it('makes the audit log append-only, even for the database owner', async () => {
    await db.root.query(
      `insert into public.audit_logs (action, target_type) values ('test.event', 'test')`,
    );
    await expect(db.root.query(`update public.audit_logs set action = 'x.y'`)).rejects.toThrow(
      /append-only/,
    );
    await expect(db.root.query(`delete from public.audit_logs`)).rejects.toThrow(/append-only/);
  });
});
