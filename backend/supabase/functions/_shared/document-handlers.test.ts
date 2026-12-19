import { describe, expect, it } from 'vitest';
import {
  handleDocumentUpload,
  handleDocumentUrl,
  type DocumentServices,
  type PendingVersion,
  type RpcResult,
} from './document-handlers.ts';
import {
  DOCUMENT_MAX_BYTES,
  SIGNED_URL_SECONDS,
  sameDocumentType,
  sha256Hex,
  sniffDocumentType,
} from './document-rules.ts';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const VERSION = '33333333-3333-4333-8333-333333333333';
const DOCUMENT = '44444444-4444-4444-8444-444444444444';
const PATH = `fam/${DOCUMENT}/${VERSION}`;

const PDF = new TextEncoder().encode('%PDF-1.7\nsynthetic test document\n');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const HTML = new TextEncoder().encode('<html><script>alert(1)</script></html>');
const heif = (brand: string) =>
  new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode(`ftyp${brand}`), 0, 0, 0, 0]);

interface Fake {
  services: DocumentServices;
  calls: { fn: string; args: Record<string, unknown>; as: 'user' | 'service' }[];
  removed: string[];
  signedFor: { path: string; expiresIn: number }[];
}

function fake(
  options: {
    user?: string | null;
    aal?: string;
    userRpc?: (fn: string) => RpcResult<unknown>;
    serviceRpc?: (fn: string) => RpcResult<unknown>;
    version?: Partial<PendingVersion> | null;
    stored?: Uint8Array | null;
  } = {},
): Fake {
  const calls: Fake['calls'] = [];
  const removed: string[] = [];
  const signedFor: Fake['signedFor'] = [];
  const services: DocumentServices = {
    verifyUser: async (token) =>
      token === 'good' || token === 'aal1'
        ? { userId: options.user ?? USER, aal: token === 'aal1' ? 'aal1' : (options.aal ?? 'aal2') }
        : null,
    userRpc: async <T>(_token: string, fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args, as: 'user' });
      return (options.userRpc?.(fn) ?? { data: null, error: null }) as RpcResult<T>;
    },
    serviceRpc: async <T>(fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args, as: 'service' });
      return (options.serviceRpc?.(fn) ?? { data: 1, error: null }) as RpcResult<T>;
    },
    pendingVersion: async () =>
      options.version === null
        ? null
        : {
            objectPath: PATH,
            declaredMimeType: 'application/pdf',
            declaredSizeBytes: PDF.byteLength,
            uploadedByUserId: USER,
            status: 'pending',
            ...options.version,
          },
    storage: {
      signedDownloadUrl: async (_bucket, path, expiresIn) => {
        signedFor.push({ path, expiresIn });
        return `https://storage.test/${path}?token=t`;
      },
      signedUploadUrl: async () => ({ token: 'upload-token' }),
      read: async () => (options.stored === undefined ? PDF : options.stored),
      remove: async (_bucket, path) => {
        removed.push(path);
      },
    },
  };
  return { services, calls, removed, signedFor };
}

