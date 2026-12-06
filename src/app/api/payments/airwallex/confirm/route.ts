import { airwallexConfirm } from '@almash/kit/src/payments/airwallex-routes.ts';
import { airwallexOnly } from '@/integrations/payments';
import { withinLimit } from '@/server/account';

// What Airwallex's Drop-in reported in the browser (features/pay/AirwallexCard.tsx). Nothing is trusted from the browser:
// the kit reads the payment again from Airwallex before it is held or paid; the card form then settles the pay link.
// Cross-site posts are refused by the proxy before this runs.
export const dynamic = 'force-dynamic';
export async function POST(req: Request): Promise<Response> {
  const a = airwallexOnly();
  if (!a) return Response.json({ ok: false, error: 'Airwallex is not the card processor' }, { status: 409 });
  if (!(await withinLimit('airwallex-confirm', 60, '1 hour'))) return Response.json({ ok: false, error: 'Too many tries. Wait a while.' }, { status: 429 });
  const r = await airwallexConfirm(a, await req.text());
  return Response.json(r.body, { status: r.status });
}
