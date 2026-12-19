import { createHmac } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const char of clean) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8)
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238 TOTP, SHA-1, 30-second step, 6 digits. */
export function totpCode(secret: string, now = Date.now()): string {
  const counter = Math.floor(now / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x1_0000_0000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

/** Enrolls and verifies a synthetic TOTP factor. Does not log the secret. */
export async function completeTotp(client: SupabaseClient): Promise<void> {
  const enrolled = await client.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'E2E authenticator',
  });
  if (enrolled.error || !enrolled.data || enrolled.data.type !== 'totp') {
    throw new Error(`TOTP enrollment failed: ${enrolled.error?.message ?? 'no factor'}`);
  }
  const factorId = enrolled.data.id;
  const secret = enrolled.data.totp.secret;

  const verify = async () => {
    const challenge = await client.auth.mfa.challenge({ factorId });
    if (challenge.error || !challenge.data) {
      throw new Error(`TOTP challenge failed: ${challenge.error?.message ?? 'no challenge'}`);
    }
    return client.auth.mfa.verify({
      factorId,
      challengeId: challenge.data.id,
      code: totpCode(secret),
    });
  };

  let verified = await verify();
  if (verified.error) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    verified = await verify();
  }
  if (verified.error) throw new Error(`TOTP verification failed: ${verified.error.message}`);
}
