import * as SecureStore from 'expo-secure-store';

/**
 * Session storage backed by the iOS Keychain / Android Keystore.
 * SecureStore values are limited to ~2 KB and a Supabase session can be
 * larger, so values are split into chunks: `<key>.n` holds the chunk count and
 * `<key>.0`, `<key>.1`, … hold the parts.
 */
const CHUNK_SIZE = 1800;

async function chunkCount(key: string): Promise<number> {
  const raw = await SecureStore.getItemAsync(`${key}.n`);
  const n = raw ? Number.parseInt(raw, 10) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export const secureSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    const n = await chunkCount(key);
    if (n === 0) return null;
    const parts = await Promise.all(
      Array.from({ length: n }, (_, i) => SecureStore.getItemAsync(`${key}.${i}`)),
    );
    return parts.every((p) => p !== null) ? parts.join('') : null;
  },

  async setItem(key: string, value: string): Promise<void> {
    await secureSessionStorage.removeItem(key);
    const n = Math.max(1, Math.ceil(value.length / CHUNK_SIZE));
    for (let i = 0; i < n; i += 1) {
      await SecureStore.setItemAsync(
        `${key}.${i}`,
        value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
      );
    }
    await SecureStore.setItemAsync(`${key}.n`, String(n));
  },

  async removeItem(key: string): Promise<void> {
    const n = await chunkCount(key);
    await Promise.all(
      Array.from({ length: n }, (_, i) => SecureStore.deleteItemAsync(`${key}.${i}`)),
    );
    await SecureStore.deleteItemAsync(`${key}.n`);
  },
};
