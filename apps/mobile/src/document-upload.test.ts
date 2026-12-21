import { afterEach, describe, expect, it, vi } from 'vitest';
import { DOCUMENT_MAX_BYTES } from '@pokkisham/validation';
import { hasVaultSecrets, rememberUploadGrant } from './document-secrets';
import {
  resetUploadLocksForTests,
  uploadDocumentFile,
  type DocumentUploadDeps,
} from './document-upload';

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
  };
}

function deps(
  options: {
    assurance?: DocumentUploadDeps['assurance'];
    token?: string | null;
    fetchImpl?: typeof fetch;
    putFile?: DocumentUploadDeps['putFile'];
    startStatus?: number;
    startBody?: Record<string, unknown>;
    putStatus?: number;
    finishStatus?: number;
  } = {},
): { deps: DocumentUploadDeps; calls: string[]; uploadedUrls: string[] } {
  const calls: string[] = [];
  const uploadedUrls: string[] = [];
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
        return jsonResponse(options.finishStatus ?? 200, { versionId: VERSION, versionNumber: 1 });
      }
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch);

  return {
    calls,
    uploadedUrls,
    deps: {
      assurance: options.assurance ?? 'protected',
      accessToken: options.token === undefined ? 'user-access-token' : options.token,
      supabaseUrl: 'https://proj.supabase.co',
      publishableKey: 'publishable',
      fetchImpl,
      putFile:
        options.putFile ??
        (async (url) => {
          uploadedUrls.push(url);
          return { status: options.putStatus ?? 200 };
        }),
    },
  };
}

afterEach(() => {
  resetUploadLocksForTests();
});

