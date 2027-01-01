import { indexNowKey } from '@almash/kit/src/seo/indexnow.ts';
import { SITE } from '@/lib/site-seo';

// The IndexNow key: Bing reads it here to check that our page notices (server/jobs/tick.ts) come from this site. Public by design,
// and made from the address, so no server setting can leave it out (almash REQ-151).
export const dynamic = 'force-dynamic';
export const GET = () => new Response(indexNowKey(SITE.origin), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
