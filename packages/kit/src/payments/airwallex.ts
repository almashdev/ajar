import type { Intent, IntentCard, IntentStatus, PaymentsAdapter, Refund } from './adapter.ts';
import { AirwallexError, cents, dollars, requestId, type AirwallexApi, type AwxCard, type AwxIntent, type AwxRefund } from './airwallex-api.ts';
import { holdWindowDays } from './provider.ts';
import { dropInToken, type CaptureMode } from './airwallex-token.ts';
export { dropInToken, readDropInToken, type CaptureMode, type DropInToken } from './airwallex-token.ts';

// REQ-064: the Airwallex adapter for every Almash business, behind the same PaymentsAdapter as Helcim and Stripe, so
// every money flow (pay pages, pay links, deposits, saved-card charges, refunds) runs on Airwallex with no change to the
// callers. Ported from the CarmaCars adapter (REQ-741). One joint Almash Airwallex account serves every brand; each
// brand passes its own `descriptor` (the name on the card statement) and `brand` (the name in refund reasons).
//   - Real PaymentIntents (int_...) with our metadata; statuses are given in Stripe's words.
//   - The card form is Airwallex's Drop-in element (airwallex-browser.ts): card, Apple Pay and Google Pay in Airwallex's
//     own frames. The browser gets one token (clientSecret) holding the intent id, its client secret and how it is
//     captured; the result is always read again from Airwallex on our server before anything is recorded.
//   - Holds: auto_capture false; extendedHold asks for a pre_auth (Visa and Mastercard: up to 30 days; any other card
//     falls back to 7 days), so captureBefore says when the hold lapses.
//   - The saved card is an Airwallex payment consent (cst_...), made when the person pays (next_triggered_by merchant):
//     later charges and holds confirm a new intent with it. Without a consent a later charge goes by pay link.
//   - A client secret lasts 60 minutes and cannot be renewed: a page opened later gets a new intent.
// Pure apart from its injected API client.

const DAY = 86_400_000;
const SECRET_LIFE_MS = 50 * 60_000;

const STATUS: Record<string, IntentStatus> = {
  REQUIRES_PAYMENT_METHOD: 'requires_payment_method', REQUIRES_CUSTOMER_ACTION: 'requires_action', REQUIRES_CAPTURE: 'requires_capture',
  PENDING: 'processing', PENDING_REVIEW: 'processing', SUCCEEDED: 'succeeded', CANCELLED: 'canceled'
};
export const statusOf = (s: string | undefined): IntentStatus => STATUS[String(s ?? '').toUpperCase()] ?? 'requires_payment_method';

const FAILURES: Record<string, string> = {
  authorization_failed: 'Your card was declined.', authentication_failed: 'Your bank did not confirm the payment.', fraud_rejected: 'The payment was refused by the risk check.',
  capture_failed: 'The payment could not be captured.', provider_unavailable: 'The card network did not answer. Try again in a moment.', system_unavailable: 'Airwallex did not answer. Try again in a moment.'
};

/** The card of the last attempt (a card, or the card behind Apple Pay or Google Pay): brand and last four only. */
export function cardOf(i: Pick<AwxIntent, 'latest_payment_attempt'>): IntentCard | null {
  const pm = i.latest_payment_attempt?.payment_method;
  const c: AwxCard | undefined = pm?.card ?? pm?.applepay?.tokenized_card ?? pm?.googlepay?.tokenized_card;
  if (!c || !/^\d{4}$/.test(String(c.last4 ?? ''))) return null;
  const kind = String(c.card_type ?? c.type ?? '').toLowerCase();
  return {
    brand: String(c.brand ?? 'card').toLowerCase(), last4: String(c.last4), expMonth: Number(c.expiry_month ?? 0) || 0, expYear: Number(c.expiry_year ?? 0) || 0,
    funding: kind === 'credit' || kind === 'debit' || kind === 'prepaid' ? kind : 'unknown', name: c.name ? String(c.name) : null,
    fingerprint: c.fingerprint ? `airwallex:${c.fingerprint}` : null, country: c.issuer_country_code ? String(c.issuer_country_code) : null
  };
}

