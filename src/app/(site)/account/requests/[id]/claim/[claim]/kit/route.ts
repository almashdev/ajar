import { api, said } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { kitHeaders, kitPdf, type Kit } from '@/features/handover/kit';

// The dispute kit of one charge, for the renter or the lister of that rental. The database checks who is asking.
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, ctx: { params: Promise<{ id: string; claim: string }> }) {
  const { claim } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(claim)) return new Response('Not found', { status: 404 });
  const a = await currentAccount();
  if (!a) return new Response('Sign in to continue.', { status: 401 });
  try {
    const k = await api<Kit>('claim_kit', { account_id: a.id, claim_id: claim });
    return new Response(Buffer.from(await kitPdf(k)), { headers: kitHeaders(String(k.claim.number)) });
  } catch (e) { return new Response(said(e, 'The kit could not be made.'), { status: 404 }); }
}
