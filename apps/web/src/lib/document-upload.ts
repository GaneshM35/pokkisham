import type { AssuranceState } from './assurance';
import { DOCUMENT_MAX_BYTES, sniffDocumentType } from './document-bytes';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/i;
const CACHE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
} as const;

export interface DocumentUploadInput {
  documentId: string;
  filename: string;
  bytes: Uint8Array;
  label?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  makeCurrent?: boolean;
}

export interface DocumentUploadDeps {
  assurance: AssuranceState;
  accessToken: string | null;
  supabaseUrl: string;
  publishableKey: string;
  fetchImpl?: typeof fetch;
}

interface StartGrant {
  versionId: string;
  versionNumber: number;
  bucket: string;
  path: string;
  token: string;
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...CACHE_HEADERS,
    },
  });
}

function leaksSecret(value: string): boolean {
  return /object\/sign|upload\/sign|token=|\/storage\/v1\//i.test(value);
}

function publicError(status: number, error: string): Response {
  const response = json(status, { error });
  for (const [, value] of response.headers) {
    if (leaksSecret(value)) return json(502, { error: 'Could not finish the upload. Try again.' });
  }
  return response;
}

async function callUploadFunction(
  deps: DocumentUploadDeps,
  body: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const response = await fetchImpl(`${deps.supabaseUrl}/functions/v1/document-upload`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${deps.accessToken}`,
      apikey: deps.publishableKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await response.json()) as Record<string, unknown>;
  } catch {
    parsed = {};
  }
  return { status: response.status, body: parsed };
}

function startGrant(body: Record<string, unknown>, documentId: string): StartGrant | null {
  const versionId = typeof body.versionId === 'string' ? body.versionId : '';
  const path = typeof body.path === 'string' ? body.path : '';
  const token = typeof body.token === 'string' ? body.token : '';
  const bucket = typeof body.bucket === 'string' ? body.bucket : '';
  const versionNumber = typeof body.versionNumber === 'number' ? body.versionNumber : NaN;
  if (
    !UUID.test(versionId) ||
    !OBJECT_PATH.test(path) ||
    !path.endsWith(`/${documentId}/${versionId}`) ||
    !token ||
    bucket !== 'documents' ||
    !Number.isInteger(versionNumber)
  ) {
    return null;
  }
  return { versionId, versionNumber, bucket, path, token };
}

function signedUploadUrl(supabaseUrl: string, path: string, token: string): string | null {
  try {
    const base = new URL(supabaseUrl);
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const url = new URL(`/storage/v1/object/upload/sign/documents/${encoded}`, base);
    url.searchParams.set('token', token);
    if (url.host !== base.host) return null;
    if (base.protocol === 'https:' && url.protocol !== 'https:') return null;
    if (
      base.protocol !== 'https:' &&
      base.hostname !== '127.0.0.1' &&
      base.hostname !== 'localhost'
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

async function finishUpload(deps: DocumentUploadDeps, versionId: string) {
  return callUploadFunction(deps, { action: 'finish', versionId });
}

/**
 * Same-origin upload proxy. The browser never sees the Storage path, upload
 * token or signed URL. Authorization stays with document-upload and Postgres.
 */
export async function proxyDocumentUpload(
  input: DocumentUploadInput,
  deps: DocumentUploadDeps,
): Promise<Response> {
  if (deps.assurance === 'signed_out' || !deps.accessToken) {
    return publicError(401, 'Sign in first');
  }
  if (deps.assurance !== 'protected') {
    return publicError(403, 'Confirm your authenticator to continue');
  }
  if (!UUID.test(input.documentId)) return publicError(400, 'Invalid request');
  if (input.bytes.byteLength < 1) return publicError(400, 'Choose a file to upload');
  if (input.bytes.byteLength > DOCUMENT_MAX_BYTES) {
    return publicError(400, 'Files can be up to 20 MB');
  }

  const mimeType = sniffDocumentType(input.bytes);
  if (!mimeType) {
    return publicError(400, 'Upload a PDF, JPEG, PNG or HEIC file');
  }

  let started: StartGrant | null = null;
  try {
    const start = await callUploadFunction(deps, {
      action: 'start',
      documentId: input.documentId,
      mimeType,
      sizeBytes: input.bytes.byteLength,
      fileName: input.filename.slice(0, 200),
      label: input.label ?? null,
      effectiveFrom: input.effectiveFrom ?? null,
      effectiveTo: input.effectiveTo ?? null,
      makeCurrent: input.makeCurrent ?? true,
    });
    if (start.status === 401) return publicError(401, 'Sign in first');
    if (start.status === 403) {
      const message =
        typeof start.body.error === 'string' &&
        start.body.error === 'Confirm your authenticator to continue'
          ? start.body.error
          : 'Not allowed';
      return publicError(403, message);
    }
    if (start.status !== 200) {
      const message =
        typeof start.body.error === 'string' ? start.body.error : 'Could not start the upload.';
      return publicError(start.status === 400 ? 400 : 403, message);
    }

    started = startGrant(start.body, input.documentId);
    if (!started) return publicError(502, 'Could not prepare the upload. Try again.');

    const uploadUrl = signedUploadUrl(deps.supabaseUrl, started.path, started.token);
    if (!uploadUrl) {
      await finishUpload(deps, started.versionId);
      return publicError(502, 'Could not prepare the upload. Try again.');
    }

    const fetchImpl = deps.fetchImpl ?? fetch;
    let stored: Response;
    try {
      stored = await fetchImpl(uploadUrl, {
        method: 'PUT',
        headers: {
          'content-type': mimeType,
          'x-upsert': 'false',
        },
        body: new Blob([Uint8Array.from(input.bytes)], { type: mimeType }),
        cache: 'no-store',
        redirect: 'error',
      });
    } catch {
      await finishUpload(deps, started.versionId);
      return publicError(502, 'The upload was interrupted. Try again.');
    }

    if (!stored.ok) {
      await finishUpload(deps, started.versionId);
      return publicError(
        stored.status === 409 ? 409 : 502,
        stored.status === 409
          ? 'This file could not be stored without overwriting another version.'
          : 'Could not store the file. Try again.',
      );
    }

    const finished = await finishUpload(deps, started.versionId);
    if (finished.status !== 200) {
      const message =
        typeof finished.body.error === 'string'
          ? finished.body.error
          : 'Could not finish the upload. Try again.';
      return publicError(finished.status === 422 ? 422 : 502, message);
    }

    const versionId =
      typeof finished.body.versionId === 'string' ? finished.body.versionId : started.versionId;
    const versionNumber =
      typeof finished.body.versionNumber === 'number'
        ? finished.body.versionNumber
        : started.versionNumber;
    return json(200, { versionId, versionNumber });
  } catch {
    if (started) {
      try {
        await finishUpload(deps, started.versionId);
      } catch {
        // Pending versions expire; do not leak cleanup failures.
      }
    }
    return publicError(502, 'Could not finish the upload. Try again.');
  }
}