describe('uploadDocumentFile', () => {
  it('starts, stores without overwrite, finishes, and returns no path or token', async () => {
    const prepared = deps();
    const result = await uploadDocumentFile(
      { documentId: DOCUMENT, filename: 'policy.pdf', sizeBytes: PDF.byteLength, headerBytes: PDF },
      prepared.deps,
    );
    expect(result).toEqual({ ok: true, versionId: VERSION, versionNumber: 1 });
    expect(JSON.stringify(result)).not.toContain(PATH);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(prepared.uploadedUrls[0]).toContain('/storage/v1/object/upload/sign/');
    expect(prepared.uploadedUrls[0]).toContain('token=');
    expect(hasVaultSecrets()).toBe(false);
  });

  it('refuses upload when the session is missing or not MFA-protected', async () => {
    const signedOut = deps({ assurance: 'signed_out', token: null });
    expect(
      await uploadDocumentFile(
        {
          documentId: DOCUMENT,
          filename: 'policy.pdf',
          sizeBytes: PDF.byteLength,
          headerBytes: PDF,
        },
        signedOut.deps,
      ),
    ).toEqual({ ok: false, message: 'You need to sign in first.' });
    expect(signedOut.calls).toEqual([]);

    const challenge = deps({ assurance: 'challenge' });
    const denied = await uploadDocumentFile(
      { documentId: DOCUMENT, filename: 'policy.pdf', sizeBytes: PDF.byteLength, headerBytes: PDF },
      challenge.deps,
    );
    expect(denied).toEqual({ ok: false, message: 'Confirm your authenticator to continue' });
    expect(challenge.calls).toEqual([]);
  });

  it('validates actual bytes and rejects HTML before reserving a version', async () => {
    const prepared = deps();
    const result = await uploadDocumentFile(
      {
        documentId: DOCUMENT,
        filename: 'policy.pdf',
        sizeBytes: HTML.byteLength,
        headerBytes: HTML,
      },
      prepared.deps,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/PDF, JPEG, PNG or HEIC/);
    expect(prepared.calls).toEqual([]);
  });

  it('rejects files over 20 MB before calling the Edge Function', async () => {
    const prepared = deps();
    const result = await uploadDocumentFile(
      {
        documentId: DOCUMENT,
        filename: 'policy.pdf',
        sizeBytes: DOCUMENT_MAX_BYTES + 1,
        headerBytes: PDF,
      },
      prepared.deps,
    );
    expect(result).toEqual({ ok: false, message: 'Files can be up to 20 MB' });
    expect(prepared.calls).toEqual([]);
  });

  it('refuses unauthorized start responses without exposing Storage details', async () => {
    const prepared = deps({
      startStatus: 403,
      startBody: { error: 'Not allowed', path: PATH, token: TOKEN },
    });
    const result = await uploadDocumentFile(
      { documentId: DOCUMENT, filename: 'policy.pdf', sizeBytes: PDF.byteLength, headerBytes: PDF },
      prepared.deps,
    );
    expect(result).toEqual({ ok: false, message: 'Not allowed' });
    expect(JSON.stringify(result)).not.toContain(PATH);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(hasVaultSecrets()).toBe(false);
  });

  it('finishes the pending version after an interrupted store and clears credentials', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/functions/v1/document-upload')) {
        const body = JSON.parse(String(init?.body)) as { action: string };
        if (body.action === 'start') return jsonResponse(200, startBody());
        return jsonResponse(422, { error: 'The file was not received. Try again.' });
      }
      throw new Error('network down');
    }) as typeof fetch;
    const prepared = deps({
      fetchImpl,
      putFile: async () => {
        throw new Error('network down');
      },
    });
    const result = await uploadDocumentFile(
      { documentId: DOCUMENT, filename: 'policy.pdf', sizeBytes: PDF.byteLength, headerBytes: PDF },
      prepared.deps,
    );
    expect(result).toEqual({ ok: false, message: 'The upload was interrupted. Try again.' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(hasVaultSecrets()).toBe(false);
  });

  it('treats a Storage conflict as overwrite prevention', async () => {
    const prepared = deps({ putStatus: 409 });
    const result = await uploadDocumentFile(
      { documentId: DOCUMENT, filename: 'policy.pdf', sizeBytes: PDF.byteLength, headerBytes: PDF },
      prepared.deps,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/overwriting/);
    expect(JSON.stringify(result)).not.toContain(PATH);
  });

  it('prevents duplicate submissions for the same document', async () => {
    let release: (() => void) | undefined;
    let putStarted = false;
    const prepared = deps({
      putFile: () =>
        new Promise((resolve) => {
          putStarted = true;
          release = () => resolve({ status: 200 });
        }),
    });
    const first = uploadDocumentFile(
      { documentId: DOCUMENT, filename: 'policy.pdf', sizeBytes: PDF.byteLength, headerBytes: PDF },
      prepared.deps,
    );
    await vi.waitFor(() => {
      expect(putStarted).toBe(true);
    });
    const second = await uploadDocumentFile(
      { documentId: DOCUMENT, filename: 'policy.pdf', sizeBytes: PDF.byteLength, headerBytes: PDF },
      prepared.deps,
    );
    expect(second).toEqual({
      ok: false,
      message: 'An upload is already in progress for this document.',
    });
    release?.();
    await expect(first).resolves.toMatchObject({ ok: true });
  });

  it('sends a new version label and dates without overwrite', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/functions/v1/document-upload')) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        bodies.push(body);
        if (body.action === 'start') {
          return jsonResponse(200, { ...startBody(), versionNumber: 2 });
        }
        return jsonResponse(200, { versionId: VERSION, versionNumber: 2 });
      }
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch;
    const prepared = deps({ fetchImpl });
    const result = await uploadDocumentFile(
      {
        documentId: DOCUMENT,
        filename: 'renewal.pdf',
        sizeBytes: PDF.byteLength,
        headerBytes: PDF,
        label: '2027 renewal',
        effectiveFrom: '2027-01-01',
        effectiveTo: '2027-12-31',
        makeCurrent: true,
      },
      prepared.deps,
    );
    expect(result).toEqual({ ok: true, versionId: VERSION, versionNumber: 2 });
    expect(bodies[0]).toMatchObject({
      action: 'start',
      label: '2027 renewal',
      effectiveFrom: '2027-01-01',
      effectiveTo: '2027-12-31',
      makeCurrent: true,
    });
    expect(hasVaultSecrets()).toBe(false);
  });

  it('clears leftover temporary credentials after authorization failure', async () => {
    rememberUploadGrant(PATH, TOKEN);
    const prepared = deps({ assurance: 'challenge' });
    await uploadDocumentFile(
      { documentId: DOCUMENT, filename: 'policy.pdf', sizeBytes: PDF.byteLength, headerBytes: PDF },
      prepared.deps,
    );
    expect(hasVaultSecrets()).toBe(false);
  });
});
