import { helcimConfirm } from '@almash/kit/src/payments/helcim-routes.ts';
import { helcimOnly } from '@/integrations/payments';
import { withinLimit } from '@/server/account';

// What the HelcimPay.js card window reported in the browser (features/pay/HelcimCard.tsx), for the payment of its
// checkout session. The kit checks the answer's hash with the session's secret (kept on this server) and reads the
// transaction again from Helcim before the payment is held or paid; the card form then settles the pay link as with
// Stripe. Cross-site posts are refused by the proxy before this runs.
export const dynamic = 'force-dynamic';
export async function POST(req: Request): Promise<Response> {
  const h = helcimOnly();
  if (!h) return Response.json({ ok: false, error: 'Helcim is not the card processor' }, { status: 409 });
  if (!(await withinLimit('helcim-confirm', 60, '1 hour'))) return Response.json({ ok: false, error: 'Too many tries. Wait a while.' }, { status: 429 });
  const r = await helcimConfirm(h, await req.text());
  return Response.json(r.body, { status: r.status });
}
