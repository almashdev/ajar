import { door, said } from '@/lib/db/repo';
import { fileStaff } from '@/server/mobile-views/staff/files';
import { kitHeaders, kitPdf, type Kit } from '@/features/handover/kit';

// The team's dispute kit: the same record both sides get, with the payment facts a card dispute asks for.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response('Not found', { status: 404 });
  const s = await fileStaff(_req);
  if (!s) return new Response('Sign in to continue.', { status: 401 });
  try {
    const k = await door<Kit>(s.id, 'staff_read', 'claim_kit', { id });
    return new Response(Buffer.from(await kitPdf(k)), { headers: kitHeaders(String(k.claim.number)) });
  } catch (e) { return new Response(said(e, 'The kit could not be made.'), { status: 404 }); }
}
