// Payments beyond Checkout (SHARED_TODO row 7) and Stripe Connect Express payouts (row 8), over plain fetch (no SDK).
// Brand neutral: one `createIntent` covers every charge and hold a business starts, and the Connect Express calls
// pay people out (hosts, sellers, contractors).
//
// Card numbers never reach the app: the browser confirms an intent in Stripe's own frame and only processor ids come
// back. Money is integer cents. Every write carries an idempotency key, so a retried call is the same call.
// A deposit is a HOLD (manual capture): authorized now, captured or released later. A hold may ask for an extended
// authorization (about 30 days instead of 7) "if available"; when Stripe refuses the request itself the same hold is
// asked again as a standard one. An extended authorization is never asked for a charge.

export interface IntentCard {
  brand: string; last4: string; expMonth: number; expYear: number;
  funding: 'credit' | 'debit' | 'prepaid' | 'unknown';
  name: string | null; fingerprint: string | null; country: string | null;
}
export type IntentStatus = 'requires_payment_method' | 'requires_confirmation' | 'requires_action' | 'processing' | 'requires_capture' | 'canceled' | 'succeeded';
export interface Intent {
  id: string; status: IntentStatus; amountCents: number; amountCapturableCents: number; amountReceivedCents: number; currency: string;
  clientSecret: string | null; metadata: Record<string, string>; customerId: string | null; paymentMethodId: string | null; chargeId: string | null;
  card: IntentCard | null;
  /** The processor's decline message in plain words, and its code (insufficient_funds, ...), when the last attempt failed. */
  lastError: string | null; lastErrorCode: string | null;
  /** When an uncaptured hold lapses (seconds since 1970), when Stripe says. */
  captureBefore: number | null;
  /** The bank gave an extended authorization. */
  extendedAuth: boolean;
  /** true: a SetupIntent (a card saved with no money), shaped as an intent of 0. */
  setup: boolean;
}
export interface IntentRequest {
  amountCents: number; currency?: string; customerId: string;
  /** manual: a hold, captured or released later. automatic (the default): a charge. */
  capture?: 'automatic' | 'manual';
  /** A hold only: ask for an extended authorization if available, falling back to a standard hold. */
  extendedHold?: boolean;
  /** Keep the card for later off-session charges (card on file). Default true. */
  saveCard?: boolean;
  description: string; metadata: Record<string, string>; idempotencyKey: string;
  /** Connect: tag the charge so its transfers can be reconciled (`transfer_group`). */
  transferGroup?: string;
}
export interface OffSessionRequest extends Omit<IntentRequest, 'saveCard'> { paymentMethodId: string }
export interface CardSetupRequest { customerId: string; description: string; metadata: Record<string, string>; idempotencyKey: string }
export interface RefundRequest { paymentIntentId: string | null; chargeId: string | null; amountCents: number; idempotencyKey: string; metadata: Record<string, string> }
export interface Refund { id: string; status: 'succeeded' | 'pending' | 'failed' | 'canceled' | 'requires_action'; amountCents: number; failureReason: string | null }

/** A Connect Express account: what the business needs to know before paying someone out. */
export interface ConnectAccount {
  id: string; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean; country: string | null; email: string | null;
  /** What Stripe still wants from the person (empty: nothing). */
  currentlyDue: string[]; disabledReason: string | null; metadata: Record<string, string>;
}
export interface TransferRequest {
  accountId: string; amountCents: number; currency?: string; description: string; metadata: Record<string, string>; idempotencyKey: string;
  /** Pay from one charge's funds (available as soon as the charge is), and tag for reconciliation. */
  sourceChargeId?: string; transferGroup?: string;
}
export interface Transfer { id: string; amountCents: number; amountReversedCents: number; currency: string; accountId: string; reversed: boolean; metadata: Record<string, string> }

