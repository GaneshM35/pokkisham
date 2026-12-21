/**
 * Document storage end-to-end checks against the development project.
 *
 * Opt-in only (`npm run test:hosted`), after the document migration is pushed
 * and the `document-url` / `document-upload` Edge Functions are deployed to
 * development. Every call goes through the real Auth, PostgREST, Storage and
 * Functions APIs with the publishable key and the test users' own sessions,
 * exactly like the apps. No secret key is used.
 *
 * Synthetic data only. Logins are deleted afterwards. Families, people,
 * documents, versions and stored files are kept, because documents can't be
 * deleted by design; every one carries this run's id (family name, title, file
 * name, file contents and the stored object's `e2e_run` metadata).
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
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
const tag = `E2E-${run}`;
const password = `E2e-${randomBytes(12).toString('hex')}-9z`;
const SIGNED_URL_SECONDS = 60;

type Name = 'owner' | 'admin' | 'member' | 'viewer' | 'outsider';
const NAMES: Name[] = ['owner', 'admin', 'member', 'viewer', 'outsider'];
const users = Object.fromEntries(
  NAMES.map((name) => [
    name,
    { id: randomUUID(), email: `e2e-${run}-doc-${name}@example.com`, name: `E2E ${name}` },
  ]),
) as Record<Name, { id: string; email: string; name: string }>;
const clients = {} as Record<Name, SupabaseClient>;
const tokens = {} as Record<Name, string>;

/**
 * Checked again here, independently of vitest.hosted.config.mts, and before
 * any user, document or file is created. The ref must be the development
 * entry of targets.local.json, never production, and the API URL must belong
 * to that same project.
 */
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

// Fail before the suite starts, not after the first remote call.
if (enabled) verifyDevelopmentTarget();

function newClient(): SupabaseClient {
  return createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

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

/** Removes the logins only. Documents and their families are permanent by design. */
function cleanupSql(): string {
  const families = `(select id from public.families where name like 'E2E ${run} %')`;
  return `begin;
delete from public.family_invitations where family_id in ${families};
delete from auth.users where email like 'e2e-${run}-doc-%@example.com';
commit;
select (select count(*) from auth.users where email like 'e2e-${run}-doc-%@example.com')::int as users_left;`;
}

async function rpcOk<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`${fn} failed: ${error.code} ${error.message}`);
  return data as T;
}

type FnResult = { status: number; body: Record<string, unknown> };

async function callFunction(
  name: 'document-url' | 'document-upload',
  body: unknown,
  accessToken?: string,
): Promise<FnResult> {
  const headers: Record<string, string> = {
    apikey: publishableKey,
    'content-type': 'application/json',
  };
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  const res = await fetch(`${url}/functions/v1/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (res.status === 404) {
    throw new Error(
      `${name} is not deployed on the development project. Deploy it with npm run functions:deploy -- --target development.`,
    );
  }
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = { raw: text.slice(0, 200) };
  }
  return { status: res.status, body: parsed };
}

const linkFor = (who: Name, versionId: string) =>
  callFunction('document-url', { versionId }, tokens[who]);

/** Synthetic files. Each contains the run tag, so a stray object is always traceable. */
const files = {
  pdf: (note: string) => new TextEncoder().encode(`%PDF-1.4\n% ${tag} ${note}\n%%EOF\n`),
  png: () =>
    new Uint8Array([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...new TextEncoder().encode(` ${tag} png`),
    ]),
  text: () => new TextEncoder().encode(`${tag} plain text, not a document`),
};
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

interface Started {
  versionId: string;
  versionNumber: number;
  path: string;
  token: string;
}

async function startUpload(
  who: Name,
  documentId: string,
  bytes: Uint8Array,
  options: {
    mimeType?: string;
    sizeBytes?: number;
    label?: string;
    from?: string;
    to?: string;
  } = {},
): Promise<FnResult & { started?: Started }> {
  const result = await callFunction(
    'document-upload',
    {
      action: 'start',
      documentId,
      mimeType: options.mimeType ?? 'application/pdf',
      sizeBytes: options.sizeBytes ?? bytes.byteLength,
      fileName: `e2e-${run}-policy.pdf`,
      label: options.label ?? null,
      effectiveFrom: options.from ?? null,
      effectiveTo: options.to ?? null,
    },
    tokens[who],
  );
  return result.status === 200 ? { ...result, started: result.body as unknown as Started } : result;
}

async function putBytes(who: Name, started: Started, bytes: Uint8Array, contentType: string) {
  return clients[who].storage
    .from('documents')
    .uploadToSignedUrl(started.path, started.token, bytes, {
      contentType,
      metadata: { e2e_run: run },
    });
}

async function uploadVersion(
  who: Name,
  documentId: string,
  bytes: Uint8Array,
  options: { label?: string; from?: string; to?: string } = {},
): Promise<Started> {
  const start = await startUpload(who, documentId, bytes, options);
  expect(start.status, JSON.stringify(start.body)).toBe(200);
  const put = await putBytes(who, start.started!, bytes, 'application/pdf');
  expect(put.error).toBeNull();
  const finish = await callFunction(
    'document-upload',
    { action: 'finish', versionId: start.started!.versionId },
    tokens[who],
  );
  expect(finish.status, JSON.stringify(finish.body)).toBe(200);
  return start.started!;
}

function objectInfo(objectPath: string): { count: number; run: string | null } {
  const [row] = runRemoteSql<{ count: number; run: string | null }>(
    `select count(*)::int as count, max(user_metadata->>'e2e_run') as run
     from storage.objects where bucket_id = 'documents' and name = '${objectPath.replace(/'/g, "''")}';`,
  );
  return row!;
}

