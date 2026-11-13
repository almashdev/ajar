import { api } from '@/lib/db/repo';
import { validUnsub } from '@/server/unsub';

// RFC 8058 one-click unsubscribe: the mail client POSTs here with the link's own token; no sign-in, no second step.
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const u = new URL(req.url);
  const e = u.searchParams.get('e');
  if (!validUnsub(e, u.searchParams.get('t'))) return new Response('This unsubscribe link is not valid.', { status: 400 });
  await api('unsubscribe', { email: e });
  return new Response('You are unsubscribed.', { status: 200 });
}
