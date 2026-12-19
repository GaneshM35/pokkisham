/**
 * Request handlers for the document Edge Functions, kept free of Deno and
 * Supabase imports so they can be unit-tested with fakes.
 *
 * Every authorization decision is made by Postgres:
 *   - user-facing RPCs run with the caller's own session (RLS, auth.uid());
 *   - only after they succeed does the service role sign a URL, read stored
 *     bytes, or mark a verified upload complete.
 */
import {
  DOCUMENT_BUCKET,
  DOCUMENT_MAX_BYTES,
  SIGNED_URL_SECONDS,
  sameDocumentType,
  sha256Hex,
  sniffDocumentType,
} from './document-rules.ts';

export interface RpcError {
  code?: string;
  message: string;
}
export type RpcResult<T> = { data: T | null; error: RpcError | null };

export interface PendingVersion {
  objectPath: string;
  declaredMimeType: string;
  declaredSizeBytes: number;
  uploadedByUserId: string | null;
  status: string;
}

export interface VerifiedSession {
  userId: string;
  /** Assurance read from the verified access token. Missing aal is aal1. */
  aal: string;
}

export interface DocumentServices {
  /**
   * Verifies the access token with Supabase Auth. Returns null when the token
   * is invalid or expired. Assurance comes only from that verified token.
   */
  verifyUser(accessToken: string): Promise<VerifiedSession | null>;
  /** Calls a public RPC with the user's own session. */
  userRpc<T>(accessToken: string, fn: string, args: Record<string, unknown>): Promise<RpcResult<T>>;
  /** Calls a service-role-only RPC. */
  serviceRpc<T>(fn: string, args: Record<string, unknown>): Promise<RpcResult<T>>;
  pendingVersion(versionId: string): Promise<PendingVersion | null>;
  storage: {
    signedDownloadUrl(bucket: string, path: string, expiresIn: number): Promise<string | null>;
    signedUploadUrl(bucket: string, path: string): Promise<{ token: string } | null>;
    read(bucket: string, path: string): Promise<Uint8Array | null>;
    remove(bucket: string, path: string): Promise<void>;
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Messages the database raises on purpose; anything else stays generic. */
const USER_FACING_CODES = new Set(['P0001', '22023', '28000']);

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

const notAllowed = () => json(403, { error: 'Not allowed' });

function fromRpcError(error: RpcError): Response {
  if (error.code && USER_FACING_CODES.has(error.code)) return json(400, { error: error.message });
  return notAllowed();
}

async function readRequest(
  req: Request,
  services: DocumentServices,
): Promise<{ token: string; userId: string; body: Record<string, unknown> } | Response> {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const token = /^Bearer (\S+)$/.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return json(401, { error: 'Sign in first' });
  const session = await services.verifyUser(token);
  if (!session) return json(401, { error: 'Sign in first' });
  // Body fields are never trusted for assurance. A password-only session stops
  // here, before Storage or service-role RPCs.
  if (session.aal !== 'aal2') {
    return json(403, { error: 'Confirm your authenticator to continue' });
  }
  const userId = session.userId;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Invalid request' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json(400, { error: 'Invalid request' });
  }
  return { token, userId, body: body as Record<string, unknown> };
}

const uuidOrNull = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null);
const optionalText = (v: unknown, max: number) =>
  typeof v === 'string' && v.length <= max ? v : v == null ? null : undefined;
const optionalDate = (v: unknown) =>
  typeof v === 'string' && DATE.test(v) ? v : v == null ? null : undefined;

/** POST { versionId } → { url, expiresIn } valid for SIGNED_URL_SECONDS. */
export async function handleDocumentUrl(req: Request, services: DocumentServices) {
  const parsed = await readRequest(req, services);
  if (parsed instanceof Response) return parsed;
  const versionId = uuidOrNull(parsed.body.versionId);
  if (!versionId) return json(400, { error: 'Invalid request' });

  const { data: path, error } = await services.userRpc<string>(
    parsed.token,
    'authorize_document_download',
    { p_version_id: versionId },
  );
  if (error || !path) return error ? fromRpcError(error) : notAllowed();

  const url = await services.storage.signedDownloadUrl(DOCUMENT_BUCKET, path, SIGNED_URL_SECONDS);
  if (!url) return json(502, { error: 'Could not prepare the download. Try again.' });
  return json(200, { url, expiresIn: SIGNED_URL_SECONDS });
}

type BeginRow = {
  version_id: string;
  version_number: number;
  object_path: string;
  upload_expires_at: string;
};

/**
 * POST { action: 'start', documentId, mimeType, sizeBytes, ... } → a one-time
 * upload token for a server-chosen path.
 * POST { action: 'finish', versionId } → reads the stored bytes, checks type,
 * size and checksum, then completes or rejects the version.
 */
