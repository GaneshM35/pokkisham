import { describe, expect, it, vi } from 'vitest';
import { buildContentSecurityPolicy } from './csp';
import {
  DOCUMENT_FILE_CACHE_HEADERS,
  documentFilePath,
  sanitizeDownloadFilename,
  streamAuthorizedDocument,
  type DocumentFileDeps,
} from './document-file';

const VERSION = '33333333-3333-4333-8333-333333333333';
const PATH = 'fam/doc/33333333-3333-4333-8333-333333333333';
const SIGNED = `https://proj.supabase.co/storage/v1/object/sign/documents/${PATH}?token=super-secret`;
const PDF = new TextEncoder().encode('%PDF-1.7 synthetic\n');

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function deps(
  options: {
    assurance?: DocumentFileDeps['assurance'];
    token?: string | null;
    meta?: Awaited<ReturnType<DocumentFileDeps['readVersion']>>;
    urlStatus?: number;
    urlBody?: unknown;
    fileStatus?: number;
    fileBody?: BodyInit | null;
    fetchImpl?: typeof fetch;
  } = {},
): DocumentFileDeps {
  const fetchImpl =
    options.fetchImpl ??
    (vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/functions/v1/document-url')) {
        return jsonResponse(
          options.urlStatus ?? 200,
          options.urlBody ?? { url: SIGNED, expiresIn: 60 },
        );
      }
      if (url === SIGNED) {
        if (options.fileStatus && options.fileStatus !== 200) {
          return new Response('expired', { status: options.fileStatus });
        }
        return new Response(options.fileBody === undefined ? PDF : options.fileBody, {
          status: 200,
          headers: { 'content-type': 'application/pdf', 'content-length': String(PDF.byteLength) },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch);

  return {
    assurance: options.assurance ?? 'protected',
    accessToken: options.token === undefined ? 'user-access-token' : options.token,
    supabaseUrl: 'https://proj.supabase.co',
    publishableKey: 'publishable',
    readVersion: async () =>
      options.meta === undefined
        ? { mimeType: 'application/pdf', originalFilename: 'policy.pdf', status: 'available' }
        : options.meta,
    fetchImpl,
  };
}

async function headerDump(response: Response): Promise<string> {
  return [...response.headers.entries()].map(([k, v]) => `${k}:${v}`).join('\n');
}

describe('streamAuthorizedDocument', () => {
  it('streams an authorized file with download headers and no-store caching', async () => {
    const response = await streamAuthorizedDocument(VERSION, deps());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toContain(
      'attachment; filename="policy.pdf"',
    );
    expect(response.headers.get('cache-control')).toBe(
      DOCUMENT_FILE_CACHE_HEADERS['Cache-Control'],
    );
    expect(response.headers.get('pragma')).toBe('no-cache');
    expect(await response.text()).toBe('%PDF-1.7 synthetic\n');
  });

  it('refuses download authorization failures without exposing a signed URL', async () => {
    const response = await streamAuthorizedDocument(
      VERSION,
      deps({ urlStatus: 403, urlBody: { error: 'Not allowed' } }),
    );
    expect(response.status).toBe(403);
    const text = await response.text();
    expect(text).toBe(JSON.stringify({ error: 'Not allowed' }));
    expect(text).not.toContain(SIGNED);
    expect(text).not.toContain(PATH);
    expect(await headerDump(response)).not.toMatch(/storage\/v1|token=|object\/sign/);
  });

  it('hides versions the caller cannot read through RLS', async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const response = await streamAuthorizedDocument(VERSION, deps({ meta: null, fetchImpl }));
    expect(response.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await response.text()).toBe(JSON.stringify({ error: 'Not allowed' }));
  });

  it('enforces MFA before requesting a download URL', async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const challenge = await streamAuthorizedDocument(
      VERSION,
      deps({ assurance: 'challenge', fetchImpl }),
    );
    expect(challenge.status).toBe(403);
    expect(await challenge.text()).toMatch(/authenticator/);
    expect(fetchImpl).not.toHaveBeenCalled();

    const signedOut = await streamAuthorizedDocument(
      VERSION,
      deps({ assurance: 'signed_out', token: null, fetchImpl }),
    );
    expect(signedOut.status).toBe(401);
  });

  it('never returns the signed Storage URL or object path to the caller', async () => {
    const response = await streamAuthorizedDocument(VERSION, deps());
    const body = await response.clone().text();
    const headers = await headerDump(response);
    expect(body).not.toContain('https://');
    expect(body).not.toContain(PATH);
    expect(body).not.toContain('token=');
    expect(headers).not.toContain(SIGNED);
    expect(headers).not.toContain(PATH);
    expect(headers).not.toMatch(/storage\/v1|object\/sign|token=/);
    expect(response.headers.get('location')).toBeNull();
  });

  it('handles expired signed URLs and storage failures safely', async () => {
    const expired = await streamAuthorizedDocument(VERSION, deps({ fileStatus: 400 }));
    expect(expired.status).toBe(502);
    expect(await expired.text()).toBe(
      JSON.stringify({ error: 'Could not download the file. Try again.' }),
    );
    expect(await headerDump(expired)).not.toContain(SIGNED);

    const missingBody = await streamAuthorizedDocument(VERSION, deps({ fileBody: null }));
    expect(missingBody.status).toBe(502);

    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/functions/v1/document-url')) {
        return jsonResponse(200, { url: SIGNED, expiresIn: 60 });
      }
      throw new Error('network down');
    }) as typeof fetch;
    const failed = await streamAuthorizedDocument(VERSION, deps({ fetchImpl }));
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain('network down');
  });

  it('sets cache-control on error responses as well as successful streams', async () => {
    const denied = await streamAuthorizedDocument(VERSION, deps({ meta: null }));
    expect(denied.headers.get('cache-control')).toBe('private, no-store, max-age=0');
    const ok = await streamAuthorizedDocument(VERSION, deps());
    expect(ok.headers.get('cache-control')).toBe('private, no-store, max-age=0');
  });
});

describe('download CSP compatibility', () => {
  it('keeps browser connections on this origin and uses a same-origin file path', () => {
    const csp = buildContentSecurityPolicy('abc123', false);
    expect(csp).toContain(`connect-src 'self'`);
    expect(csp).toContain(`img-src 'self' blob: data:`);
    expect(csp).not.toMatch(/supabase\.co|storage\/v1/);
    expect(documentFilePath(VERSION)).toBe(`/api/documents/versions/${VERSION}/file`);
    expect(documentFilePath(VERSION).startsWith('/')).toBe(true);
  });

  it('sanitizes download names without putting paths in the filename', () => {
    expect(sanitizeDownloadFilename('../../etc/passwd', 'application/pdf')).toBe(
      '.._.._etc_passwd',
    );
    expect(sanitizeDownloadFilename(null, 'application/pdf')).toBe('document.pdf');
  });
});
