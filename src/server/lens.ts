import 'server-only';
import { cookieName } from '@almash/kit/sso';
import { createLensIngest, createLensStaff } from '@almash/kit/lens/server';
import { repo } from '@/lib/db/repo';
import { LENS_SKIP } from '@/lib/lens-skip';
import { SESSION_COOKIE, visitorKey } from './account';
import { currentStaff } from './staff';
import { SLUG } from '@/lib/env';

// Lens (REQ-112, kit 0.46.0): the recorder's route and the staff route. A signed-in person keeps clicks only, no page copy,
// never watched live: the member session cookie and the hub SSO cookie. Admin and Marketing only (the database checks the role again).
const SIGNED = [cookieName(SLUG), SESSION_COOKIE(), `__Host-${SLUG}-investor`, `${SLUG}-investor`];
const signedIn = (req: Request) => (req.headers.get('cookie') ?? '').split(/;\s*/).some((c) => SIGNED.some((n) => c.startsWith(`${n}=`)));
const call = async <T,>(fn: string, a: Record<string, unknown>): Promise<T> => (await repo()).rpc<T>(fn, a, { schema: 'app', context: { lens: fn } });
export const lensIngest = createLensIngest({ rpc: call, visitor: () => visitorKey(), signedIn, skip: LENS_SKIP, allowHeadless: process.env.NODE_ENV !== 'production' });
export const lensStaff = createLensStaff({
  rpc: call,
  staff: async () => { const s = await currentStaff(); return s && (s.role === 'admin' || s.role === 'marketing') ? { id: s.id, aal: 'aal2' } : null; },
  stale: lensIngest.stale
});
