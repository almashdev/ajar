import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { randomToken, sha256 } from '@almash/kit/src/auth/crypto.ts';
import { addressKey } from '@almash/kit/src/security/rate.ts';
import { api, setActAsResolver } from '@/lib/db/repo';
import { currentStaff } from '@/server/staff';
import { appUrl, env } from '@/lib/env';
import { VIEW_MARK } from '@/lib/view-mark';
import { clientIp } from '@/lib/identity';
import { appCall } from '@/server/app-context';
import { deviceWords } from '@/lib/device';
import { sendAll, type Notice } from '@/server/mail';

// Customer sessions (listers and renters): an opaque token in an HttpOnly cookie, only its hash in the database.
export interface Account {
  id: string; email: string; name: string; first: string; phone: string | null; place_id: string | null; bio: string | null; verified: boolean;
  lister_status: 'none' | 'pending' | 'approved' | 'rejected'; lister_type: string | null; lister_answers: Record<string, string>; marketing_email: boolean; suspended: boolean;
  /** set while an Admin acts as this member (YP-16): who, and until when */
  acting?: { staff_name: string; expires_at: string; /** only looks (REQ-150): the database refuses every change */ view: boolean };
}
const secure = () => appUrl().startsWith('https://');
export const SESSION_COOKIE = () => (secure() ? '__Host-ajar_session' : 'ajar_session');
const DAYS = 30;

export const ACT_AS_COOKIE = () => (secure() ? '__Host-ajar_act_as' : 'ajar_act_as');
/** A __Host- cookie goes only when it is written again as Secure, which a plain delete does not do. */
export async function dropActAs(): Promise<void> { (await cookies()).set(ACT_AS_COOKIE(), '', { httpOnly: true, secure: secure(), sameSite: 'strict', path: '/', maxAge: 0 }); }
/** An Admin acting as a member: the act-as cookie, checked against the Admin's own live staff session and the window. */
const actingAs = cache(async (): Promise<{ account: Account; staff_id: string; view: boolean; staffPage: boolean } | null> => {
  if (appCall()) return null; // acting as a member is a website feature only
  const t = (await cookies()).get(ACT_AS_COOKIE())?.value;
  if (!t || t.length < 20) return null;
  const s = await currentStaff();
  if (!s || s.role !== 'admin') return null;
  const x = await api<{ staff_id: string; staff_name: string; expires_at: string; mode: string; account: Account } | null>('act_as_get', { token_hash: sha256(t), staff_id: s.id });
  if (!x) return null;
  const view = x.mode === 'view';
  return { account: { ...x.account, acting: { staff_name: x.staff_name, expires_at: x.expires_at, view } }, staff_id: x.staff_id, view, staffPage: await onStaffPage() };
});
const onStaffPage = async () => /^\/(staff|admin|sso|internal|api\/(staff|tick|agent|webhooks))(\/|$)/.test((await headers()).get('x-path') ?? '');
/** The cookie says that somebody only looks, and the check gave nothing or failed: the look is over, and no call for a member goes through. */
const lookEnded = cache(async (): Promise<boolean> => !appCall() && !!(await cookies()).get(ACT_AS_COOKIE())?.value.startsWith(VIEW_MARK) && !(await actingAs().catch(() => null)));
setActAsResolver(async () => { if (await lookEnded()) return { account_id: '', staff_id: '', view: true, ended: true, staffPage: await onStaffPage() }; const x = await actingAs(); return x ? { account_id: x.account.id, staff_id: x.staff_id, view: x.view, staffPage: x.staffPage } : null; });

export const currentAccount = cache(async (): Promise<Account | null> => {
  const acting = await actingAs().catch(() => null);
  if (acting) return acting.account;
  if (await lookEnded()) {   // never on to the Admin's own account
    if (await onStaffPage()) return null;
    redirect(await dropActAs().then(() => '/staff/accounts', () => '/api/look-ended')); // a page that renders cannot take a cookie away, a route can
  }
  const app = appCall();
  const t = app ? app.member : (await cookies()).get(SESSION_COOKIE())?.value;
  if (!t || t.length < 20) return null;
  return (await api<Account | null>('session_get', { token_hash: sha256(t) })) ?? null;
});
export async function requireAccount(next: string): Promise<Account> {
  const a = await currentAccount();
  if (!a) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return a;
}
/** The device somebody signs in on: a random number in a cookie of its own that outlives the session, and its hash in the
 *  database. The app sends no number of its own, so there a device is the kind of phone. */
const DEVICE_COOKIE = () => (secure() ? '__Host-ajar_device' : 'ajar_device');
async function thisDevice(accountId: string): Promise<{ device_hash: string; device: string }> {
  const ua = (await headers()).get('user-agent') ?? '';
  const device = deviceWords(ua, !!appCall());
  if (appCall()) return { device_hash: sha256(`app:${accountId}:${device}`), device };
  const jar = await cookies(), had = jar.get(DEVICE_COOKIE())?.value;
  const id = had && /^[\w-]{20,128}$/.test(had) ? had : randomToken(32);
  jar.set(DEVICE_COOKIE(), id, { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: 400 * 86400 });
  return { device_hash: sha256(id), device };
}
/** `tell`: email the person when this device is new on their account. Not for a new account, and not for a link from their own inbox. */
export async function startSession(accountId: string, o: { tell?: Record<string, unknown> } = {}): Promise<void> {
  const t = randomToken(32);
  const r = await api<{ notice?: Notice | null } | null>('session_create', { account_id: accountId, token_hash: sha256(t), days: DAYS, tell: !!o.tell, ...(await thisDevice(accountId)) });
  if (r?.notice) await sendAll([{ ...r.notice, data: { ...o.tell, ...r.notice.data } }]);
  const app = appCall();
  if (app) { app.member = app.issued = t; return; } // the app keeps the token itself, no cookie
  (await cookies()).set(SESSION_COOKIE(), t, { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge: DAYS * 86400 });
}
export async function endSession(): Promise<void> {
  const app = appCall();
  const jar = app ? null : await cookies();
  const t = app ? app.member : jar!.get(SESSION_COOKIE())?.value;
  if (t) await api('session_delete', { token_hash: sha256(t) });
  if (app) { app.member = null; app.ended = true; } else jar!.delete(SESSION_COOKIE());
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
  const ip = clientIp(h);
  return (await addressKey(ip, env('VISITOR_SALT') ?? env('SESSION_SECRET') ?? 'dev-salt')) ?? 'unknown';
}
/** True when the caller is within the limit for this action. */
export async function withinLimit(action: string, max: number, window: string, who?: string): Promise<boolean> {
  const r = await api<{ ok: boolean }>('rate', { key: `${action}:${who ?? (await visitorKey())}`, max, window });
  return r.ok;
}
