import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { randomToken, sha256 } from '@almash/kit/auth/crypto.ts';
import { addressKey } from '@almash/kit/security/rate.ts';
import { api } from '@/lib/db/repo';
import { appUrl, env } from '@/lib/env';

// Customer sessions (listers and renters): an opaque token in an HttpOnly cookie, only its hash in the database.
export interface Account {
  id: string; email: string; name: string; first: string; phone: string | null; place_id: string | null; bio: string | null; verified: boolean;
  lister_status: 'none' | 'pending' | 'approved' | 'rejected'; lister_type: string | null; lister_answers: Record<string, string>; marketing_email: boolean; suspended: boolean;
}
const secure = () => appUrl().startsWith('https://');
export const SESSION_COOKIE = () => (secure() ? '__Host-ajar_session' : 'ajar_session');
const DAYS = 30;

export const currentAccount = cache(async (): Promise<Account | null> => {
  const t = (await cookies()).get(SESSION_COOKIE())?.value;
  if (!t || t.length < 20) return null;
  return (await api<Account | null>('session_get', { token_hash: sha256(t) })) ?? null;
});
export async function requireAccount(next: string): Promise<Account> {
  const a = await currentAccount();
  if (!a) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return a;
}
export async function startSession(accountId: string): Promise<void> {
  const t = randomToken(32);
  await api('session_create', { account_id: accountId, token_hash: sha256(t), days: DAYS });
  (await cookies()).set(SESSION_COOKIE(), t, { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: DAYS * 86400 });
}
export async function endSession(): Promise<void> {
  const jar = await cookies();
  const t = jar.get(SESSION_COOKIE())?.value;
  if (t) await api('session_delete', { token_hash: sha256(t) });
  jar.delete(SESSION_COOKIE());
}
/** A one-time link token: the raw token goes in the email, its hash in the database. */
export async function mintToken(accountId: string, kind: 'verify' | 'reset' | 'link', minutes: number): Promise<string> {
  const t = randomToken(32);
  await api('token_create', { account_id: accountId, kind, token_hash: sha256(t), minutes });
  return t;
}
export const tokenHash = sha256;

/** The caller's address as a salted daily key (never the address itself), for rate limits and visitor signals. */
export async function visitorKey(): Promise<string> {
  const h = await headers();
  const ip = h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '0.0.0.0';
  return (await addressKey(ip, env('VISITOR_SALT') ?? 'dev-salt')) ?? 'unknown';
}
/** True when the caller is within the limit for this action. */
export async function withinLimit(action: string, max: number, window: string, who?: string): Promise<boolean> {
  const r = await api<{ ok: boolean }>('rate', { key: `${action}:${who ?? (await visitorKey())}`, max, window });
  return r.ok;
}
