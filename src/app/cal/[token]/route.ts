import { createHash } from 'node:crypto';
import { api } from '@/lib/db/repo';
import { buildFeed, type Busy } from '@/lib/ical';
import { withinLimit } from '@/server/account';

// A listing's private calendar feed (rows 66 and 68): its busy days for Google, Apple or Outlook calendars and other
// rental sites. The link carries a secret; the database keeps only its hash. No names, addresses or contact details.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = token.replace(/\.ics$/, '');
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(t)) return new Response('Not found', { status: 404 });
  if (!(await withinLimit('ical_feed', 240, '1 hour'))) return new Response('Too many requests', { status: 429, headers: { 'retry-after': '600' } });
  const f = await api<{ name: string; rows: Busy[] } | null>('ical_feed', { token_sha256: createHash('sha256').update(t).digest('hex') });
  if (!f) return new Response('Not found', { status: 404 });
  return new Response(buildFeed(f.name, f.rows), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=300', 'x-robots-tag': 'noindex' } });
}