export interface PaymentsAdapter {
  readonly name: 'stripe' | 'helcim' | 'airwallex' | 'off' | 'fake';
  /** live: real money. test: Stripe test mode. fake: nothing leaves the process. */
  readonly mode: 'live' | 'test' | 'fake' | 'off';
  /** The person as a processor customer (found again by `partyId`, so a changed name or email makes no second one). */
  createCustomer(r: { email: string; name: string; partyId: string; idempotencyKey: string }): Promise<{ id: string }>;
  /** A card PaymentIntent the browser confirms in Stripe's frame: a charge, or a hold with capture manual. */
  createIntent(r: IntentRequest): Promise<Intent>;
  retrieveIntent(id: string): Promise<Intent>;
  /** Captures an authorization; amountCents captures part of it (the rest is released). */
  captureIntent(id: string, idempotencyKey: string, amountCents?: number): Promise<Intent>;
  /** Voids an authorization: nothing is charged. */
  cancelIntent(id: string, idempotencyKey: string): Promise<Intent>;
  /** A hold not confirmed yet stops asking for an extended authorization (Stripe refused it as the card was confirmed). */
  standardHold(id: string, idempotencyKey: string): Promise<Intent>;
  /** Save a card for later charges, no money (a SetupIntent). */
  createCardSetup(r: CardSetupRequest): Promise<Intent>;
  retrieveCardSetup(id: string): Promise<Intent>;
  /** Charges, or holds, the saved card with the person away. */
  chargeOffSession(r: OffSessionRequest): Promise<Intent>;
  refund(r: RefundRequest): Promise<Refund>;
  // ---- Connect Express
  createConnectAccount(r: { email: string; partyId: string; country?: string; businessType?: 'individual' | 'company'; idempotencyKey: string }): Promise<ConnectAccount>;
  retrieveConnectAccount(id: string): Promise<ConnectAccount>;
  /** A one-use link to Stripe's hosted onboarding (or its update form once onboarded). */
  createAccountLink(r: { accountId: string; refreshUrl: string; returnUrl: string; type?: 'account_onboarding' | 'account_update' }): Promise<{ url: string; expiresAt: number }>;
  /** A one-use link to the person's Express dashboard. */
  createLoginLink(accountId: string): Promise<{ url: string }>;
  createTransfer(r: TransferRequest): Promise<Transfer>;
  reverseTransfer(r: { transferId: string; amountCents?: number; idempotencyKey: string; metadata?: Record<string, string> }): Promise<Transfer>;
}

const API = 'https://api.stripe.com/v1';
export const STRIPE_API_VERSION = '2025-09-30.clover';
type Params = Record<string, string | number | boolean | undefined | null | string[] | Record<string, string>>;

/** Stripe's form encoding: nested objects as a[b]=c, lists as a[]=x. */
export function formEncode(p: Params): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) for (const x of v) out.append(`${k}[]`, x);
    else if (typeof v === 'object') for (const [kk, vv] of Object.entries(v)) out.append(`${k}[${kk}]`, vv);
    else out.append(k, String(v));
  }
  return out.toString();
}

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' ? v : 0);
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const meta = (v: unknown) => (obj(v) ?? {}) as Record<string, string>;
const idOf = (v: unknown) => str(v) ?? str(obj(v)?.id);

