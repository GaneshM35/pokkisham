/** Local vault files remembered so sign-out and family switches can delete them. */
const cachedUris = new Set<string>();

export function rememberVaultCacheUri(uri: string): void {
  cachedUris.add(uri);
}

export function vaultCacheUris(): string[] {
  return [...cachedUris];
}

export async function clearVaultCache(
  remove: (uri: string) => Promise<void> = async () => undefined,
): Promise<void> {
  const uris = [...cachedUris];
  cachedUris.clear();
  await Promise.all(
    uris.map(async (uri) => {
      try {
        await remove(uri);
      } catch {
        // A missing cache file is already gone.
      }
    }),
  );
}

export function vaultCacheName(versionId: string, mimeType: string): string {
  const ext =
    mimeType === 'application/pdf'
      ? 'pdf'
      : mimeType === 'image/png'
        ? 'png'
        : mimeType === 'image/jpeg'
          ? 'jpg'
          : mimeType === 'image/heif'
            ? 'heif'
            : 'heic';
  return `${versionId}.${ext}`;
}

/** Accepts iOS file URLs and Android content/file URIs before they are copied. */
export function isReadablePickerUri(uri: string): boolean {
  return /^(file|content|ph|assets-library):/i.test(uri);
}

export function pickerExpiredMessage(): string {
  return 'The selected file is no longer available. Choose it again.';
}
