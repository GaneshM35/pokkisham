import type { AssuranceState } from './assurance';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
]);

export const DOCUMENT_FILE_CACHE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  Pragma: 'no-cache',
  'X-Content-Type-Options': 'nosniff',
} as const;

export interface DocumentFileMeta {
  mimeType: string | null;
  originalFilename: string | null;
  status: string;
}

export interface DocumentFileDeps {
  assurance: AssuranceState;
  accessToken: string | null;
  supabaseUrl: string;
  publishableKey: string;
  readVersion(versionId: string): Promise<DocumentFileMeta | null>;
  fetchImpl?: typeof fetch;
}

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...DOCUMENT_FILE_CACHE_HEADERS,
    },
  });
}

export function documentFilePath(versionId: string): string {
  return `/api/documents/versions/${versionId}/file`;
}

export function sanitizeDownloadFilename(name: string | null, mimeType: string): string {
  const fallback =
    mimeType === 'application/pdf'
      ? 'document.pdf'
      : mimeType === 'image/png'
        ? 'document.png'
        : mimeType === 'image/jpeg'
          ? 'document.jpg'
          : 'document';
  const cleaned = (name ?? '')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/[\r\n\0]/g, '')
    .trim();
  return cleaned || fallback;
}

function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function allowedSignedUrl(url: string, supabaseUrl: string): boolean {
  try {
    const signed = new URL(url);
    const base = new URL(supabaseUrl);
    if (signed.host !== base.host) return false;
    if (base.protocol === 'https:') return signed.protocol === 'https:';
    return (
      signed.protocol === base.protocol &&
      (base.hostname === '127.0.0.1' || base.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

function leaksSecret(value: string): boolean {
  return /object\/sign|token=|\/storage\/v1\//i.test(value);
}

async function requestAuthorizedDownloadUrl(
  deps: DocumentFileDeps,
  versionId: string,
): Promise<{ url: string } | Response> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const response = await fetchImpl(`${deps.supabaseUrl}/functions/v1/document-url`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${deps.accessToken}`,
      apikey: deps.publishableKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ versionId }),
    cache: 'no-store',
  });

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (response.status === 401) return jsonError(401, 'Sign in first');
  if (response.status === 403) {
    const message =
      body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : 'Not allowed';
    return jsonError(
      403,
      message === 'Confirm your authenticator to continue' ? message : 'Not allowed',
    );
  }
  if (
    !response.ok ||
    !body ||
    typeof body !== 'object' ||
    !('url' in body) ||
    typeof body.url !== 'string'
  ) {
    return jsonError(502, 'Could not prepare the download. Try again.');
  }
  if (!allowedSignedUrl(body.url, deps.supabaseUrl)) {
    return jsonError(502, 'Could not prepare the download. Try again.');
  }
  return { url: body.url };
}

/**
 * Streams a document version through this origin. The signed Storage URL stays
 * on the server: it is never copied into the response body, headers or logs.
 */
export async function streamAuthorizedDocument(
  versionId: string,
  deps: DocumentFileDeps,
  options: { inline?: boolean } = {},
): Promise<Response> {
  if (!UUID.test(versionId)) return jsonError(400, 'Invalid request');
  if (deps.assurance === 'signed_out' || !deps.accessToken) return jsonError(401, 'Sign in first');
  if (deps.assurance !== 'protected') {
    return jsonError(403, 'Confirm your authenticator to continue');
  }

  const meta = await deps.readVersion(versionId);
  if (!meta || meta.status !== 'available' || !meta.mimeType || !ALLOWED_MIME.has(meta.mimeType)) {
    return jsonError(403, 'Not allowed');
  }

  const authorized = await requestAuthorizedDownloadUrl(deps, versionId);
  if (authorized instanceof Response) return authorized;

  const fetchImpl = deps.fetchImpl ?? fetch;
  let upstream: Response;
  try {
    upstream = await fetchImpl(authorized.url, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
    });
  } catch {
    return jsonError(502, 'Could not download the file. Try again.');
  }
  if (!upstream.ok || !upstream.body) {
    return jsonError(502, 'Could not download the file. Try again.');
  }

  const filename = sanitizeDownloadFilename(meta.originalFilename, meta.mimeType);
  const inline =
    options.inline === true && (meta.mimeType === 'image/jpeg' || meta.mimeType === 'image/png');
  const headers = new Headers({
    'Content-Type': meta.mimeType,
    'Content-Disposition': inline
      ? contentDisposition(filename).replace(/^attachment/, 'inline')
      : contentDisposition(filename),
    ...DOCUMENT_FILE_CACHE_HEADERS,
  });
  if (upstream.headers.get('content-length')) {
    headers.set('Content-Length', upstream.headers.get('content-length')!);
  }

  const response = new Response(upstream.body, { status: 200, headers });
  for (const [key, value] of response.headers) {
    if (leaksSecret(value) || leaksSecret(key)) {
      return jsonError(502, 'Could not download the file. Try again.');
    }
  }
  return response;
}
