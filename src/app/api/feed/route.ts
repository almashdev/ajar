import { readAsk, LAST_PAGE, PER } from '@/features/feed/query';
import { readFeed } from '@/server/feed';
import { withinLimit } from '@/server/account';

// The next page of the marketplace, for the endless grid (features/feed/FeedMore.tsx): the same read as the page itself.
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  if (!(await withinLimit('feed', 900, '1 hour'))) return Response.json({ rows: [], more: false }, { status: 429 });
  const a = readAsk(new URL(req.url).searchParams);
  const f = await readFeed({ ...a, page: Math.min(Math.max(a.page ?? 1, 1), LAST_PAGE), per: PER });
  return Response.json({ rows: f.rows, more: f.more, total: f.total }, { headers: { 'cache-control': 'private, max-age=30', 'x-robots-tag': 'noindex' } });
}
