/**
 * Temporary Storage credentials live in memory only. They are never written to
 * SecureStore, AsyncStorage, logs or navigation params.
 */
interface VaultSecrets {
  uploadPath: string | null;
  uploadToken: string | null;
  signedUrl: string | null;
}

const empty = (): VaultSecrets => ({
  uploadPath: null,
  uploadToken: null,
  signedUrl: null,
});

let current = empty();

export function rememberUploadGrant(path: string, token: string): void {
  current.uploadPath = path;
  current.uploadToken = token;
}

export function rememberSignedUrl(url: string): void {
  current.signedUrl = url;
}

export function peekUploadGrant(): { path: string; token: string } | null {
  if (!current.uploadPath || !current.uploadToken) return null;
  return { path: current.uploadPath, token: current.uploadToken };
}

export function peekSignedUrl(): string | null {
  return current.signedUrl;
}

export function clearVaultSecrets(): void {
  current = empty();
}

export function hasVaultSecrets(): boolean {
  return Boolean(current.uploadPath || current.uploadToken || current.signedUrl);
}
