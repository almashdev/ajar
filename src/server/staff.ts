import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { open, cookieName, standing, SESSION_LIFETIME_S, type StaffSession, type CheckReply } from '@almash/kit/src/sso/session.ts';
import type { DoorCall } from '@almash/kit/src/db/door.ts';
import { api, door, Refusal } from '@/lib/db/repo';
import { roleOpens, ROLE_NAME } from '@/features/staff/menu';
import { required, SLUG } from '@/lib/env';
import { hubPost, hubConfigured } from '@/integrations/hub';
import { appCall } from '@/server/app-context';

// Staff sign in only through the Almash hub (single sign-on, second step done there). This reads the business
// session on every request: signature and expiry, the revoked list, the person still active, and a hub check every
// five minutes with a 30 minute grace period when the hub is down.
export const HUB_ROLE_MAP: Record<string, string> = { admin: 'admin', service: 'support', field: 'trust_safety', finance: 'finance', sales: 'marketing' };
export const ROLES = ['admin', 'support', 'trust_safety', 'finance', 'marketing'] as const;
export const ROLE_WORDS = ROLE_NAME;
export interface Staff { id: string; role: string; name: string; owner: boolean; sid: string; began: string; grace: boolean }

/** When this session was made: an ending from a later moment ends it (0297). */
export const startedAt = (s: StaffSession) => new Date((s.exp - SESSION_LIFETIME_S) * 1000).toISOString();

const checked = new Map<string, { at: number; ok: boolean }>();
async function hubSays(s: StaffSession): Promise<boolean | undefined> {
  const now = Date.now();
  const seen = checked.get(s.sid);
  if (seen && now - seen.at < 5 * 60_000) return seen.ok;
  if (!hubConfigured()) return undefined;
  try {
    const r = await hubPost<CheckReply>('/internal/v1/sso/check', { sid: s.sid, biz: SLUG }, 2500);
    checked.set(s.sid, { at: now, ok: !!r.active });
    if (checked.size > 500) checked.delete(checked.keys().next().value as string);
    return !!r.active;
  } catch { return undefined; }
}

export const currentStaff = cache(async (): Promise<Staff | null> => {
  const app = appCall();
  const raw = app ? app.staff : (await cookies()).get(cookieName(SLUG))?.value;
  const s = await open(raw, required('SESSION_SECRET'));
  if (!s) return null;
  const gate = await api<{ revoked: boolean; active: boolean; role: string | null; name: string | null; owner: boolean }>('staff_gate', { sid: s.sid, staff_id: s.staff_id, started: startedAt(s) });
  if (gate.revoked || !gate.active || !gate.role) return null;
  const nowS = Math.floor(Date.now() / 1000);
  let st = standing(s, false, nowS);
  let grace = false;
  if (st.state === 'check') {
    const ok = await hubSays(s);
    if (ok === false) return null;
    if (ok === undefined) { st = standing(s, false, nowS, false); if (st.state === 'ended') return null; grace = true; }
  }
  if (st.state === 'ended') return null;
  return { id: s.staff_id, role: gate.owner ? 'admin' : gate.role, name: gate.name ?? 'Staff', owner: gate.owner, sid: s.sid, began: startedAt(s), grace };
});
// A page this person's role does not open goes to Today, which says in plain words who opens it. The path is the one being
// shown (src/proxy.ts writes x-path); the phone app has its own check in mobile-views/staff/kit.ts.
const closedPage = (path: string): never => redirect(`/staff?closed=${encodeURIComponent(path)}`);
async function shownPath(): Promise<string> { return appCall() ? '' : (await headers()).get('x-path') ?? ''; }
export async function requireStaff(next = '/staff'): Promise<Staff> {
  const s = await currentStaff();
  if (!s) redirect(`/sso/start?next=${encodeURIComponent(next)}`);
  if (!appCall() && !roleOpens(s.role, next)) closedPage(next);
  return s;
}
export async function requireAdmin(next = '/admin'): Promise<Staff> {
  const s = await requireStaff(next);
  if (s.role !== 'admin') closedPage(next);
  return s;
}
/** A door call as the signed-in staff member. */
export async function asStaff<T = Record<string, unknown>>(call: DoorCall, name: string, p: Record<string, unknown> = {}): Promise<T> {
  const s = await currentStaff();
  if (!s) redirect('/sso/start');
  if (!call.endsWith('_read')) return door<T>(s.id, call, name, p);
  const path = await shownPath();
  const inside = path.startsWith('/staff/') || path.startsWith('/admin');
  if (inside && !roleOpens(s.role, path)) closedPage(path);
  try { return await door<T>(s.id, call, name, p); } catch (e) {
    // a desk an Admin turned off for this one person: the same page says so
    if (inside && e instanceof Refusal && e.code === '42501') closedPage(path);
    throw e;
  }
}
/** The signed-in staff member's per-area overrides (YP-18), for hiding buttons the database would refuse. */
export const staffPerms = cache(async (): Promise<Record<string, string>> => (await asStaff<{ perms?: Record<string, string> }>('staff_read', 'whoami')).perms ?? {});
export async function mayChange(area: string): Promise<boolean> { const l = (await staffPerms())[area]; return l !== 'read' && l !== 'none'; }
