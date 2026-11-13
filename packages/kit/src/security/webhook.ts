import { createHmac, timingSafeEqual } from 'node:crypto';

// Webhook signatures on the RAW body, with a time tolerance, failing closed (spec 10.6). Two schemes:
//   stripe-style  header `t=<ts>,v1=<hex>` over `${t}.${rawBody}` (also used for Quo and our own senders)
//   plain hmac    header `sha256=<hex>` over the raw body (GitHub-style), no timestamp
// A missing secret is a refusal, never a pass. Read the body as text BEFORE parsing it: re-serialised JSON does not verify.

export type WebhookResult = { ok: true } | { ok: false; reason: 'no_secret' | 'no_header' | 'bad_format' | 'stale' | 'bad_signature' };
const eq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export function verifyTimestamped(o: { secret: string | undefined; header: string | null | undefined; rawBody: string; toleranceS?: number; now?: number }): WebhookResult {
  if (!o.secret) return { ok: false, reason: 'no_secret' };
  if (!o.header) return { ok: false, reason: 'no_header' };
  const parts = Object.fromEntries(o.header.split(',').map((p) => { const i = p.indexOf('='); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));
  const t = Number(parts.t);
  const sigs = o.header.split(',').filter((p) => p.trim().startsWith('v1=')).map((p) => p.trim().slice(3));
  if (!Number.isFinite(t) || !sigs.length) return { ok: false, reason: 'bad_format' };
  if (Math.abs(Math.floor((o.now ?? Date.now()) / 1000) - t) > (o.toleranceS ?? 300)) return { ok: false, reason: 'stale' };
  const want = createHmac('sha256', o.secret).update(`${t}.${o.rawBody}`).digest('hex');
  return sigs.some((s) => eq(s, want)) ? { ok: true } : { ok: false, reason: 'bad_signature' };
}
export const signTimestamped = (secret: string, rawBody: string, now = Date.now()) => { const t = Math.floor(now / 1000); return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex')}`; };

export function verifyPlain(o: { secret: string | undefined; header: string | null | undefined; rawBody: string }): WebhookResult {
  if (!o.secret) return { ok: false, reason: 'no_secret' };
  if (!o.header) return { ok: false, reason: 'no_header' };
  const m = /^sha256=([0-9a-f]{64})$/i.exec(o.header.trim());
  if (!m) return { ok: false, reason: 'bad_format' };
  return eq(m[1]!.toLowerCase(), createHmac('sha256', o.secret).update(o.rawBody).digest('hex')) ? { ok: true } : { ok: false, reason: 'bad_signature' };
}

/** The 400 a failed webhook gets (Stripe's "send test webhook" with a wrong signature must be refused, spec 9 Done when). */
export const webhookRefusal = () => new Response('invalid signature', { status: 400, headers: { 'cache-control': 'no-store' } });
