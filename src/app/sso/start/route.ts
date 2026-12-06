import { beginSignIn } from '@almash/kit/src/sso/flow.ts';
import { env, SLUG } from '@/lib/env';

// Step 1 of staff sign-in: a state and nonce in a short cookie, then off to the hub.
export const dynamic = 'force-dynamic';
export function GET(req: Request) {
  const hub = env('HUB_PUBLIC_URL');
  if (!hub) return new Response('Staff sign-in is not set up yet.', { status: 503 });
  const f = beginSignIn({ slug: SLUG, hubPublicUrl: hub, next: new URL(req.url).searchParams.get('next') });
  return new Response(null, { status: 302, headers: { location: f.url, 'set-cookie': f.cookie, 'cache-control': 'no-store' } });
}