export const modeOf = (md: Record<string, string> | undefined): CaptureMode => (md?.capture === 'preauth' ? 'preauth' : md?.capture === 'manual' ? 'manual' : 'auto');

export function toIntent(i: AwxIntent, env: 'prod' | 'demo', now = Date.now()): Intent {
  const status = statusOf(i.status);
  const a = i.latest_payment_attempt;
  const md = { ...(i.metadata ?? {}) };
  const amount = cents(i.amount);
  const brand = String(cardOf(i)?.brand ?? '').toLowerCase();
  const preauth = a?.payment_method_options?.card?.authorization_type === 'pre_auth' && (brand === 'visa' || brand === 'mastercard');
  const placed = Date.parse(String((a as { created_at?: string } | undefined)?.created_at ?? ''));
  const fresh = Date.parse(String(i.created_at ?? '')) > now - SECRET_LIFE_MS;
  const open = status === 'requires_payment_method' || status === 'requires_action';
  return {
    id: i.id, status, amountCents: amount, amountCapturableCents: status === 'requires_capture' ? amount - cents(i.captured_amount) : 0,
    amountReceivedCents: status === 'succeeded' ? cents(i.captured_amount ?? i.amount) : 0, currency: String(i.currency ?? 'CAD').toLowerCase(),
    // a client secret Airwallex no longer takes is none at all: the pages make a new intent
    clientSecret: open && i.client_secret && (fresh || !i.created_at)
      ? dropInToken({ env, intent: i.id, secret: i.client_secret, currency: String(i.currency ?? 'CAD'), mode: modeOf(md), save: md.save_card === 'true', customer: i.customer_id ?? null })
      : null,
    metadata: md, customerId: i.customer_id ?? null, paymentMethodId: i.payment_consent_id ?? a?.payment_consent_id ?? null, chargeId: a?.id ?? null, card: cardOf(i),
    lastError: open && a?.failure_code ? FAILURES[a.failure_code] ?? 'Your card was declined.' : null, lastErrorCode: a?.failure_code ?? null,
    captureBefore: status === 'requires_capture' && Number.isFinite(placed) ? Math.floor((placed + holdWindowDays('airwallex', preauth) * DAY) / 1000) - 3600 : null,
    extendedAuth: preauth, setup: false
  };
}

export function refundOf(r: AwxRefund): Refund {
  const s = String(r.status).toUpperCase();
  return { id: r.id, status: s === 'ACCEPTED' || s === 'SETTLED' ? 'succeeded' : s === 'FAILED' ? 'failed' : 'pending', amountCents: cents(r.amount), failureReason: s === 'FAILED' ? r.failure_details?.message ?? 'Airwallex could not refund it' : null };
}

