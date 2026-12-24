import { readWebhook } from '@almash/kit/src/payments/stripe.ts';
import { paymentEventCalls } from '@almash/kit/src/payments/steps.ts';
import { applyEventOnce, settlePayLink } from '@almash/kit/src/payments/flows.ts';
import { payDb, payments } from '@/integrations/payments';

// The payment provider's webhook. The signature is checked on the raw body and anything else is refused (fails
// closed); an event is applied once, and one that failed is answered 500 and sent again. A paid link books its rental here too, so a renter who closed the tab is booked.
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  let setup;
  try { setup = payments(); } catch { return Response.json({ error: 'not configured' }, { status: 503 }); }
  // owner rule 2026-11-24: no card runs on Stripe; this route takes only the fake processor's test events (local work, the smoke run)
  if (!setup.webhookSecret || setup.provider !== 'fake') return Response.json({ error: 'not configured' }, { status: 503 });
  const raw = await req.text();
  const v = readWebhook({ secretKey: '', webhookSecret: setup.webhookSecret }, raw, req.headers.get('stripe-signature'));
  if (!v.ok) return Response.json({ error: 'bad signature' }, { status: 400 });
  const db = await payDb();
  const e = v.event;
  const { adapter } = setup;
  const r = await applyEventOnce(db, { id: e.id, type: e.type }, async () => {
    for (const c of paymentEventCalls(e as never)) await db.rpc(c.fn, c.args);
    const o = e.data.object as { object?: string; id?: string; metadata?: Record<string, string> };
    const link = o.object === 'payment_intent' ? o.metadata?.payment_request_id : undefined;
    if (link && /^[0-9a-f-]{36}$/.test(link) && typeof o.id === 'string' && ['payment_intent.amount_capturable_updated', 'payment_intent.succeeded'].includes(e.type)) {
      await settlePayLink(adapter, db, { id: link, kind: 'charge', intent_id: o.id });
    }
  });
  return Response.json(r.body, { status: r.status });
}