const state = {
  family: '',
  otherFamily: '',
  documentId: '',
  v1: undefined as Started | undefined,
  v2: undefined as Started | undefined,
  v1Bytes: new Uint8Array(),
  rejected: [] as Started[],
};

describe.skipIf(!enabled)(`hosted document storage (run ${run})`, () => {
  beforeAll(async () => {
    verifyDevelopmentTarget();
    expect(publishableKey, 'publishable key missing in apps/web/.env.local').not.toBe('');
    runRemoteSql(createUsersSql());
    for (const name of NAMES) {
      const client = newClient();
      const { data, error } = await client.auth.signInWithPassword({
        email: users[name].email,
        password,
      });
      if (error) throw new Error(`Sign-in failed for ${name}: ${error.message}`);
      await completeTotp(client);
      const session = await client.auth.getSession();
      clients[name] = client;
      tokens[name] = session.data.session?.access_token ?? data.session!.access_token;
    }

    state.family = await rpcOk<string>(clients.owner, 'create_family', {
      p_name: `E2E ${run} Documents`,
      p_display_name: 'Owner',
    });
    state.otherFamily = await rpcOk<string>(clients.outsider, 'create_family', {
      p_name: `E2E ${run} Other`,
      p_display_name: 'Outsider',
    });
    const roles = await clients.owner.from('roles').select('id, kind').is('family_id', null);
    const roleId = (kind: string) => roles.data!.find((r) => r.kind === kind)!.id as string;
    for (const [name, kind] of [
      ['admin', 'admin'],
      ['member', 'member'],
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

  it('keeps the documents bucket private, with no client storage policies', () => {
    const [bucket] = runRemoteSql<{ public: boolean; limit: number; types: string[] }>(
      `select public, file_size_limit::int as limit, allowed_mime_types as types
       from storage.buckets where id = 'documents';`,
    );
    expect(bucket).toEqual({
      public: false,
      limit: 20 * 1024 * 1024,
      types: ['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/heif'],
    });
    const policies = runRemoteSql<{ policyname: string }>(
      `select policyname from pg_policies where schemaname = 'storage' order by 1;`,
    );
    expect(policies).toEqual([]);
  });

  it('refuses function calls without a valid session', async () => {
    for (const name of ['document-url', 'document-upload'] as const) {
      expect((await callFunction(name, { versionId: randomUUID() })).status).toBe(401);
      expect((await callFunction(name, { versionId: randomUUID() }, 'not-a-token')).status).toBe(
        401,
      );
      expect((await callFunction(name, { versionId: randomUUID() }, publishableKey)).status).toBe(
        401,
      );
    }
  });

  it('stores a verified first version and serves it through a 60-second link', async () => {
    state.documentId = await rpcOk<string>(clients.owner, 'create_document', {
      p_family_id: state.family,
      p_title: `E2E ${run} home insurance`,
      p_category: 'insurance',
    });
    state.v1Bytes = files.pdf('policy 2026');
    state.v1 = await uploadVersion('owner', state.documentId, state.v1Bytes, {
      label: '2026 policy',
      from: '2026-01-01',
      to: '2026-12-31',
    });
    expect(state.v1.path.startsWith(`${state.family}/${state.documentId}/`)).toBe(true);
    expect(state.v1.path).not.toContain('policy');

    const version = await clients.owner
      .from('document_versions')
      .select('version_number, status, mime_type, size_bytes, sha256, version_label')
      .eq('id', state.v1.versionId)
      .single();
    expect(version.data).toEqual({
      version_number: 1,
      status: 'available',
      mime_type: 'application/pdf',
      size_bytes: state.v1Bytes.byteLength,
      sha256: sha256(state.v1Bytes),
      version_label: '2026 policy',
    });
    expect(objectInfo(state.v1.path)).toEqual({ count: 1, run });

    const link = await linkFor('owner', state.v1.versionId);
    expect(link.status).toBe(200);
    expect(link.body.expiresIn).toBe(SIGNED_URL_SECONDS);
    const signed = new URL(link.body.url as string);
    expect(signed.host).toBe(`${projectRef}.supabase.co`);
    const download = await fetch(signed);
    expect(download.status).toBe(200);
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(state.v1Bytes);
  });

  it('keeps the previous version when a renewal is uploaded', async () => {
    const renewal = files.pdf('policy 2027 renewal');
    state.v2 = await uploadVersion('owner', state.documentId, renewal, {
      label: '2027 renewal',
      from: '2027-01-01',
      to: '2027-12-31',
    });
    expect(state.v2.versionNumber).toBe(2);

    const doc = await clients.owner
      .from('documents')
      .select('current_version_id')
      .eq('id', state.documentId)
      .single();
    expect(doc.data!.current_version_id).toBe(state.v2.versionId);

    const old = await linkFor('owner', state.v1!.versionId);
    expect(old.status).toBe(200);
    const oldBytes = new Uint8Array(await (await fetch(old.body.url as string)).arrayBuffer());
    expect(oldBytes).toEqual(state.v1Bytes);

    const log = await clients.owner
      .from('audit_logs')
      .select('action, metadata')
      .eq('target_id', state.documentId)
      .eq('action', 'document.version_added')
      .order('id');
    expect(log.data!.map((e) => e.metadata)).toEqual([
      { version: 1, made_current: true, replaced_version: null },
      { version: 2, made_current: true, replaced_version: 1 },
    ]);
  });

  it('lets an editor save metadata and refuses viewers, admins and AAL1 sessions', async () => {
    const saved = await clients.owner.rpc('set_document_metadata', {
      p_document_id: state.documentId,
      p_description: `E2E ${run} edited metadata`,
      p_tags: ['qa', 'edited'],
      p_expires_on: '2028-01-15',
      p_renewal_on: '2027-12-01',
    });
    expect(saved.error).toBeNull();
    const ownerRead = await clients.owner
      .from('documents')
      .select('description, tags, expires_on, renewal_on')
      .eq('id', state.documentId)
      .single();
    expect(ownerRead.data).toMatchObject({
      description: `E2E ${run} edited metadata`,
      expires_on: '2028-01-15',
      renewal_on: '2027-12-01',
    });

    const viewerWrite = await clients.viewer.rpc('set_document_metadata', {
      p_document_id: state.documentId,
      p_description: 'viewer edit',
    });
    expect(viewerWrite.error?.code).toBe('42501');
    const adminRead = await clients.admin.from('documents').select('id').eq('id', state.documentId);
    expect(adminRead.data).toEqual([]);

    const passwordOnly = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    await passwordOnly.auth.signInWithPassword({
      email: users.owner.email,
      password,
    });
    const aal1 = await passwordOnly.rpc('set_document_metadata', {
      p_document_id: state.documentId,
      p_description: 'aal1 edit',
    });
    expect(aal1.error?.message ?? '').toMatch(/authenticator/i);
  });

  it('rejects disguised, truncated, missing and disallowed files and removes their bytes', async () => {
    const tryFile = async (bytes: Uint8Array, contentType: string, sizeBytes?: number) => {
      const start = await startUpload('owner', state.documentId, bytes, { sizeBytes });
      expect(start.status).toBe(200);
      await putBytes('owner', start.started!, bytes, contentType);
      const finish = await callFunction(
        'document-upload',
        { action: 'finish', versionId: start.started!.versionId },
        tokens.owner,
      );
      state.rejected.push(start.started!);
      return { finish, started: start.started! };
    };

    const png = await tryFile(files.png(), 'application/pdf');
    expect(png.finish).toMatchObject({ status: 422, body: { reason: 'type_mismatch' } });
    const text = await tryFile(files.text(), 'application/pdf');
    expect(text.finish).toMatchObject({ status: 422, body: { reason: 'type_mismatch' } });
    const pdf = files.pdf('truncated');
    const truncated = await tryFile(pdf, 'application/pdf', pdf.byteLength + 10);
    expect(truncated.finish).toMatchObject({ status: 422, body: { reason: 'size_mismatch' } });

    for (const { started } of [png, text, truncated]) {
      expect(objectInfo(started.path).count, 'rejected bytes were left in storage').toBe(0);
      const v = await clients.owner
        .from('document_versions')
        .select('status, rejection_reason')
        .eq('id', started.versionId)
        .single();
      expect(v.data!.status).toBe('rejected');
      expect((await linkFor('owner', started.versionId)).status).toBe(403);
    }

    const missing = await startUpload('owner', state.documentId, pdf);
    const notUploaded = await callFunction(
      'document-upload',
      { action: 'finish', versionId: missing.started!.versionId },
      tokens.owner,
    );
    expect(notUploaded).toMatchObject({ status: 422, body: { reason: 'missing' } });

    const tooLarge = await startUpload('owner', state.documentId, pdf, {
      sizeBytes: 20 * 1024 * 1024 + 1,
    });
    expect(tooLarge.status).toBe(400);
    const wrongType = await startUpload('owner', state.documentId, pdf, {
      mimeType: 'application/zip',
    });
    expect(wrongType.status).toBe(400);
  });

  it('never lets an upload token overwrite a stored version', async () => {
    const reuse = await putBytes(
      'owner',
      state.v1!,
      files.pdf('overwrite attempt'),
      'application/pdf',
    );
    expect(reuse.error, 'a used upload token overwrote a stored version').not.toBeNull();
    const link = await linkFor('owner', state.v1!.versionId);
    const bytes = new Uint8Array(await (await fetch(link.body.url as string)).arrayBuffer());
    expect(sha256(bytes)).toBe(sha256(state.v1Bytes));
  });

  it('never serves bytes uploaded again to a rejected version', async () => {
    // Known limitation: Storage's upload token (2 hours) outlives a rejection, so
    // the bytes can be stored again as an orphan. It must never become downloadable.
    const rejected = state.rejected[0]!;
    const again = await putBytes('owner', rejected, files.pdf('re-upload'), 'application/pdf');
    const stored = objectInfo(rejected.path);
    expect(stored.count).toBe(again.error ? 0 : 1);
    if (stored.count) expect(stored.run).toBe(run);
    expect((await linkFor('owner', rejected.versionId)).status).toBe(403);
    const finish = await callFunction(
      'document-upload',
      { action: 'finish', versionId: rejected.versionId },
      tokens.owner,
    );
    expect(finish.status).toBe(403);
  });

  it('blocks direct Storage API access, even for the document owner', async () => {
    const v1Path = state.v1!.path;
    const folder = `${state.family}/${state.documentId}`;
    for (const who of ['owner', 'member', 'outsider'] as const) {
      const bucket = clients[who].storage.from('documents');
      const listed = await bucket.list(folder);
      expect(listed.data ?? [], `${who} listed stored files`).toEqual([]);
      expect((await bucket.download(v1Path)).error, `${who} downloaded directly`).not.toBeNull();
      expect(
        (await bucket.createSignedUrl(v1Path, 60)).error,
        `${who} signed their own URL`,
      ).not.toBeNull();
      expect(
        (await bucket.createSignedUploadUrl(`${folder}/${randomUUID()}`)).error,
        `${who} created an upload URL`,
      ).not.toBeNull();
      expect(
        (
          await bucket.upload(`${folder}/${randomUUID()}`, files.pdf('direct'), {
            contentType: 'application/pdf',
            metadata: { e2e_run: run },
          })
        ).error,
        `${who} uploaded directly`,
      ).not.toBeNull();
      expect(
        (
          await bucket.update(v1Path, files.pdf('direct overwrite'), {
            contentType: 'application/pdf',
          })
        ).error,
        `${who} overwrote a stored file`,
      ).not.toBeNull();
      expect((await bucket.copy(v1Path, `${folder}/${randomUUID()}`)).error).not.toBeNull();
      expect((await bucket.move(v1Path, `${folder}/${randomUUID()}`)).error).not.toBeNull();
      await bucket.remove([v1Path]);
      expect(objectInfo(v1Path).count, `${who} deleted a stored file`).toBe(1);

      for (const route of ['public', 'authenticated']) {
        const res = await fetch(`${url}/storage/v1/object/${route}/documents/${v1Path}`, {
          headers: { apikey: publishableKey, authorization: `Bearer ${tokens[who]}` },
        });
        expect(res.status, `${who} read the file via /object/${route}`).not.toBe(200);
      }
    }

    const anon = await fetch(`${url}/storage/v1/object/public/documents/${v1Path}`);
    expect(anon.status).not.toBe(200);

    const pathColumn = await clients.owner.from('document_versions').select('object_path');
    expect(pathColumn.error?.code).toBe('42501');
  });

  it('binds a signed link to one file', async () => {
    const link = await linkFor('owner', state.v1!.versionId);
    const signed = new URL(link.body.url as string);
    const tampered = new URL(signed.toString());
    tampered.pathname = signed.pathname.replace(state.v1!.path, state.v2!.path);
    expect(tampered.pathname).not.toBe(signed.pathname);
    expect((await fetch(tampered)).status).not.toBe(200);
  });

  it('issues links and accepts uploads only for people the document allows', async () => {
    for (const who of ['admin', 'member', 'viewer', 'outsider'] as const) {
      expect((await linkFor(who, state.v1!.versionId)).status, who).toBe(403);
      expect(
        (await startUpload(who, state.documentId, files.pdf('intruder'))).status,
        `${who} started an upload`,
      ).toBe(403);
    }
    const adminDocs = await clients.admin.from('documents').select('id').eq('id', state.documentId);
    expect(adminDocs.data, 'Family Admin read a private document').toEqual([]);
    const pending = await startUpload('owner', state.documentId, files.pdf('pending'));
    expect(pending.status).toBe(200);
    for (const who of ['member', 'outsider'] as const) {
      const finish = await callFunction(
        'document-upload',
        { action: 'finish', versionId: pending.started!.versionId },
        tokens[who],
      );
      expect(finish.status, `${who} finished someone else's upload`).toBe(403);
    }

    await rpcOk(clients.owner, 'set_document_privacy', {
      p_document_id: state.documentId,
      p_privacy: 'family',
    });
    expect((await linkFor('member', state.v1!.versionId)).status).toBe(200);
    expect((await linkFor('viewer', state.v1!.versionId)).status).toBe(200);
    expect((await linkFor('outsider', state.v1!.versionId)).status).toBe(403);
    expect((await startUpload('viewer', state.documentId, files.pdf('viewer'))).status).toBe(403);
    expect((await linkFor('admin', state.v1!.versionId)).status).toBe(200);
  });

  it('stops new links the moment access is revoked; an issued link lasts until it expires', async () => {
    const issued = await linkFor('viewer', state.v2!.versionId);
    expect(issued.status).toBe(200);
    const issuedAt = Date.now();

    const membership = await clients.owner
      .from('family_memberships')
      .select('id')
      .eq('family_id', state.family)
      .eq('user_id', users.viewer.id)
      .eq('status', 'active')
      .single();
    await rpcOk(clients.owner, 'revoke_membership', { p_membership_id: membership.data!.id });

    // Same, still-valid access token: access is re-checked on every request.
    expect((await linkFor('viewer', state.v2!.versionId)).status).toBe(403);
    expect((await linkFor('viewer', state.v1!.versionId)).status).toBe(403);
    expect(
      (await startUpload('viewer', state.documentId, files.pdf('revoked'))).status,
      'revoked user started an upload',
    ).toBe(403);

    // Documented limitation: a link issued before revocation keeps working until expiry.
    expect((await fetch(issued.body.url as string)).status).toBe(200);
    const wait = issuedAt + (SIGNED_URL_SECONDS + 5) * 1000 - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    expect((await fetch(issued.body.url as string)).status, 'link outlived 60 s').not.toBe(200);

    await rpcOk(clients.owner, 'set_document_privacy', {
      p_document_id: state.documentId,
      p_privacy: 'private',
    });
    expect((await linkFor('member', state.v1!.versionId)).status).toBe(403);
  }, 150_000);

  it('hides an archived document from everyone but its steward', async () => {
    await rpcOk(clients.owner, 'set_document_privacy', {
      p_document_id: state.documentId,
      p_privacy: 'family',
    });
    expect((await linkFor('member', state.v2!.versionId)).status).toBe(200);

    const memberMembership = await clients.owner
      .from('family_memberships')
      .select('id')
      .eq('family_id', state.family)
      .eq('user_id', users.member.id)
      .eq('status', 'active')
      .single();
    await rpcOk(clients.owner, 'revoke_membership', {
      p_membership_id: memberMembership.data!.id,
    });
    expect((await linkFor('member', state.v2!.versionId)).status).toBe(403);
    expect(
      (await startUpload('member', state.documentId, files.pdf('removed'))).status,
      'removed member started an upload',
    ).toBe(403);

    await rpcOk(clients.owner, 'archive_document', { p_document_id: state.documentId });
    expect((await linkFor('admin', state.v2!.versionId)).status).toBe(403);
    expect((await linkFor('owner', state.v2!.versionId)).status).toBe(200);
    expect((await startUpload('owner', state.documentId, files.pdf('after archive'))).status).toBe(
      403,
    );
  });

  it('audits document activity without titles, file names, labels or paths', async () => {
    const log = await clients.owner
      .from('audit_logs')
      .select('action, metadata')
      .eq('target_id', state.documentId);
    const actions = new Set(log.data!.map((e) => e.action));
    for (const action of [
      'document.created',
      'document.version_added',
      'document.version_rejected',
      'document.downloaded',
      'document.privacy_changed',
      'document.archived',
    ]) {
      expect(actions, action).toContain(action);
    }
    const text = JSON.stringify(log.data);
    for (const secret of [
      'home insurance',
      `e2e-${run}-policy`,
      '2026 policy',
      '2027 renewal',
      state.v1!.path,
      tag,
    ]) {
      expect(text, `audit log contains "${secret}"`).not.toContain(secret);
    }
    const outsiderLog = await clients.outsider
      .from('audit_logs')
      .select('id')
      .eq('target_id', state.documentId);
    expect(outsiderLog.data).toEqual([]);
  });

  it('tags every stored object from this run with the run id', () => {
    const [row] = runRemoteSql<{ objects: number; untagged: number; documents: number }>(
      `select
         (select count(*)::int from storage.objects o
           where o.bucket_id = 'documents' and o.name like ${sqlUuid(state.family)} || '/%') as objects,
         (select count(*)::int from storage.objects o
           where o.bucket_id = 'documents' and o.name like ${sqlUuid(state.family)} || '/%'
             and coalesce(o.user_metadata->>'e2e_run', '') <> '${run}') as untagged,
         (select count(*)::int from public.documents d
           where d.family_id = ${sqlUuid(state.family)} and d.title not like 'E2E ${run} %') as documents;`,
    );
    expect(row!.untagged).toBe(0);
    expect(row!.documents).toBe(0);
    expect(row!.objects).toBeGreaterThanOrEqual(2);
  });
});
