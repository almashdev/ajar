import { safeEqual, bearer } from '@almash/kit/src/auth/crypto.ts';
import { env } from '@/lib/env';
import { runTick } from '@/server/jobs/tick';

// The one job endpoint. The server's scheduler calls it every minute with the shared secret; without the secret set
// it answers 503 (fails closed).
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const secret = env('TICK_SECRET');
  if (!secret) return Response.json({ error: 'not configured' }, { status: 503 });
  const given = bearer(req.headers.get('authorization'));
  if (!given || !safeEqual(given, secret)) return Response.json({ error: 'unauthorized' }, { status: 401 });
  // ?all=1 runs every job whatever the minute (the deploy's first tick and the tests)
  return Response.json({ ok: true, jobs: await runTick(new Date(), new URL(req.url).searchParams.get('all') === '1') }, { headers: { 'cache-control': 'no-store' } });
}
