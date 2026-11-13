import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';

// Address autofill for the lister's private pickup address, from our own Canadian address database (no third party).
// GET ?q= answers suggestions; POST {listing, address_id} stores the chosen address on the lister's own listing.
// Signed-in accounts only, rate limited. The public listing never shows more than the area.
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const a = await currentAccount();
  if (!a) return Response.json({ items: [] }, { status: 401 });
  const q = (new URL(req.url).searchParams.get('q') ?? '').slice(0, 120);
  if (q.trim().length < 4) return Response.json({ items: [] });
  if (!(await withinLimit('address', 240, '1 hour', a.id))) return Response.json({ items: [], limited: true }, { status: 429 });
  return Response.json(await api('address_search', { q }), { headers: { 'cache-control': 'private, max-age=60' } });
}
export async function POST(req: Request) {
  const a = await currentAccount();
  if (!a) return Response.json({ ok: false, message: 'Sign in to continue.' }, { status: 401 });
  let b: { listing?: string; address_id?: string };
  try { b = await req.json(); } catch { return Response.json({ ok: false, message: 'Bad request.' }, { status: 400 }); }
  try { return Response.json({ ok: true, ...(await api('address_pick', { account_id: a.id, id: String(b.listing ?? ''), address_id: String(b.address_id ?? '') })) }); }
  catch (e) { return Response.json({ ok: false, message: said(e) }, { status: 422 }); }
}
