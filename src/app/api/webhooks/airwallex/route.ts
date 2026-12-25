import { airwallexRecordCalls, airwallexWebhook } from '@almash/kit/src/payments/airwallex-routes.ts';
import { paymentEventCalls } from '@almash/kit/src/payments/steps.ts';
import { applyEventOnce, settlePayLink } from '@almash/kit/src/payments/flows.ts';
import { airwallexOnly, payDb, payments } from '@/integrations/payments';

// Airwallex's webhook. The kit checks the signature on the raw body (fails closed) and reads the payment from Airwallex;
// the event then runs through the same database calls as the other processors, once per event id; one that failed is answered 500 and sent again. A paid link books its
// rental here too, so a renter who closed the card window is booked. A refund or a dispute is read again
// from Airwallex and recorded, a refund made in the Airwallex dashboard included (0162).
export const dynamic = 'force-dynamic';
export async function POST(req: Request): Promise<Response> {
  const a = airwallexOnly(), secret = payments().webhookSecret;
  if (!a || !secret) return Response.json({ error: 'not configured' }, { status: 503 });
  const raw = await req.text();
  const w = await airwallexWebhook(a, raw, { timestamp: req.headers.get('x-timestamp'), signature: req.headers.get('x-signature') }, secret).catch(() => null);
  if (!w) return Response.json({ error: 'processing failed' }, { status: 500 });
  if (!w.ok) return Response.json({ error: w.error }, { status: w.status });
  const other = w.event ? undefined : w.other;
  if (!w.event && !other) return Response.json({ ok: true, ignored: w.ignored });
  const db = await payDb();
  const r = await applyEventOnce(db, { id: w.eventId, type: w.event?.type ?? other!.name }, async () => {
    if (other) { for (const c of await airwallexRecordCalls(a.api, other)) await db.rpc(c.fn, c.args); return; }
    const event = w.event!;
    for (const c of paymentEventCalls(event)) await db.rpc(c.fn, c.args);
    const o = event.data.object as { id: string; metadata?: Record<string, string> };
    const link = o.metadata?.payment_request_id;
    if (link && /^[0-9a-f-]{36}$/.test(link) && ['payment_intent.amount_capturable_updated', 'payment_intent.succeeded', 'setup_intent.succeeded'].includes(event.type)) {
      await settlePayLink(a, db, { id: link, kind: event.type.startsWith('setup') ? 'setup' : 'charge', intent_id: o.id });
    }
  });
  return Response.json(r.body, { status: r.status });
}
