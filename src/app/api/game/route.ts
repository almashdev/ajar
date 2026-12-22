import { pageField } from '@almash/kit/track';
import { foldIdentity } from '@/lib/identity';
import { normaliseEmail } from '@almash/kit/src/track/leads.ts';
import { api, said } from '@/lib/db/repo';
import { visitorKey, withinLimit } from '@/server/account';
import { sendEmail } from '@/server/mail';

// The prize game's server side: the database draws the prize and gives the code. Rate limited per visitor.
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  let b: { do?: string; name?: string; email?: string; path?: string };
  try { b = await req.json(); } catch { return Response.json({ error: 'Bad request.' }, { status: 400 }); }
  const visitor = await visitorKey();
  if (!(await withinLimit('game', 20, '1 hour', visitor))) return Response.json({ state: 'later', error: 'Try again in a while.' }, { status: 429 });
  try {
    if (b.do === 'draw') return Response.json(await api('game_draw', { visitor }), { headers: { 'cache-control': 'no-store' } });
    if (b.do === 'claim') {
      const email = normaliseEmail(foldIdentity(b.email));
      if (!email) return Response.json({ error: 'Enter a valid email address.' }, { status: 422 });
      const r = await api<{ code: string; label: string; email: string; name: string; expires_at: string }>('game_claim', { visitor, name: String(b.name ?? '').slice(0, 60), email, path: pageField(b.path, 200) ?? '/' });
      await sendEmail('game_code', r.email, r);
      return Response.json({ code: r.code, label: r.label });
    }
  } catch (e) { return Response.json({ error: said(e) }, { status: 422 }); }
  return Response.json({ error: 'Bad request.' }, { status: 400 });
}