/** The bank's reason for a failed payment: the charge's failure code when the intent's error is the generic one. */
export function bankReasonCode(errorCode: string | null, declineCode: string | null, chargeFailureCode: string | null): string | null {
  if (chargeFailureCode && (!errorCode || errorCode === 'payment_intent_payment_attempt_failed')) return chargeFailureCode;
  return errorCode ?? declineCode ?? chargeFailureCode;
}
function toCard(pm: Obj | null, fallback: Obj | null): IntentCard | null {
  const c = obj(pm?.card) ?? fallback;
  if (!c) return null;
  const funding = str(c.funding);
  return { brand: str(c.brand) ?? 'card', last4: str(c.last4) ?? '', expMonth: num(c.exp_month), expYear: num(c.exp_year),
    funding: funding === 'credit' || funding === 'debit' || funding === 'prepaid' ? funding : 'unknown',
    name: str(obj(pm?.billing_details)?.name), fingerprint: str(c.fingerprint), country: str(c.country) };
}
export function toIntent(pi: Obj): Intent {
  const pm = obj(pi.payment_method);
  const charge = obj(pi.latest_charge);
  const pmdCard = obj(obj(charge?.payment_method_details)?.card);
  const err = obj(pi.last_payment_error);
  return {
    id: String(pi.id), status: pi.status as IntentStatus, amountCents: num(pi.amount), amountCapturableCents: num(pi.amount_capturable), amountReceivedCents: num(pi.amount_received),
    currency: str(pi.currency) ?? 'cad', clientSecret: str(pi.client_secret), metadata: meta(pi.metadata), customerId: idOf(pi.customer), paymentMethodId: idOf(pi.payment_method),
    chargeId: idOf(pi.latest_charge), card: toCard(pm, pmdCard), lastError: str(err?.message),
    lastErrorCode: bankReasonCode(str(err?.code), str(err?.decline_code), str(charge?.failure_code)),
    captureBefore: typeof pmdCard?.capture_before === 'number' ? pmdCard.capture_before : null,
    extendedAuth: str(obj(pmdCard?.extended_authorization)?.status) === 'enabled', setup: false
  };
}
/** A card SetupIntent as an intent of 0: succeeded once the card is saved. */
export function setupToIntent(si: Obj): Intent {
  const st = str(si.status);
  const status: IntentStatus = st === 'succeeded' || st === 'canceled' || st === 'processing' || st === 'requires_action' || st === 'requires_confirmation' ? st : 'requires_payment_method';
  return { id: String(si.id), status, amountCents: 0, amountCapturableCents: 0, amountReceivedCents: 0, currency: 'cad', clientSecret: str(si.client_secret), metadata: meta(si.metadata),
    customerId: idOf(si.customer), paymentMethodId: idOf(si.payment_method), chargeId: null, card: toCard(obj(si.payment_method), null),
    lastError: str(obj(si.last_setup_error)?.message), lastErrorCode: str(obj(si.last_setup_error)?.code), captureBefore: null, extendedAuth: false, setup: true };
}
export function toRefund(r: Obj): Refund {
  const st = str(r.status);
  return { id: String(r.id), status: st === 'succeeded' || st === 'pending' || st === 'failed' || st === 'canceled' || st === 'requires_action' ? st : 'pending', amountCents: num(r.amount), failureReason: str(r.failure_reason) };
}
export function toConnectAccount(a: Obj): ConnectAccount {
  const req = obj(a.requirements);
  return { id: String(a.id), chargesEnabled: a.charges_enabled === true, payoutsEnabled: a.payouts_enabled === true, detailsSubmitted: a.details_submitted === true,
    country: str(a.country), email: str(a.email), currentlyDue: Array.isArray(req?.currently_due) ? (req.currently_due as unknown[]).filter((x): x is string => typeof x === 'string') : [],
    disabledReason: str(req?.disabled_reason), metadata: meta(a.metadata) };
}
export function toTransfer(t: Obj): Transfer {
  return { id: String(t.id), amountCents: num(t.amount), amountReversedCents: num(t.amount_reversed), currency: str(t.currency) ?? 'cad', accountId: idOf(t.destination) ?? '', reversed: t.reversed === true, metadata: meta(t.metadata) };
}

export class StripeError extends Error {
  readonly status: number; readonly code: string | null; readonly declineCode: string | null;
  constructor(message: string, status: number, code: string | null, declineCode: string | null) { super(message); this.name = 'StripeError'; this.status = status; this.code = code; this.declineCode = declineCode; }
}
/** Stripe refused the extended authorization itself (not eligible, a parameter it does not take on this account), as
 *  opposed to a card declined for its own reasons: the hold is asked again without it. */
