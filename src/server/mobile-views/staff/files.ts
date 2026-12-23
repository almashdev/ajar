import 'server-only';
import { checkFileUrl, signFileUrl } from '@almash/kit/storage';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { investorDeps } from '@/server/investor';
import { currentStaff } from '@/server/staff';
import { canonicalFilePath } from './rules';

// Staff files and pictures for the app (REQ-094). The website routes read the staff cookie; the app has none, so a view
// (which already checked the app's token) hands out a 5-minute signed link to one exact path and query. The link names
// the staff member and hub session; the route asks staff_gate again, so a sign-out or a suspension ends it at once, and
// the database checks the role on every read, as with the cookie.
export type FileStaff = { id: string; role: string; sid: string };
const UUID = /^[0-9a-f-]{36}$/;
const key = (s: { id: string; sid: string }, path: string) => `staff-file|${s.id}|${s.sid}|${path}`;

export async function staffFileLink(st: FileStaff, path: string): Promise<string> {
  const u = new URL(path, appUrl());
  const signed = new URL(await signFileUrl(investorDeps().fileSecret, 'GET', key(st, canonicalFilePath(u)), { ttlSeconds: 300, base: '/x' }), appUrl()).searchParams;
  u.searchParams.set('st', st.id); u.searchParams.set('sid', st.sid);
  for (const [k, v] of signed) u.searchParams.set(k, v);
  return u.toString();
}
/** The staff member a file route serves: the web session's, or the one a signed app link names. */
export async function fileStaff(req: Request): Promise<FileStaff | null> {
  const web = await currentStaff();
  if (web) return { id: web.id, role: web.role, sid: web.sid };
  const u = new URL(req.url), id = u.searchParams.get('st') ?? '', sid = u.searchParams.get('sid') ?? '';
  if (!UUID.test(id) || !sid || sid.length > 200) return null;
  if (!(await checkFileUrl(investorDeps().fileSecret, 'GET', key({ id, sid }, canonicalFilePath(u)), u.searchParams))) return null;
  const g = await api<{ revoked: boolean; active: boolean; role: string | null; owner: boolean }>('staff_gate', { sid, staff_id: id });
  return !g.revoked && g.active && g.role ? { id, sid, role: g.owner ? 'admin' : g.role } : null;
}
