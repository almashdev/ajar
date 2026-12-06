import { guideMeBody } from '@almash/kit/src/guide-me/server.ts';
import { kitCall } from '@/server/bug-guide';
import { currentAccount } from '@/server/account';
import { currentStaff } from '@/server/staff';

// Guide me (0082; kit guide-me, as the Almash site has it) for the signed-in person: staff, or a member with ?as=member
// (the account portal: one account rents and lists). GET the preference and the run to resume; POST pref, start, step
// and end (kit guide-me/server.ts says the shapes). The person is the signed-in one; 401 keeps nothing on the server.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
async function who(req: Request): Promise<{ kind: string; id: string } | null> {
  if (new URL(req.url).searchParams.get('as') === 'member') { const a = await currentAccount(); return a && !a.acting && !a.suspended ? { kind: 'member', id: a.id } : null; }
  const s = await currentStaff(); return s ? { kind: 'staff', id: s.id } : null;
}
export async function GET(req: Request) {
  const p = await who(req);
  if (!p) return Response.json({ error: 'Sign in again.' }, { status: 401, headers: H });
  return Response.json((await kitCall('guide_me_state', { p_kind: p.kind, p_id: p.id }).catch(() => null)) ?? { on: false, run: null }, { headers: H });
}
export async function POST(req: Request) {
  const p = await who(req);
  if (!p) return Response.json({ error: 'Sign in again.' }, { status: 401, headers: H });
  const b = guideMeBody(await req.json().catch(() => null));
  if (!b) return Response.json({ error: 'Unknown operation' }, { status: 400, headers: H });
  const r = await kitCall('guide_me_do', { p_kind: p.kind, p_id: p.id, p: b }).catch(() => null);
  return r ? Response.json(r, { headers: H }) : Response.json({ ok: false }, { status: 400, headers: H });
}
