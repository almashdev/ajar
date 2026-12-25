import { api } from '@/lib/db/repo';
import { sendAll } from '@/server/mail';

// RFC 8058 one-click stop for a wanted request: the mail program POSTs here with the key of the email. A person who
// opens the link in a browser gets the page with the button.
export const dynamic = 'force-dynamic';
const keyOf = (req: Request) => (new URL(req.url).searchParams.get('k') ?? '').slice(0, 40);
export async function POST(req: Request) {
  const r = await api<{ notices: Array<{ code: string; to: string[]; data: Record<string, unknown> }> } | null>('wanted_stop', { key: keyOf(req), do: 'stop' }).catch(() => null);
  if (!r) return new Response('This link is not valid.', { status: 400 });
  await sendAll(r.notices);
  return new Response('Stopped. You get no more email about this request.', { status: 200 });
}
export function GET(req: Request) {
  return Response.redirect(new URL(`/wanted/stop/${encodeURIComponent(keyOf(req))}`, req.url), 303);
}