export async function handleDocumentUpload(req: Request, services: DocumentServices) {
  const parsed = await readRequest(req, services);
  if (parsed instanceof Response) return parsed;
  const { body } = parsed;
  if (body.action === 'start') return startUpload(parsed.token, body, services);
  if (body.action === 'finish') return finishUpload(parsed.userId, body, services);
  return json(400, { error: 'Invalid request' });
}

async function startUpload(
  token: string,
  body: Record<string, unknown>,
  services: DocumentServices,
): Promise<Response> {
  const documentId = uuidOrNull(body.documentId);
  const fileName = optionalText(body.fileName, 500);
  const label = optionalText(body.label, 200);
  const from = optionalDate(body.effectiveFrom);
  const to = optionalDate(body.effectiveTo);
  if (
    !documentId ||
    typeof body.mimeType !== 'string' ||
    typeof body.sizeBytes !== 'number' ||
    !Number.isSafeInteger(body.sizeBytes) ||
    fileName === undefined ||
    label === undefined ||
    from === undefined ||
    to === undefined ||
    (body.makeCurrent !== undefined && typeof body.makeCurrent !== 'boolean')
  ) {
    return json(400, { error: 'Invalid request' });
  }

  const { data, error } = await services.userRpc<BeginRow[]>(token, 'begin_document_version', {
    p_document_id: documentId,
    p_declared_mime_type: body.mimeType,
    p_declared_size_bytes: body.sizeBytes,
    p_original_filename: fileName,
    p_version_label: label,
    p_effective_from: from,
    p_effective_to: to,
    p_make_current: body.makeCurrent ?? true,
  });
  const row = data?.[0];
  if (error || !row) return error ? fromRpcError(error) : notAllowed();

  const signed = await services.storage.signedUploadUrl(DOCUMENT_BUCKET, row.object_path);
  if (!signed) return json(502, { error: 'Could not prepare the upload. Try again.' });
  return json(200, {
    versionId: row.version_id,
    versionNumber: row.version_number,
    bucket: DOCUMENT_BUCKET,
    path: row.object_path,
    token: signed.token,
    expiresAt: row.upload_expires_at,
  });
}

type RejectReason = 'type_mismatch' | 'too_large' | 'size_mismatch' | 'missing';

const REJECTION_MESSAGES: Record<RejectReason, string> = {
  type_mismatch: 'The file is not the type it claims to be. Upload a PDF, JPEG, PNG or HEIC file.',
  too_large: 'Files can be up to 20 MB.',
  size_mismatch: 'The upload was incomplete. Try again.',
  missing: 'The file was not received. Try again.',
};

async function finishUpload(
  userId: string,
  body: Record<string, unknown>,
  services: DocumentServices,
): Promise<Response> {
  const versionId = uuidOrNull(body.versionId);
  if (!versionId) return json(400, { error: 'Invalid request' });

  let version: PendingVersion | null;
  try {
    version = await services.pendingVersion(versionId);
  } catch {
    return json(502, { error: 'Could not check the upload. Try again.' });
  }
  if (!version || version.status !== 'pending' || version.uploadedByUserId !== userId) {
    return notAllowed();
  }

  const reject = async (reason: RejectReason) => {
    await services.storage.remove(DOCUMENT_BUCKET, version.objectPath);
    await services.serviceRpc('reject_document_version', {
      p_version_id: versionId,
      p_actor_user_id: userId,
      p_reason: reason,
    });
    return json(422, { error: REJECTION_MESSAGES[reason], reason });
  };

  const bytes = await services.storage.read(DOCUMENT_BUCKET, version.objectPath);
  if (!bytes) return reject('missing');
  if (bytes.byteLength > DOCUMENT_MAX_BYTES) return reject('too_large');
  if (bytes.byteLength !== version.declaredSizeBytes) return reject('size_mismatch');
  const actual = sniffDocumentType(bytes);
  if (!actual || !sameDocumentType(version.declaredMimeType, actual))
    return reject('type_mismatch');

  const { data: versionNumber, error } = await services.serviceRpc<number>(
    'complete_document_version',
    {
      p_version_id: versionId,
      p_actor_user_id: userId,
      p_mime_type: actual,
      p_size_bytes: bytes.byteLength,
      p_sha256: await sha256Hex(bytes),
    },
  );
  if (error) {
    // Access lost or upload expired: the stored bytes must not linger.
    await services.storage.remove(DOCUMENT_BUCKET, version.objectPath);
    return fromRpcError(error);
  }
  return json(200, { versionId, versionNumber });
}