export function extendedRefused(e: unknown): boolean {
  if (!(e instanceof StripeError)) return false;
  if (/extended|card features|not eligible|request_extended_authorization|payment_method_options/i.test(e.message)) return true;
  return e.status === 400 && (e.code === 'parameter_unknown' || e.code === 'parameter_invalid_empty' || e.code === 'feature_not_enabled');
}
/** A short fingerprint of what a new customer is made with, so a changed name or email gets its own idempotency key. */
export function customerFingerprint(email: string, name: string): string {
  let h = 0x811c9dc5;
  for (const ch of `${email.trim().toLowerCase()}|${name.trim()}`) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
const cents = (n: number, what = 'The amount') => { if (!Number.isInteger(n) || n <= 0) throw new StripeError(`${what} must be a positive whole number of cents.`, 400, 'amount_invalid', null); return n; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The key's mode. Anything that is not a Stripe secret or restricted key is refused (null). */
export const stripeKeyMode = (key: string | undefined | null): 'live' | 'test' | null =>
  /^(sk|rk)_live_[A-Za-z0-9]{8,}$/.test(key ?? '') ? 'live' : /^(sk|rk)_test_[A-Za-z0-9]{2,}$/.test(key ?? '') ? 'test' : null;

export function stripeAdapter(secretKey: string, f: typeof fetch = (...a) => fetch(...a)): PaymentsAdapter {
  const mode = stripeKeyMode(secretKey);
  if (!mode) throw new Error('The Stripe secret key is missing or is not a secret key (sk_live_, sk_test_, rk_live_ or rk_test_).');
  async function call(method: 'GET' | 'POST', path: string, params: Params = {}, idempotencyKey?: string): Promise<Obj> {
    const body = formEncode(params);
    const url = method === 'GET' && body ? `${API}${path}?${body}` : `${API}${path}`;
    const headers: Record<string, string> = { authorization: `Bearer ${secretKey}`, 'stripe-version': STRIPE_API_VERSION };
    if (method === 'POST') headers['content-type'] = 'application/x-www-form-urlencoded';
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    // every write has an idempotency key: without one a retry could charge or pay out twice
    if (method === 'POST' && !idempotencyKey && !/\/(account_links|login_links)$/.test(path)) throw new StripeError('A write to Stripe needs an idempotency key.', 400, 'idempotency_key_missing', null);
    let res: Response | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await f(url, { method, headers, body: method === 'POST' ? body : undefined, signal: AbortSignal.timeout(30_000) });
      if (res.status !== 429 && res.status < 500) break;   // only Stripe's own transient answers are retried; the key makes it safe
    }
    const json = ((await res!.json().catch(() => ({}))) ?? {}) as Obj;
    if (!res!.ok) { const e = obj(json.error) ?? {}; throw new StripeError(str(e.message) ?? `Stripe error ${res!.status}`, res!.status, str(e.code), str(e.decline_code)); }
    return json;
  }
  const expand = ['payment_method', 'latest_charge'];
  const id = encodeURIComponent;
  // a hold with an extended authorization "if available"; refused as a request: the same hold again without it
  async function intent(p: Params, key: string, extended: boolean): Promise<Intent> {
    if (extended) {
      try { return toIntent(await call('POST', '/payment_intents', { ...p, 'payment_method_options[card][request_extended_authorization]': 'if_available' }, `${key}:ext`)); }
      catch (e) { if (!extendedRefused(e)) throw e; }
    }
    return toIntent(await call('POST', '/payment_intents', p, key));
  }
  return {
    name: 'stripe', mode,
    async createCustomer(r) {
      if (UUID.test(r.partyId)) {
        try {
          const found = await call('GET', '/customers/search', { query: `metadata['party_id']:'${r.partyId}'`, limit: 1 });
          const first = Array.isArray(found.data) ? obj(found.data[0]) : null;
          if (first?.id) return { id: String(first.id) };
        } catch { /* search is best effort: create below */ }
      }
      const c = await call('POST', '/customers', { email: r.email, name: r.name, metadata: { party_id: r.partyId } }, `${r.idempotencyKey}:${customerFingerprint(r.email, r.name)}`);
      return { id: String(c.id) };
    },
    async createIntent(r) {
      const manual = r.capture === 'manual';
      return intent({ amount: cents(r.amountCents), currency: r.currency ?? 'cad', customer: r.customerId, capture_method: manual ? 'manual' : undefined,
        setup_future_usage: r.saveCard === false ? undefined : 'off_session', payment_method_types: ['card'], description: r.description, metadata: r.metadata,
        transfer_group: r.transferGroup, expand }, r.idempotencyKey, manual && r.extendedHold === true);
    },
    async retrieveIntent(i) { return toIntent(await call('GET', `/payment_intents/${id(i)}`, { expand })); },
    async captureIntent(i, key, amountCents) {
      return toIntent(await call('POST', `/payment_intents/${id(i)}/capture`, { amount_to_capture: amountCents === undefined ? undefined : cents(amountCents), expand }, key));
    },
    async cancelIntent(i, key) { return toIntent(await call('POST', `/payment_intents/${id(i)}/cancel`, { cancellation_reason: 'abandoned', expand }, key)); },
    async standardHold(i, key) { return toIntent(await call('POST', `/payment_intents/${id(i)}`, { 'payment_method_options[card][request_extended_authorization]': 'never', expand }, key)); },
    async createCardSetup(r) {
      return setupToIntent(await call('POST', '/setup_intents', { customer: r.customerId, usage: 'off_session', payment_method_types: ['card'], description: r.description, metadata: r.metadata, expand: ['payment_method'] }, r.idempotencyKey));
    },
    async retrieveCardSetup(i) { return setupToIntent(await call('GET', `/setup_intents/${id(i)}`, { expand: ['payment_method'] })); },
    async chargeOffSession(r) {
      const manual = r.capture === 'manual';
      return intent({ amount: cents(r.amountCents), currency: r.currency ?? 'cad', customer: r.customerId, payment_method: r.paymentMethodId, off_session: true, confirm: true,
        ...(manual ? { capture_method: 'manual', payment_method_types: ['card'] } : {}), description: r.description, metadata: r.metadata, transfer_group: r.transferGroup, expand },
      r.idempotencyKey, manual && r.extendedHold === true);
    },
    async refund(r) {
      if (!r.paymentIntentId && !r.chargeId) throw new StripeError('The payment has no processor reference.', 400, 'missing_reference', null);
      const p: Params = { amount: cents(r.amountCents), metadata: r.metadata, reason: 'requested_by_customer' };
      if (r.paymentIntentId) p.payment_intent = r.paymentIntentId; else p.charge = r.chargeId;
      return toRefund(await call('POST', '/refunds', p, r.idempotencyKey));
    },
    async createConnectAccount(r) {
      return toConnectAccount(await call('POST', '/accounts', { type: 'express', email: r.email, country: r.country ?? 'CA', business_type: r.businessType,
        'capabilities[transfers][requested]': true, 'settings[payouts][schedule][interval]': 'daily', metadata: { party_id: r.partyId } }, r.idempotencyKey));
    },
    async retrieveConnectAccount(a) { return toConnectAccount(await call('GET', `/accounts/${id(a)}`)); },
    async createAccountLink(r) {
      const l = await call('POST', '/account_links', { account: r.accountId, refresh_url: r.refreshUrl, return_url: r.returnUrl, type: r.type ?? 'account_onboarding' });
      return { url: String(l.url), expiresAt: num(l.expires_at) };
    },
    async createLoginLink(a) { return { url: String((await call('POST', `/accounts/${id(a)}/login_links`)).url) }; },
    async createTransfer(r) {
      return toTransfer(await call('POST', '/transfers', { amount: cents(r.amountCents, 'The payout'), currency: r.currency ?? 'cad', destination: r.accountId, description: r.description,
        metadata: r.metadata, source_transaction: r.sourceChargeId, transfer_group: r.transferGroup }, r.idempotencyKey));
    },
    async reverseTransfer(r) {
      await call('POST', `/transfers/${id(r.transferId)}/reversals`, { amount: r.amountCents === undefined ? undefined : cents(r.amountCents), metadata: r.metadata }, r.idempotencyKey);
      return toTransfer(await call('GET', `/transfers/${id(r.transferId)}`));
    }
  };
}
