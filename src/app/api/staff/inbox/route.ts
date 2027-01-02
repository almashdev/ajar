import { inboxAction } from '@almash/kit/inbox';
import { inboxDeps } from '@/server/inbox';
import { currentStaff } from '@/server/staff';

// The inbox of the staff portal (0289; kit inbox): the signed-in staff member only; the database decides what they see and may do.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'private, no-store' };
export async function POST(req: Request) {
  const st = await currentStaff();
  if (!st) return Response.json({ ok: false, error: 'Sign in again.' }, { status: 401, headers: H });
  const raw = await req.text();
  let body: unknown = null;
  try { body = raw.length <= 90_000 ? JSON.parse(raw) : null; } catch { /* refused below */ }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return Response.json({ ok: false, error: 'body' }, { status: 400, headers: H });
  return Response.json(await inboxAction(inboxDeps(st), body as Record<string, unknown>), { headers: H });
}
