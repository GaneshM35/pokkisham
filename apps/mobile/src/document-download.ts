import { DOCUMENT_MIME_TYPES } from '@pokkisham/validation';
import type { AssuranceState } from './assurance';
import { allowedSupabaseUrl, isUuid, publicVaultError } from './document-net';
import { rememberVaultCacheUri, vaultCacheName } from './document-cache';
import { clearVaultSecrets, rememberSignedUrl } from './document-secrets';

const ALLOWED_MIME = new Set<string>(DOCUMENT_MIME_TYPES);

export interface DocumentDownloadMeta {
  mimeType: string | null;
  originalFilename: string | null;
  status: string;
}

export interface DocumentDownloadDeps {
  assurance: AssuranceState;
  accessToken: string | null;
  supabaseUrl: string;
  publishableKey: string;
  cacheDirectory: string;
  fetchImpl?: typeof fetch;
  readVersion(versionId: string): Promise<DocumentDownloadMeta | null>;
  saveFile(url: string, destinationUri: string): Promise<void>;
}

export type DocumentDownloadResult =
  | {
      ok: true;
      localUri: string;
      mimeType: string;
      filename: string;
    }
  | { ok: false; message: string };

function sanitizeDownloadFilename(name: string | null, mimeType: string): string {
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

/**
 * Asks document-url for a 60-second link, downloads immediately into the app
 * cache, then discards the signed URL. Callers receive only a local file URI.
 */
export async function downloadDocumentVersion(
  versionId: string,
  deps: DocumentDownloadDeps,
): Promise<DocumentDownloadResult> {
  if (!isUuid(versionId)) return { ok: false, message: 'Invalid request.' };
  if (deps.assurance === 'signed_out' || !deps.accessToken) {
    clearVaultSecrets();
    return { ok: false, message: 'You need to sign in first.' };
  }
  if (deps.assurance !== 'protected') {
    clearVaultSecrets();
    return { ok: false, message: 'Confirm your authenticator to continue' };
  }

  const meta = await deps.readVersion(versionId);
  if (!meta || meta.status !== 'available' || !meta.mimeType || !ALLOWED_MIME.has(meta.mimeType)) {
    clearVaultSecrets();
    return { ok: false, message: 'Not allowed' };
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  let body: unknown = null;
  let status = 502;
  try {
    const response = await fetchImpl(`${deps.supabaseUrl}/functions/v1/document-url`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${deps.accessToken}`,
        apikey: deps.publishableKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ versionId }),
    });
    status = response.status;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
  } catch {
    clearVaultSecrets();
    return { ok: false, message: 'Could not prepare the download. Try again.' };
  }

  if (status !== 200 || !body || typeof body !== 'object' || !('url' in body)) {
    clearVaultSecrets();
    return {
      ok: false,
      message: publicVaultError(status, body, 'Could not prepare the download. Try again.'),
    };
  }

  const signed = typeof body.url === 'string' ? body.url : '';
  if (!signed || !allowedSupabaseUrl(signed, deps.supabaseUrl)) {
    clearVaultSecrets();
    return { ok: false, message: 'Could not prepare the download. Try again.' };
  }

  rememberSignedUrl(signed);
  const filename = sanitizeDownloadFilename(meta.originalFilename, meta.mimeType);
  const localUri = `${deps.cacheDirectory.replace(/\/$/, '')}/${vaultCacheName(versionId, meta.mimeType)}`;
  try {
    await deps.saveFile(signed, localUri);
  } catch {
    clearVaultSecrets();
    return { ok: false, message: 'Could not download the file. Try again.' };
  }
  clearVaultSecrets();
  rememberVaultCacheUri(localUri);
  return { ok: true, localUri, mimeType: meta.mimeType, filename };
}
