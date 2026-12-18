import 'server-only';
import { cookies } from 'next/headers';
import { ACTIVE_FAMILY_COOKIE } from '@/lib/workspace';

export async function setActiveFamily(familyId: string) {
  (await cookies()).set(ACTIVE_FAMILY_COOKIE, familyId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
}
