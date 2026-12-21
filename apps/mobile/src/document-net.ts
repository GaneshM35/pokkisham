const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export function allowedSupabaseUrl(url: string, supabaseUrl: string): boolean {
  try {
    const target = new URL(url);
    const base = new URL(supabaseUrl);
    if (target.host !== base.host) return false;
    if (base.protocol === 'https:') return target.protocol === 'https:';
    return (
      target.protocol === base.protocol &&
      (base.hostname === '127.0.0.1' || base.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

export function leaksStorageSecret(value: string): boolean {
  return /object\/sign|upload\/sign|token=|\/storage\/v1\//i.test(value);
}

export function parseStartGrant(
  body: Record<string, unknown>,
  documentId: string,
): { versionId: string; versionNumber: number; path: string; token: string } | null {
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
  return { versionId, versionNumber, path, token };
}

export function signedUploadUrl(supabaseUrl: string, path: string, token: string): string | null {
  try {
    const base = new URL(supabaseUrl);
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const url = new URL(`/storage/v1/object/upload/sign/documents/${encoded}`, base);
    url.searchParams.set('token', token);
    if (!allowedSupabaseUrl(url.toString(), supabaseUrl)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function publicVaultError(status: number, body: unknown, fallback: string): string {
  if (status === 401) return 'You need to sign in first.';
  if (status === 403) {
    const message =
      body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : '';
    return message === 'Confirm your authenticator to continue' ? message : 'Not allowed';
  }
  if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
    const message = body.error;
    if (!leaksStorageSecret(message)) return message;
  }
  return fallback;
}
