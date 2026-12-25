import 'server-only';
import { cookieName } from '@almash/kit/sso';
import { visitSeen, type VisitEvent } from '@almash/kit/live-map/beacon';
import { createLiveMapRoute, type LiveMapRpc } from '@almash/kit/live-map/server';
import type { LiveData } from '@almash/kit/live-map';
import { repo } from '@/lib/db/repo';
import { appUrl, SLUG } from '@/lib/env';
import { LENS_SKIP } from '@/lib/lens-skip';
import { forRole } from '@/features/staff/live-map';
import { visitorKey } from './account';
import { currentStaff, staffPerms } from './staff';

// The Live map (REQ-112, kit live-map): the visits come from this site's own beacon (/api/track); the map is read by Admin,
// Support and Marketing, and by the hub on its signed route. The database checks the person again.
const rpc: LiveMapRpc = async <T,>(fn: string, a: Record<string, unknown>) => (await repo()).rpc<T>(fn, a, { schema: 'app', context: { live_map: fn } });

/** One sign of life of a public page. A staff browser, a bot and a private page are left out; it never fails the visitor. */
export async function seeVisit(headers: Headers, event: VisitEvent, v: { sid?: unknown; path?: unknown; referrer?: unknown; utm?: Record<string, string> }): Promise<boolean> {
  return visitSeen(rpc, { headers, event, path: v.path, visitor: await visitorKey(), session: typeof v.sid === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v.sid) ? v.sid : null, referrer: v.referrer,
    utm: { ...(v.utm?.utm_source ? { source: v.utm.utm_source } : {}), ...(v.utm?.utm_medium ? { medium: v.utm.utm_medium } : {}) },
    staff: (headers.get('cookie') ?? '').split(/;\s*/).some((c) => c.startsWith(`${cookieName(SLUG)}=`))
  }, { skip: LENS_SKIP, host: new URL(appUrl()).hostname, allowHeadless: process.env.NODE_ENV !== 'production' });
}

const viewer = async () => {
  const s = await currentStaff();
  return s && (await staffPerms()).users !== 'none' ? { id: s.id, aal: 'aal2', role: s.role } : null;
};
const map = createLiveMapRoute({ rpc, roles: ['support', 'marketing'], staff: viewer });
export const liveMap = {
  /** GET of /api/staff/live-map */
  async GET(req: Request): Promise<Response> {
    const res = await map.GET(req), s = res.ok ? await currentStaff() : null;
    if (!s) return res;
    const d = (await res.json()) as Partial<LiveData>;   // the small answer (?now=1) has no pins and no links
    return new Response(JSON.stringify(d.pins ? forRole(d as LiveData, s.role) : d), { status: 200, headers: res.headers });
  },
  /** the same answer for the page's first paint and the phone app; null when it cannot be read now */
  async first(): Promise<LiveData | null> {
    const w = await viewer();
    return w ? map.read(w).then((d) => forRole(d, w.role), () => null) : null;
  },
  /** everything, for the hub's signed route only */
  hub: () => map.read(null)
};
