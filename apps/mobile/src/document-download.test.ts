import { describe, expect, it, vi } from 'vitest';
import { vaultCacheUris } from './document-cache';
import { downloadDocumentVersion, type DocumentDownloadDeps } from './document-download';
import { hasVaultSecrets } from './document-secrets';

const VERSION = '33333333-3333-4333-8333-333333333333';
const PATH = 'fam/doc/33333333-3333-4333-8333-333333333333';
const SIGNED = `https://proj.supabase.co/storage/v1/object/sign/documents/${PATH}?token=super-secret`;

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function deps(
  options: {
    assurance?: DocumentDownloadDeps['assurance'];
    token?: string | null;
    meta?: Awaited<ReturnType<DocumentDownloadDeps['readVersion']>>;
    urlStatus?: number;
    urlBody?: unknown;
    fetchImpl?: typeof fetch;
    saveFile?: DocumentDownloadDeps['saveFile'];
  } = {},
): DocumentDownloadDeps {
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
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch);

  return {
    assurance: options.assurance ?? 'protected',
    accessToken: options.token === undefined ? 'user-access-token' : options.token,
    supabaseUrl: 'https://proj.supabase.co',
    publishableKey: 'publishable',
    cacheDirectory: 'file:///cache/pokkisham-vault',
    fetchImpl,
    readVersion: async () =>
      options.meta === undefined
        ? { mimeType: 'application/pdf', originalFilename: 'policy.pdf', status: 'available' }
        : options.meta,
    saveFile: options.saveFile ?? (async () => undefined),
  };
}

describe('downloadDocumentVersion', () => {
  it('downloads an authorized file to a local cache URI and discards the signed URL', async () => {
    const saved: string[] = [];
    const result = await downloadDocumentVersion(
      VERSION,
      deps({
        saveFile: async (url, destination) => {
          saved.push(url, destination);
        },
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.localUri).toBe(`file:///cache/pokkisham-vault/${VERSION}.pdf`);
      expect(JSON.stringify(result)).not.toContain(SIGNED);
      expect(JSON.stringify(result)).not.toContain(PATH);
      expect(JSON.stringify(result)).not.toContain('token=');
    }
    expect(saved[0]).toBe(SIGNED);
    expect(hasVaultSecrets()).toBe(false);
    expect(vaultCacheUris()).toContain(`file:///cache/pokkisham-vault/${VERSION}.pdf`);
  });

  it('enforces MFA and invalid sessions before requesting a download URL', async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const challenge = await downloadDocumentVersion(
      VERSION,
      deps({ assurance: 'challenge', fetchImpl }),
    );
    expect(challenge).toEqual({ ok: false, message: 'Confirm your authenticator to continue' });
    expect(fetchImpl).not.toHaveBeenCalled();

    const signedOut = await downloadDocumentVersion(
      VERSION,
      deps({ assurance: 'signed_out', token: null, fetchImpl }),
    );
    expect(signedOut).toEqual({ ok: false, message: 'You need to sign in first.' });
  });

  it('hides versions the caller cannot read and does not leak a signed URL', async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const hidden = await downloadDocumentVersion(VERSION, deps({ meta: null, fetchImpl }));
    expect(hidden).toEqual({ ok: false, message: 'Not allowed' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('treats revoked access as not allowed and clears temporary credentials', async () => {
    const result = await downloadDocumentVersion(
      VERSION,
      deps({ urlStatus: 403, urlBody: { error: 'Not allowed', url: SIGNED } }),
    );
    expect(result).toEqual({ ok: false, message: 'Not allowed' });
    expect(JSON.stringify(result)).not.toContain(SIGNED);
    expect(hasVaultSecrets()).toBe(false);
  });

  it('downloads a historical version by id and still discards the signed URL', async () => {
    const historical = '66666666-6666-4666-8666-666666666666';
    const result = await downloadDocumentVersion(historical, deps());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.localUri).toContain(historical);
      expect(JSON.stringify(result)).not.toContain(SIGNED);
    }
    expect(hasVaultSecrets()).toBe(false);
  });

  it('rejects signed URLs that are not on the configured Supabase host', async () => {
    const result = await downloadDocumentVersion(
      VERSION,
      deps({ urlBody: { url: 'https://evil.example/storage/v1/object/sign/documents/x?token=1' } }),
    );
    expect(result).toEqual({ ok: false, message: 'Could not prepare the download. Try again.' });
    expect(hasVaultSecrets()).toBe(false);
  });
});