function post(body: unknown, token: string | null = 'good', method = 'POST') {
  return new Request('https://fn.test', {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
}

describe('file rules', () => {
  it('recognises allowed types from their bytes, not their names', () => {
    expect(sniffDocumentType(PDF)).toBe('application/pdf');
    expect(sniffDocumentType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffDocumentType(PNG)).toBe('image/png');
    expect(sniffDocumentType(heif('heic'))).toBe('image/heic');
    expect(sniffDocumentType(heif('mif1'))).toBe('image/heif');
  });

  it('rejects anything else, including HTML, SVG, executables and empty files', () => {
    expect(sniffDocumentType(HTML)).toBeNull();
    expect(sniffDocumentType(new TextEncoder().encode('<svg xmlns="x"/>'))).toBeNull();
    expect(sniffDocumentType(new Uint8Array([0x4d, 0x5a, 0x90, 0]))).toBeNull();
    expect(sniffDocumentType(new Uint8Array())).toBeNull();
    expect(sniffDocumentType(heif('qt  '))).toBeNull();
  });

  it('treats HEIC and HEIF as the same type, and nothing else as interchangeable', () => {
    expect(sameDocumentType('image/heic', 'image/heif')).toBe(true);
    expect(sameDocumentType('application/pdf', 'image/png')).toBe(false);
  });

  it('computes SHA-256 checksums', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('document-url', () => {
  it('signs a 60-second URL only for the path the database authorized', async () => {
    const f = fake({ userRpc: () => ({ data: PATH, error: null }) });
    const res = await handleDocumentUrl(post({ versionId: VERSION }), f.services);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      url: `https://storage.test/${PATH}?token=t`,
      expiresIn: SIGNED_URL_SECONDS,
    });
    expect(SIGNED_URL_SECONDS).toBeLessThanOrEqual(60);
    expect(f.calls).toEqual([
      { fn: 'authorize_document_download', args: { p_version_id: VERSION }, as: 'user' },
    ]);
    expect(f.signedFor).toEqual([{ path: PATH, expiresIn: 60 }]);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('signs nothing when the database refuses', async () => {
    const f = fake({
      userRpc: () => ({ data: null, error: { code: '42501', message: 'Not allowed' } }),
    });
    const res = await handleDocumentUrl(post({ versionId: VERSION }), f.services);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Not allowed' });
    expect(f.signedFor).toEqual([]);
  });

  it('never leaks internal database errors', async () => {
    const f = fake({
      userRpc: () => ({
        data: null,
        error: { code: '42P01', message: 'relation x does not exist' },
      }),
    });
    const res = await handleDocumentUrl(post({ versionId: VERSION }), f.services);
    expect(await res.json()).toEqual({ error: 'Not allowed' });
  });

  it('requires a valid session, POST and a version id', async () => {
    const f = fake();
    expect((await handleDocumentUrl(post({ versionId: VERSION }, null), f.services)).status).toBe(
      401,
    );
    expect(
      (await handleDocumentUrl(post({ versionId: VERSION }, 'expired'), f.services)).status,
    ).toBe(401);
    expect((await handleDocumentUrl(post(null, 'good', 'GET'), f.services)).status).toBe(405);
    expect((await handleDocumentUrl(post({ versionId: 'x/../y' }), f.services)).status).toBe(400);
    expect((await handleDocumentUrl(post({ path: PATH }), f.services)).status).toBe(400);
    expect(f.calls).toEqual([]);
    expect(f.signedFor).toEqual([]);
  });

  it('refuses a password-only session before asking the database or signing a URL', async () => {
    const f = fake({ userRpc: () => ({ data: PATH, error: null }) });
    const res = await handleDocumentUrl(
      post({ versionId: VERSION, aal: 'aal2' }, 'aal1'),
      f.services,
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Confirm your authenticator to continue' });
    expect(f.calls).toEqual([]);
    expect(f.signedFor).toEqual([]);
  });
});

describe('document-upload: start', () => {
  const start = {
    action: 'start',
    documentId: DOCUMENT,
    mimeType: 'application/pdf',
    sizeBytes: 1234,
    fileName: 'policy.pdf',
    label: '2026–27 renewal',
    effectiveFrom: '2026-04-01',
    effectiveTo: '2027-03-31',
  };

  it('reserves the version as the user and returns a one-time token for the server-chosen path', async () => {
    const f = fake({
      userRpc: () => ({
        data: [
          {
            version_id: VERSION,
            version_number: 2,
            object_path: PATH,
            upload_expires_at: '2026-12-20T00:15:00Z',
          },
        ],
        error: null,
      }),
    });
    const res = await handleDocumentUpload(
      post({ ...start, path: 'other-family/evil' }),
      f.services,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ versionId: VERSION, versionNumber: 2, path: PATH });
    expect(f.calls[0]).toMatchObject({ fn: 'begin_document_version', as: 'user' });
    expect(f.calls[0]!.args).toMatchObject({
      p_make_current: true,
      p_version_label: '2026–27 renewal',
    });
  });

  it('passes database refusals through without issuing a token', async () => {
    const f = fake({
      userRpc: () => ({
        data: null,
        error: { code: '22023', message: 'Upload a PDF, JPEG, PNG or HEIC file' },
      }),
    });
    const res = await handleDocumentUpload(post({ ...start, mimeType: 'text/html' }), f.services);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Upload a PDF, JPEG, PNG or HEIC file' });
  });

  it('rejects malformed requests before calling the database', async () => {
    const f = fake();
    for (const bad of [
      { ...start, documentId: 'nope' },
      { ...start, sizeBytes: '1234' },
      { ...start, sizeBytes: 1.5 },
      { ...start, effectiveFrom: '01/04/2026' },
      { ...start, makeCurrent: 'yes' },
      { ...start, action: 'overwrite' },
    ]) {
      expect((await handleDocumentUpload(post(bad), f.services)).status).toBe(400);
    }
    expect(f.calls).toEqual([]);
  });

  it('refuses start for a password-only session and ignores a body assurance claim', async () => {
    const f = fake();
    const res = await handleDocumentUpload(post({ ...start, aal: 'aal2' }, 'aal1'), f.services);
    expect(res.status).toBe(403);
    expect(f.calls).toEqual([]);
  });
});

describe('document-upload: finish', () => {
  const finish = { action: 'finish', versionId: VERSION };

  it('completes a verified upload with the real type, size and checksum', async () => {
    const f = fake({ serviceRpc: () => ({ data: 2, error: null }) });
    const res = await handleDocumentUpload(post(finish), f.services);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ versionId: VERSION, versionNumber: 2 });
    expect(f.calls).toEqual([
      {
        fn: 'complete_document_version',
        as: 'service',
        args: {
          p_version_id: VERSION,
          p_actor_user_id: USER,
          p_mime_type: 'application/pdf',
          p_size_bytes: PDF.byteLength,
          p_sha256: await sha256Hex(PDF),
        },
      },
    ]);
    expect(f.removed).toEqual([]);
  });

  it('does not treat a failed pending-upload lookup as a permission refusal', async () => {
    const f = fake();
    f.services.pendingVersion = async () => {
      throw new Error('lookup failed');
    };
    const res = await handleDocumentUpload(post(finish), f.services);
    expect(res.status).toBe(502);
    expect(f.removed).toEqual([]);
  });

  it('refuses to finish someone else’s upload, or one that is not pending', async () => {
    for (const version of [{ uploadedByUserId: OTHER }, { status: 'available' }, null]) {
      const f = fake({ version });
      expect((await handleDocumentUpload(post(finish), f.services)).status).toBe(403);
      expect(f.calls).toEqual([]);
      expect(f.removed).toEqual([]);
    }
  });

  it.each([
    ['type_mismatch', { stored: HTML, version: { declaredSizeBytes: HTML.byteLength } }],
    ['type_mismatch', { stored: PNG, version: { declaredSizeBytes: PNG.byteLength } }],
    ['size_mismatch', { version: { declaredSizeBytes: PDF.byteLength + 1 } }],
    ['missing', { stored: null }],
    [
      'too_large',
      {
        stored: new Uint8Array(DOCUMENT_MAX_BYTES + 1),
        version: { declaredSizeBytes: DOCUMENT_MAX_BYTES + 1 },
      },
    ],
  ] as const)('rejects and deletes a %s file', async (reason, options) => {
    const f = fake(options);
    const res = await handleDocumentUpload(post(finish), f.services);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { reason: string }).reason).toBe(reason);
    expect(f.removed).toEqual([PATH]);
    expect(f.calls).toEqual([
      {
        fn: 'reject_document_version',
        as: 'service',
        args: { p_version_id: VERSION, p_actor_user_id: USER, p_reason: reason },
      },
    ]);
  });

  it('deletes the stored bytes when the database refuses completion', async () => {
    const f = fake({
      serviceRpc: () => ({ data: null, error: { code: '42501', message: 'Not allowed' } }),
    });
    const res = await handleDocumentUpload(post(finish), f.services);
    expect(res.status).toBe(403);
    expect(f.removed).toEqual([PATH]);
  });

  it('refuses finish for a password-only session before reading Storage', async () => {
    const f = fake();
    const res = await handleDocumentUpload(post({ ...finish, aal: 'aal2' }, 'aal1'), f.services);
    expect(res.status).toBe(403);
    expect(f.calls).toEqual([]);
    expect(f.removed).toEqual([]);
  });
});
