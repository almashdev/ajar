import { visitorAction } from '@almash/kit/chat';
import { visitorKey, withinLimit } from '@/server/account';
import { visitorDeps } from '@/server/chat';

// Live chat, the visitor's side (0094; kit chat). One JSON request a call. Rate limited by a salted address hash; the
// conversation's secret is the token the browser holds. Cross-site posts are refused by the proxy before this runs. Never cached.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 8000) return Response.json({ ok: false, error: 'body' }, { status: 400, headers: H });
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return Response.json({ ok: false, error: 'body' }, { status: 400, headers: H }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return Response.json({ ok: false, error: 'body' }, { status: 400, headers: H });
  const action = String(body.action ?? '');
  const [limit, window] = action === 'send' ? [20, '10 minutes'] : action === 'open' ? [20, '1 hour'] : [240, '10 minutes'];
  if (!(await withinLimit(`chat:${action}`, limit, window, await visitorKey()))) return Response.json({ ok: false, error: 'rate' }, { status: 429, headers: H });
  return Response.json(await visitorAction(await visitorDeps(), body), { headers: H });
}
