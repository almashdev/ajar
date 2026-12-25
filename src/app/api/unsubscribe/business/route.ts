import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';

// REQ-105: RFC 8058 one-click removal for a rental business's free account email. The mail client POSTs here with the
// claim link's token; a person who opens the link in a browser gets the page with the button.
export const dynamic = 'force-dynamic';
const tokenOf = (req: Request) => (new URL(req.url).searchParams.get('t') ?? '').slice(0, 200);
export async function POST(req: Request) {
  try {
    const r = await api<{ stays?: boolean }>('source_opt_out', { token: tokenOf(req) });
    return new Response(r.stays ? 'No more invitations go to this address. The business keeps its Ajar account.' : 'The business is removed from Ajar.', { status: 200 });
  } catch { return new Response('This link is not valid.', { status: 400 }); }
}
export function GET(req: Request) {
  return Response.redirect(`${appUrl()}/claim/${encodeURIComponent(tokenOf(req))}?remove=1`, 303);
}