const notHere = (what: string) => new Error(`${what} is not available with Airwallex`);
const orderId = (md: Record<string, string>, key: string) => `${md.purpose ?? 'pay'}-${md.order_id ?? md.booking_number ?? key}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
const str = (md: Record<string, string>) => Object.fromEntries(Object.entries(md).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k.slice(0, 50), String(v).slice(0, 500)]));

export interface AirwallexAdapter extends PaymentsAdapter {
  readonly name: 'airwallex';
  readonly api: AirwallexApi;
  readonly env: 'prod' | 'demo';
  /** a payment made outside the site (a payment link, the dashboard), read for the business */
  lookup(id: string): Promise<{ intent: Intent; raw: AwxIntent }>;
}

export interface AirwallexOptions {
  env?: 'prod' | 'demo';
  now?: () => number;
  /** The text on the card statement: the joint company name, or the brand's own (up to Airwallex's limit). */
  descriptor: string;
  /** The brand's name, put in refund and release reasons. */
  brand: string;
  /** Prefix of the merchant customer id, so two brands never share a customer. */
  customerPrefix: string;
}

export function airwallexAdapter(api: AirwallexApi, o: AirwallexOptions): AirwallexAdapter {
  const env = o.env ?? 'prod';
  const now = o.now ?? (() => Date.now());
  const view = (i: AwxIntent) => toIntent(i, env, now());

  /** a new intent (request_id: our key); one whose client secret is past its life gets a fresh one under a new key */
  async function create(key: string, amountCents: number, customerId: string | null, description: string, metadata: Record<string, string>, mode: CaptureMode, save: boolean, renew = true, currency = 'CAD'): Promise<Intent> {
    const md = str({ ...metadata, processor: 'airwallex', capture: mode === 'auto' ? 'automatic' : mode, ...(save ? { save_card: 'true' } : {}) });
    const body = (rid: string) => ({ request_id: rid, amount: dollars(amountCents), currency: currency.toUpperCase(), merchant_order_id: orderId(md, key), descriptor: o.descriptor,
      metadata: { ...md, description: description.slice(0, 500) }, ...(customerId ? { customer_id: customerId } : {}) });
    let i = await api.createIntent(body(await requestId(key)));
    const stale = statusOf(i.status) === 'requires_payment_method' && Date.parse(String(i.created_at ?? '')) <= now() - SECRET_LIFE_MS;
    if (stale && renew) {
      // the old one is cancelled first, so a page still open on it can never pay it as well as the new one
      const old = i;
      try { await api.cancel(old.id, { request_id: await requestId(`cancel:renew:${old.id}`), cancellation_reason: 'Renewed: the payment window expired' }); } catch {
        const again = await api.intent(old.id);
        if (statusOf(again.status) !== 'requires_payment_method' && statusOf(again.status) !== 'canceled') return view(again);
      }
      i = await api.createIntent(body(await requestId(`${key}~${Math.floor(now() / (40 * 60_000))}`)));
    }
    return view(i);
  }
  async function must(id: string): Promise<AwxIntent> {
    if (/^(pi|seti|ch)_/.test(id)) throw new Error(`${id} is a Stripe payment: Stripe closed the account. Look it up in the Stripe records`);
    if (/^hc_/.test(id)) throw new Error(`${id} is a Helcim payment: look it up in Helcim`);
    return api.intent(id);
  }

  const adapter: AirwallexAdapter = {
    name: 'airwallex', mode: env === 'prod' ? 'live' : 'test', api, env,
    async createCustomer(r) {
      const merchantId = `${o.customerPrefix}${r.partyId.replace(/[^A-Za-z0-9]/g, '').slice(0, 40)}`;
      const found = await api.findCustomer(merchantId).catch(() => null);
      if (found) return { id: found.id };
      const [first, ...rest] = (r.name || '').trim().split(/\s+/);
      try {
        return { id: (await api.createCustomer({ request_id: await requestId(`customer:${merchantId}`), merchant_customer_id: merchantId, email: r.email || undefined, first_name: first || undefined, last_name: rest.join(' ') || undefined })).id };
      } catch (e) {
        const again = await api.findCustomer(merchantId).catch(() => null);
        if (again) return { id: again.id };
        throw e;
      }
    },
    createIntent: (r) => create(r.idempotencyKey, r.amountCents, r.customerId || null, r.description, r.metadata,
      (r.capture ?? 'automatic') === 'manual' ? (r.extendedHold ? 'preauth' : 'manual') : 'auto', r.saveCard ?? true, true, r.currency ?? 'cad'),
    async createCardSetup() { throw notHere('Saving a card without a payment'); },
    async retrieveCardSetup(id) { return view(await must(id)); },
    async retrieveIntent(id) { return view(await must(id)); },
    // a hold not confirmed yet asks for a standard 7-day hold instead of the pre_auth: the same intent, the box asks again
    async standardHold(id) {
      const i = await must(id);
      return view({ ...i, metadata: { ...(i.metadata ?? {}), capture: i.metadata?.capture === 'preauth' ? 'manual' : i.metadata?.capture ?? 'automatic' } });
    },
    async captureIntent(id, key, amountCents) {
      const i = await must(id);
      if (statusOf(i.status) === 'succeeded') return view(i);
      if (statusOf(i.status) !== 'requires_capture') throw new Error(`This payment could not be captured because it has a status of ${statusOf(i.status)}.`);
      const amount = Math.min(amountCents ?? cents(i.amount), cents(i.amount));
      return view(await api.capture(id, { request_id: await requestId(`capture:${key}`), amount: dollars(amount) }));
    },
    async cancelIntent(id, key) {
      const i = await must(id);
      const s = statusOf(i.status);
      if (s === 'canceled') return view(i);
      if (s === 'succeeded') throw new Error('You cannot cancel this payment because it has a status of succeeded.');
      return view(await api.cancel(id, { request_id: await requestId(`cancel:${key}`), cancellation_reason: `Released by ${o.brand}` }));
    },
    // a later charge or hold on the saved card (the payment consent): merchant initiated, never the person's input
    async chargeOffSession(r) {
      const mode: CaptureMode = (r.capture ?? 'automatic') === 'manual' ? (r.extendedHold ? 'preauth' : 'manual') : 'auto';
      // never renewed: a saved-card charge has no client secret, and a second intent could charge the card twice
      const i0 = await create(r.idempotencyKey, r.amountCents, r.customerId || null, r.description, r.metadata, mode, false, false, r.currency ?? 'cad');
      if (i0.status !== 'requires_payment_method') return i0;
      if (!r.paymentMethodId) return { ...i0, clientSecret: null, lastError: 'No card is saved: send a pay link', lastErrorCode: 'no_saved_card' };
      try {
        return view(await api.confirm(i0.id, { request_id: await requestId(`confirm:${r.idempotencyKey}`), payment_consent_id: r.paymentMethodId,
          payment_method_options: { card: { auto_capture: mode === 'auto', ...(mode === 'preauth' ? { authorization_type: 'pre_auth' } : {}) } } }));
      } catch (e) {
        if (!(e instanceof AirwallexError) || e.status >= 500 || e.status === 401 || e.status === 429) throw e;
        return { ...i0, clientSecret: null, lastError: e.message || 'Your card was declined.', lastErrorCode: e.code };
      }
    },
    async refund(r) {
      const id = r.paymentIntentId;
      if (!id) throw new Error(r.chargeId ? `${r.chargeId} is not an Airwallex payment: refund it where it was taken` : 'No payment to refund');
      const i = await must(id);
      if (statusOf(i.status) !== 'succeeded') throw new Error(`This payment cannot be refunded because it has a status of ${statusOf(i.status)}.`);
      if (!Number.isInteger(r.amountCents) || r.amountCents <= 0) throw new Error('A refund is a whole number of cents above zero.');
      // every refund of this payment counts (pending ones too), so two quick refunds can never pass together
      const made = (await api.refunds({ payment_intent_id: id, page_size: 100 })).items.filter((x) => String(x.status).toUpperCase() !== 'FAILED').reduce((t, x) => t + cents(x.amount), 0);
      const left = cents(i.captured_amount ?? i.amount) - Math.max(made, cents(i.latest_payment_attempt?.refunded_amount));
      if (r.amountCents > left) throw new Error('Refund amount is greater than the charge.');
      return refundOf(await api.refund({ request_id: await requestId(`refund:${r.idempotencyKey}`), payment_intent_id: id, amount: dollars(r.amountCents),
        reason: (r.metadata.reason ?? `${o.brand} refund`).slice(0, 128), metadata: str(r.metadata) }));
    },
    // Connect Express payouts are Stripe only: payouts are an Admin To do (money out is never automatic)
    async createConnectAccount() { throw notHere('Connect accounts'); },
    async retrieveConnectAccount() { throw notHere('Connect accounts'); },
    async createAccountLink() { throw notHere('Connect accounts'); },
    async createLoginLink() { throw notHere('Connect accounts'); },
    async createTransfer() { throw notHere('Transfers'); },
    async reverseTransfer() { throw notHere('Transfers'); },
    async lookup(id) { const raw = await must(id); return { intent: view(raw), raw }; }
  };
  return adapter;
}
