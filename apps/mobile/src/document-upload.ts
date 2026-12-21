import {
  DOCUMENT_MAX_BYTES,
  documentSizeError,
  sniffDocumentType,
  type DocumentMimeType,
} from '@pokkisham/validation';
import type { AssuranceState } from './assurance';
import { isUuid, parseStartGrant, publicVaultError, signedUploadUrl } from './document-net';
import { clearVaultSecrets, rememberUploadGrant } from './document-secrets';

export interface DocumentUploadInput {
  documentId: string;
  filename: string;
  sizeBytes: number;
  headerBytes: Uint8Array;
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
  putFile: (
    url: string,
    mimeType: DocumentMimeType,
    onProgress?: (sent: number, total: number) => void,
  ) => Promise<{ status: number }>;
  onProgress?: (sent: number, total: number) => void;
}

export type DocumentUploadResult =
  { ok: true; versionId: string; versionNumber: number } | { ok: false; message: string };

const inFlight = new Set<string>();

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
  });
  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await response.json()) as Record<string, unknown>;
  } catch {
    parsed = {};
  }
  return { status: response.status, body: parsed };
}

async function finishUpload(deps: DocumentUploadDeps, versionId: string) {
  try {
    return await callUploadFunction(deps, { action: 'finish', versionId });
  } catch {
    return { status: 502, body: { error: 'Could not finish the upload. Try again.' } };
  }
}

/**
 * Direct Edge Function upload with the user session. Storage paths and tokens
 * stay in memory and are cleared before this function returns.
 */
export async function uploadDocumentFile(
  input: DocumentUploadInput,
  deps: DocumentUploadDeps,
): Promise<DocumentUploadResult> {
  if (deps.assurance === 'signed_out' || !deps.accessToken) {
    clearVaultSecrets();
    return { ok: false, message: 'You need to sign in first.' };
  }
  if (deps.assurance !== 'protected') {
    clearVaultSecrets();
    return { ok: false, message: 'Confirm your authenticator to continue' };
  }
  if (!isUuid(input.documentId)) {
    return { ok: false, message: 'Invalid request.' };
  }
  const sizeError = documentSizeError(input.sizeBytes);
  if (sizeError) return { ok: false, message: sizeError };
  if (input.sizeBytes > DOCUMENT_MAX_BYTES) {
    return { ok: false, message: 'Files can be up to 20 MB' };
  }

  const mimeType = sniffDocumentType(input.headerBytes);
  if (!mimeType) {
    return { ok: false, message: 'Upload a PDF, JPEG, PNG or HEIC file' };
  }

  if (inFlight.has(input.documentId)) {
    return { ok: false, message: 'An upload is already in progress for this document.' };
  }
  inFlight.add(input.documentId);

  let versionId: string | null = null;
  try {
    const start = await callUploadFunction(deps, {
      action: 'start',
      documentId: input.documentId,
      mimeType,
      sizeBytes: input.sizeBytes,
      fileName: input.filename.slice(0, 200),
      label: input.label?.trim() ? input.label.trim().slice(0, 80) : null,
      effectiveFrom: input.effectiveFrom || null,
      effectiveTo: input.effectiveTo || null,
      makeCurrent: input.makeCurrent ?? true,
    });
    if (start.status !== 200) {
      clearVaultSecrets();
      return {
        ok: false,
        message: publicVaultError(start.status, start.body, 'Could not start the upload.'),
      };
    }

    const started = parseStartGrant(start.body, input.documentId);
    if (!started) {
      clearVaultSecrets();
      return { ok: false, message: 'Could not prepare the upload. Try again.' };
    }
    versionId = started.versionId;
    rememberUploadGrant(started.path, started.token);

    const uploadUrl = signedUploadUrl(deps.supabaseUrl, started.path, started.token);
    if (!uploadUrl) {
      await finishUpload(deps, started.versionId);
      clearVaultSecrets();
      return { ok: false, message: 'Could not prepare the upload. Try again.' };
    }

    let stored: { status: number };
    try {
      stored = await deps.putFile(uploadUrl, mimeType, deps.onProgress);
    } catch {
      await finishUpload(deps, started.versionId);
      clearVaultSecrets();
      return { ok: false, message: 'The upload was interrupted. Try again.' };
    }

    if (stored.status < 200 || stored.status >= 300) {
      await finishUpload(deps, started.versionId);
      clearVaultSecrets();
      return {
        ok: false,
        message:
          stored.status === 409
            ? 'This file could not be stored without overwriting another version.'
            : 'Could not store the file. Try again.',
      };
    }

    const finished = await finishUpload(deps, started.versionId);
    clearVaultSecrets();
    if (finished.status !== 200) {
      return {
        ok: false,
        message: publicVaultError(
          finished.status,
          finished.body,
          'Could not finish the upload. Try again.',
        ),
      };
    }

    const finishedId =
      typeof finished.body.versionId === 'string' ? finished.body.versionId : started.versionId;
    const versionNumber =
      typeof finished.body.versionNumber === 'number'
        ? finished.body.versionNumber
        : started.versionNumber;
    return { ok: true, versionId: finishedId, versionNumber };
  } catch {
    if (versionId) {
      await finishUpload(deps, versionId);
    }
    clearVaultSecrets();
    return { ok: false, message: 'Could not finish the upload. Try again.' };
  } finally {
    inFlight.delete(input.documentId);
    clearVaultSecrets();
  }
}

export function resetUploadLocksForTests(): void {
  inFlight.clear();
}
