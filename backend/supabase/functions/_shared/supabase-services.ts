// Deno only. Wires the handlers to Supabase. SUPABASE_URL, SUPABASE_ANON_KEY
// and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase into every Edge
// Function; they are never stored in this repository or sent to clients.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { DocumentServices, PendingVersion } from './document-handlers.ts';

declare const Deno: { env: { get(name: string): string | undefined } };

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

const url = required('SUPABASE_URL');
const anonKey = required('SUPABASE_ANON_KEY');
const noSession = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const service: SupabaseClient = createClient(url, required('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: noSession,
});

function verifiedAal(accessToken: string): string {
  const payload = accessToken.split('.')[1];
  if (!payload) return 'aal1';
  try {
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { aal?: unknown };
    return json.aal === 'aal2' ? 'aal2' : 'aal1';
  } catch {
    return 'aal1';
  }
}

function asUser(accessToken: string): SupabaseClient {
  return createClient(url, anonKey, {
    auth: noSession,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

export const services: DocumentServices = {
  async verifyUser(accessToken) {
    const { data, error } = await service.auth.getUser(accessToken);
    if (error || !data.user?.id) return null;
    // getUser has already verified the signature. Read aal only from that token.
    return { userId: data.user.id, aal: verifiedAal(accessToken) };
  },
  async userRpc(accessToken, fn, args) {
    const { data, error } = await asUser(accessToken).rpc(fn, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  },
  async serviceRpc(fn, args) {
    const { data, error } = await service.rpc(fn, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  },
  async pendingVersion(versionId): Promise<PendingVersion | null> {
    // object_path is not selectable by clients. The service-role RPC is the
    // only read path, so a missing table grant cannot look like "not allowed".
    const { data, error } = await service.rpc('pending_document_upload', {
      p_version_id: versionId,
    });
    if (error) throw new Error('pending upload lookup failed');
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return null;
    return {
      objectPath: row.object_path,
      declaredMimeType: row.declared_mime_type,
      declaredSizeBytes: Number(row.declared_size_bytes),
      uploadedByUserId: row.uploaded_by_user_id,
      status: row.status,
    };
  },
  storage: {
    async signedDownloadUrl(bucket, path, expiresIn) {
      const { data, error } = await service.storage.from(bucket).createSignedUrl(path, expiresIn);
      return error ? null : data.signedUrl;
    },
    async signedUploadUrl(bucket, path) {
      const { data, error } = await service.storage
        .from(bucket)
        .createSignedUploadUrl(path, { upsert: false });
      return error ? null : { token: data.token };
    },
    async read(bucket, path) {
      const { data, error } = await service.storage.from(bucket).download(path);
      return error || !data ? null : new Uint8Array(await data.arrayBuffer());
    },
    async remove(bucket, path) {
      await service.storage.from(bucket).remove([path]);
    },
  },
};
