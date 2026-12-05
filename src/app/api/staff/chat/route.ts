import { staffAction } from '@almash/kit/chat';
import { staffDb } from '@/server/chat';
import { currentStaff } from '@/server/staff';

// Live chat, the staff inbox's side (0094; kit chat): the signed-in staff member only; the database decides what they may do.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'private, no-store' };
export async function POST(req: Request) {
  const st = await currentStaff();
  if (!st) return Response.json({ ok: false, error: 'Sign in again.' }, { status: 401, headers: H });
  const raw = await req.text();
  if (raw.length > 8000) return Response.json({ ok: false, error: 'body' }, { status: 400, headers: H });
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return Response.json({ ok: false, error: 'body' }, { status: 400, headers: H }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return Response.json({ ok: false, error: 'body' }, { status: 400, headers: H });
  return Response.json(await staffAction(staffDb, st.id, body), { headers: H });
}
