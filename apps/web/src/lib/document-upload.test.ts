import { describe, expect, it, vi } from 'vitest';
import { buildContentSecurityPolicy } from './csp';
import { proxyDocumentUpload, type DocumentUploadDeps } from './document-upload';

const DOCUMENT = '44444444-4444-4444-8444-444444444444';
const VERSION = '33333333-3333-4333-8333-333333333333';
const FAMILY = '55555555-5555-4555-8555-555555555555';
const PATH = `${FAMILY}/${DOCUMENT}/${VERSION}`;
const TOKEN = 'upload-secret-token';
const PDF = new TextEncoder().encode('%PDF-1.7 synthetic upload\n');
const HTML = new TextEncoder().encode('<html>not a document</html>');

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function startBody() {
  return {
    versionId: VERSION,
    versionNumber: 1,
    bucket: 'documents',
    path: PATH,
    token: TOKEN,
    expiresAt: '2026-12-21T00:00:00Z',
  };
}

function deps(
  options: {
    assurance?: DocumentUploadDeps['assurance'];
    token?: string | null;
    fetchImpl?: typeof fetch;
    startStatus?: number;
    startBody?: Record<string, unknown>;
    putStatus?: number;
    finishStatus?: number;
    finishBody?: Record<string, unknown>;
  } = {},
): { deps: DocumentUploadDeps; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl =
    options.fetchImpl ??
    (vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url.split('?')[0]}`);
      if (url.endsWith('/functions/v1/document-upload')) {
        const body = JSON.parse(String(init?.body)) as { action: string };
        if (body.action === 'start') {
          return jsonResponse(options.startStatus ?? 200, options.startBody ?? startBody());
        }
        return jsonResponse(
          options.finishStatus ?? 200,
          options.finishBody ?? { versionId: VERSION, versionNumber: 1 },
        );
      }
      if (url.includes('/storage/v1/object/upload/sign/')) {
        expect(init?.headers).toMatchObject({ 'x-upsert': 'false' });
        return new Response(null, { status: options.putStatus ?? 200 });
      }
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch);

  return {
    calls,
    deps: {
      assurance: options.assurance ?? 'protected',
      accessToken: options.token === undefined ? 'user-access-token' : options.token,
      supabaseUrl: 'https://proj.supabase.co',
      publishableKey: 'publishable',
      fetchImpl,
    },
  };
}

async function upload(
  bytes: Uint8Array = PDF,
  extra: Partial<DocumentUploadDeps> & { documentId?: string } = {},
  setup: Parameters<typeof deps>[0] = {},
) {
  const prepared = deps(setup);
  const response = await proxyDocumentUpload(
    {
      documentId: extra.documentId ?? DOCUMENT,
      filename: 'policy.pdf',
      bytes,
    },
    { ...prepared.deps, ...extra },
  );
  return { response, calls: prepared.calls };
}

describe('proxyDocumentUpload', () => {
  it('starts, stores without overwrite, finishes, and returns no path or token', async () => {
    const { response } = await upload();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ versionId: VERSION, versionNumber: 1 });
    expect(JSON.stringify(body)).not.toContain(PATH);
    expect(JSON.stringify(body)).not.toContain(TOKEN);
    expect(response.headers.get('cache-control')).toBe('private, no-store, max-age=0');
  });

  it('refuses upload when the session is missing or not MFA-protected', async () => {
    const signedOut = await upload(PDF, {}, { assurance: 'signed_out', token: null });
    expect(signedOut.response.status).toBe(401);
    expect(signedOut.calls).toEqual([]);

    const challenge = await upload(PDF, {}, { assurance: 'challenge' });
    expect(challenge.response.status).toBe(403);
    expect(await challenge.response.text()).toMatch(/authenticator/);
    expect(challenge.calls).toEqual([]);
  });

  it('validates actual bytes and rejects HTML before reserving a version', async () => {
    const { response, calls } = await upload(HTML);
    expect(response.status).toBe(400);
    expect(await response.text()).toMatch(/PDF, JPEG, PNG or HEIC/);
    expect(calls).toEqual([]);
  });

  it('rejects files over 20 MB before calling the Edge Function', async () => {
    const huge = new Uint8Array(20 * 1024 * 1024 + 1);
    huge.set(PDF);
    const { response, calls } = await upload(huge);
    expect(response.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('does not honour a caller-supplied storage path', async () => {
    const { response } = await upload(PDF, { documentId: `${DOCUMENT}/../${PATH}` });
    expect(response.status).toBe(400);
  });

  it('refuses unauthorized start responses without exposing Storage details', async () => {
    const { response } = await upload(
      PDF,
      {},
      { startStatus: 403, startBody: { error: 'Not allowed', path: PATH, token: TOKEN } },
    );
    expect(response.status).toBe(403);
    const text = await response.text();
    expect(text).not.toContain(PATH);
    expect(text).not.toContain(TOKEN);
  });

  it('finishes the pending version after an interrupted store', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/functions/v1/document-upload')) {
        const body = JSON.parse(String(init?.body)) as { action: string };
        if (body.action === 'start') return jsonResponse(200, startBody());
        return jsonResponse(422, { error: 'The file was not received. Try again.' });
      }
      throw new Error('network down');
    }) as typeof fetch;
    const { response } = await upload(PDF, { fetchImpl });
    expect(response.status).toBe(502);
    expect(await response.text()).toMatch(/interrupted/);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('treats a Storage conflict as overwrite prevention and still finishes cleanup', async () => {
    const { response, calls } = await upload(PDF, {}, { putStatus: 409 });
    expect(response.status).toBe(409);
    expect(calls.some((call) => call.includes('document-upload'))).toBe(true);
    expect(await response.text()).not.toContain(PATH);
  });
});

describe('upload CSP compatibility', () => {
  it('keeps browser uploads on this origin', () => {
    const csp = buildContentSecurityPolicy('abc123', false);
    expect(csp).toContain(`connect-src 'self'`);
    expect(csp).toContain(`form-action 'self'`);
    expect(csp).not.toContain('supabase');
  });
});
