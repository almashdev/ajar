import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { appUrl, required } from '@/lib/env';

// One-click unsubscribe links: the address and an HMAC of it, so only a link we sent can unsubscribe that address.
const sign = (email: string) => createHmac('sha256', required('SESSION_SECRET')).update(`unsub:${email.toLowerCase()}`).digest('base64url').slice(0, 32);
export const unsubscribeUrl = (email: string) => `${appUrl()}/unsubscribe?e=${encodeURIComponent(email.toLowerCase())}&t=${sign(email)}`;
export function validUnsub(email: string | null | undefined, t: string | null | undefined): email is string {
  if (typeof email !== 'string' || typeof t !== 'string' || !email || !t) return false; // an address can carry the same name twice
  const a = Buffer.from(sign(email)), b = Buffer.from(t);
  return a.length === b.length && timingSafeEqual(a, b);
}
