import { openPage, openPath } from '@/lib/native/open';

export function GET(req: Request) {
  const to = openPath(new URL(req.url).searchParams.get('to'));
  if (!to) return new Response('Not found', { status: 404 });
  return new Response(openPage(to), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}
