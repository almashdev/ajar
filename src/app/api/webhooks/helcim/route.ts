import { helcimWebhook } from '@almash/kit/src/payments/helcim-routes.ts';
import { paymentEventCalls } from '@almash/kit/src/payments/steps.ts';
import { settlePayLink } from '@almash/kit/src/payments/flows.ts';
import { helcimOnly, payDb, payments } from '@/integrations/payments';

// Helcim's webhook (a cardTransaction event). The kit checks the signature on the raw body (fails closed), reads the
// transaction from Helcim and ties it to its payment; the event then runs through the same database calls as Stripe's
// webhook, once per event id. A paid link books its rental here too, so a renter who closed the card window is booked.
export const dynamic = 'force-dynamic';
export async function POST(req: Request): Promise<Response> {
  const h = helcimOnly(), secret = payments().webhookSecret;
  if (!h || !secret) return Response.json({ error: 'not configured' }, { status: 503 });
  const raw = await req.text();
  const w = await helcimWebhook(h, raw, { id: req.headers.get('webhook-id'), timestamp: req.headers.get('webhook-timestamp'), signature: req.headers.get('webhook-signature') }, secret);
  if (!w.ok) return Response.json({ error: w.error }, { status: w.status });
  if (!w.event) return Response.json({ ok: true, ignored: w.ignored });
  const db = await payDb();
  if (!(await db.rpc<boolean>('payment_event_once', { p_id: w.eventId, p_type: w.event.type }))) return Response.json({ ok: true, repeat: true });
  try {
    for (const c of paymentEventCalls(w.event)) await db.rpc(c.fn, c.args);
    const o = w.event.data.object as { id: string; metadata?: Record<string, string> };
    const link = o.metadata?.payment_request_id;
    if (link && /^[0-9a-f-]{36}$/.test(link) && ['payment_intent.amount_capturable_updated', 'payment_intent.succeeded', 'setup_intent.succeeded'].includes(w.event.type)) {
      await settlePayLink(h, db, { id: link, kind: w.event.type.startsWith('setup') ? 'setup' : 'charge', intent_id: o.id }).catch(() => undefined);
    }
  } catch { return Response.json({ error: 'processing failed' }, { status: 500 }); }
  return Response.json({ ok: true });
}
