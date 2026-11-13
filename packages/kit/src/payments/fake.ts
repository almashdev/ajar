import { StripeError, type ConnectAccount, type Intent, type IntentCard, type PaymentsAdapter, type Refund, type Transfer } from './adapter.ts';

// The fake provider: a ledger in memory that behaves like Stripe for the paths the kit uses (manual capture, cancel,
// partial capture, off-session charges and holds, saved cards, refunds, Connect accounts and transfers, idempotency
// keys). For local work and tests only: `paymentsFromEnv` refuses it in production. Nothing leaves the process.
// Stripe's test card numbers decide the outcome when the "browser" confirms.
export const FAKE_CARDS: Record<string, { brand: string; funding: IntentCard['funding']; decline?: string; code?: string; extended?: boolean; offSession3ds?: boolean }> = {
  '4242424242424242': { brand: 'visa', funding: 'credit', extended: true },
  '5555555555554444': { brand: 'mastercard', funding: 'credit', extended: true },
  '378282246310005': { brand: 'amex', funding: 'credit' },
  '4000056655665556': { brand: 'visa', funding: 'debit' },
  '5105105105105100': { brand: 'mastercard', funding: 'prepaid' },
  '4000000000000002': { brand: 'visa', funding: 'credit', decline: 'Your card was declined.', code: 'card_declined' },
  '4000000000009995': { brand: 'visa', funding: 'credit', decline: 'Your card has insufficient funds.', code: 'insufficient_funds' },
  '4000002760003184': { brand: 'visa', funding: 'credit', offSession3ds: true }
};
const DAY = 86_400;

export interface FakePayments extends PaymentsAdapter {
  readonly name: 'fake';
  /** What Stripe's frame does in the browser: confirms the intent (or the card setup) with a card. */
  confirm(id: string, card: { number: string; name?: string; expMonth?: number; expYear?: number }): Promise<Intent>;
  /** What Stripe's hosted onboarding does: the person finishes (or leaves something due). */
  completeOnboarding(accountId: string, o?: { payoutsEnabled?: boolean; currentlyDue?: string[] }): Promise<ConnectAccount>;
  /** Tests: make the account refuse an extended authorization as a request (not a decline). */
  refuseExtended: boolean;
  /** Tests: the next off-session charges are declined with this message (null: they go through). */
  offSessionDecline: string | null;
  /** Tests: the platform balance transfers are paid from. Unlimited when null. */
  balanceCents: number | null;
  intents(): Intent[]; transfers(): Transfer[]; refunds(): Refund[]; accounts(): ConnectAccount[];
  /** Every write the adapter was asked for, in order (idempotent repeats included). */
  calls: Array<{ op: string; key: string | null }>;
}

export function fakePayments(now: () => number = Date.now): FakePayments {
  const intents = new Map<string, Intent>(), keys = new Map<string, string>(), customers = new Map<string, string>(), methods = new Map<string, { number: string; card: IntentCard; customerId: string | null }>();
  const refunds = new Map<string, Refund & { intentId: string }>(), accounts = new Map<string, ConnectAccount>(), transfers = new Map<string, Transfer>(), ext = new Set<string>(), manual = new Set<string>();
  let seq = 0;
  const nid = (p: string) => `${p}_fake_${++seq}`;
  const copy = <T,>(x: T): T => structuredClone(x);
  const fail = (m: string, code: string, status = 400): never => { throw new StripeError(m, status, code, null); };
  const amount = (n: number) => (Number.isInteger(n) && n > 0 ? n : fail('The amount must be a positive whole number of cents.', 'amount_invalid'));
  const get = (id: string) => intents.get(id) ?? fail(`No such payment_intent: '${id}'`, 'resource_missing', 404);
  const self: FakePayments = {
    name: 'fake', mode: 'fake', refuseExtended: false, offSessionDecline: null, balanceCents: null, calls: [],
    intents: () => [...intents.values()].map(copy), transfers: () => [...transfers.values()].map(copy), refunds: () => [...refunds.values()].map(({ intentId: _i, ...r }) => r), accounts: () => [...accounts.values()].map(copy),
    async createCustomer(r) { self.calls.push({ op: 'customer', key: r.idempotencyKey }); const id = customers.get(r.partyId) ?? `cus_fake_${r.partyId.slice(0, 8)}`; customers.set(r.partyId, id); return { id }; },
    async createIntent(r) { return make('intent', r.idempotencyKey, r.amountCents, r, null); },
    async chargeOffSession(r) {
      const m = methods.get(r.paymentMethodId) ?? fail(`No such payment_method: '${r.paymentMethodId}'`, 'resource_missing', 404);
      if (m.customerId !== r.customerId) fail('The payment method does not belong to this customer.', 'payment_method_customer_mismatch');
      return make('off_session', r.idempotencyKey, r.amountCents, r, { id: r.paymentMethodId, ...m });
    },
    async retrieveIntent(id) { return copy(get(id)); },
    async createCardSetup(r) {
      self.calls.push({ op: 'setup', key: r.idempotencyKey });
      const hit = keys.get(r.idempotencyKey); if (hit) return copy(intents.get(hit)!);
      const id = nid('seti');
      const i: Intent = { id, status: 'requires_payment_method', amountCents: 0, amountCapturableCents: 0, amountReceivedCents: 0, currency: 'cad', clientSecret: `${id}_secret_fake`, metadata: { ...r.metadata },
        customerId: r.customerId, paymentMethodId: null, chargeId: null, card: null, lastError: null, lastErrorCode: null, captureBefore: null, extendedAuth: false, setup: true };
      intents.set(id, i); keys.set(r.idempotencyKey, id); return copy(i);
    },
    async retrieveCardSetup(id) { const i = get(id); if (!i.setup) fail(`No such setup_intent: '${id}'`, 'resource_missing', 404); return copy(i); },
    async confirm(id, c) {
      const i = get(id);
      if (i.status !== 'requires_payment_method' && i.status !== 'requires_confirmation') fail(`This intent cannot be confirmed: it is ${i.status}.`, 'payment_intent_unexpected_state');
      const known = FAKE_CARDS[c.number.replace(/\s+/g, '')];
      if (!known) { i.lastError = 'Your card number is incorrect.'; i.lastErrorCode = 'incorrect_number'; return copy(i); }
      if (known.decline) { i.lastError = known.decline; i.lastErrorCode = known.code ?? 'card_declined'; return copy(i); }
      // Stripe refuses the extended authorization as the card is confirmed: the hold stays unconfirmed (standardHold lifts the request)
      if (ext.has(id) && self.refuseExtended) { i.lastError = 'This card is not eligible for the requested card features.'; i.lastErrorCode = 'feature_not_enabled'; return copy(i); }
      const card: IntentCard = { brand: known.brand, last4: c.number.slice(-4), expMonth: c.expMonth ?? 12, expYear: c.expYear ?? 2034, funding: known.funding, name: c.name ?? null, fingerprint: `fp_${c.number.slice(-6)}`, country: 'CA' };
      const pm = nid('pm'); methods.set(pm, { number: c.number, card, customerId: i.customerId });
      authorize(i, pm, card, known.extended === true);
      return copy(i);
    },
    async captureIntent(id, key, amountCents) {
      self.calls.push({ op: 'capture', key });
      const i = get(id);
      if (keys.get(key) === `cap:${id}`) return copy(i);
      if (i.status !== 'requires_capture') fail(`This PaymentIntent could not be captured because it has a status of ${i.status}.`, 'payment_intent_unexpected_state');
      const take = amountCents === undefined ? i.amountCapturableCents : amount(amountCents);
      if (take > i.amountCapturableCents) fail('The amount to capture is more than the amount held.', 'amount_too_large');
      i.status = 'succeeded'; i.amountReceivedCents = take; i.amountCapturableCents = 0; i.captureBefore = null; keys.set(key, `cap:${id}`);
      return copy(i);
    },
    async cancelIntent(id, key) {
      self.calls.push({ op: 'cancel', key });
      const i = get(id);
      if (i.status === 'canceled') return copy(i);
      if (i.status === 'succeeded') fail('A payment that succeeded cannot be cancelled. Refund it.', 'payment_intent_unexpected_state');
      i.status = 'canceled'; i.amountCapturableCents = 0; i.captureBefore = null;
      return copy(i);
    },
    async standardHold(id, key) { self.calls.push({ op: 'standard_hold', key }); const i = get(id); ext.delete(id); i.lastError = null; i.lastErrorCode = null; return copy(i); },
    async refund(r) {
      self.calls.push({ op: 'refund', key: r.idempotencyKey });
      const hit = keys.get(r.idempotencyKey); if (hit && refunds.has(hit)) { const { intentId: _i, ...x } = refunds.get(hit)!; return x; }
      const i = r.paymentIntentId ? get(r.paymentIntentId) : [...intents.values()].find((x) => x.chargeId && x.chargeId === r.chargeId) ?? fail('The payment has no processor reference.', 'missing_reference');
      if (i.status !== 'succeeded') fail('This payment was not captured, so there is nothing to refund.', 'charge_not_captured');
      const already = [...refunds.values()].filter((x) => x.intentId === i.id).reduce((a, x) => a + x.amountCents, 0);
      if (amount(r.amountCents) + already > i.amountReceivedCents) fail('The refund is more than what is left of the payment.', 'amount_too_large');
      const ref = { id: nid('re'), status: 'succeeded' as const, amountCents: r.amountCents, failureReason: null, intentId: i.id };
      refunds.set(ref.id, ref); keys.set(r.idempotencyKey, ref.id);
      const { intentId: _i, ...x } = ref; return x;
    },
    async createConnectAccount(r) {
      self.calls.push({ op: 'account', key: r.idempotencyKey });
      const hit = keys.get(r.idempotencyKey); if (hit && accounts.has(hit)) return copy(accounts.get(hit)!);
      const a: ConnectAccount = { id: nid('acct'), chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false, country: r.country ?? 'CA', email: r.email,
        currentlyDue: ['external_account', 'individual.verification.document', 'tos_acceptance.date'], disabledReason: 'requirements.past_due', metadata: { party_id: r.partyId } };
      accounts.set(a.id, a); keys.set(r.idempotencyKey, a.id); return copy(a);
    },
    async retrieveConnectAccount(id) { return copy(accounts.get(id) ?? fail(`No such account: '${id}'`, 'resource_missing', 404)); },
    async createAccountLink(r) {
      if (!accounts.has(r.accountId)) fail(`No such account: '${r.accountId}'`, 'resource_missing', 404);
      return { url: `https://connect.example.test/setup/${r.accountId}?return=${encodeURIComponent(r.returnUrl)}`, expiresAt: Math.floor(now() / 1000) + 300 };
    },
    async createLoginLink(id) { if (!accounts.has(id)) fail(`No such account: '${id}'`, 'resource_missing', 404); return { url: `https://connect.example.test/express/${id}` }; },
    async completeOnboarding(id, o = {}) {
      const a = accounts.get(id) ?? fail(`No such account: '${id}'`, 'resource_missing', 404);
      a.detailsSubmitted = true; a.currentlyDue = o.currentlyDue ?? []; a.payoutsEnabled = o.payoutsEnabled ?? a.currentlyDue.length === 0; a.chargesEnabled = a.payoutsEnabled;
      a.disabledReason = a.payoutsEnabled ? null : 'requirements.past_due';
      return copy(a);
    },
    async createTransfer(r) {
      self.calls.push({ op: 'transfer', key: r.idempotencyKey });
      const hit = keys.get(r.idempotencyKey); if (hit && transfers.has(hit)) return copy(transfers.get(hit)!);
      const a = accounts.get(r.accountId) ?? fail(`No such destination: '${r.accountId}'`, 'resource_missing', 404);
      if (!a.payoutsEnabled) fail('The destination account cannot receive transfers yet: its onboarding is not finished.', 'account_invalid');
      amount(r.amountCents);
      if (self.balanceCents !== null) { if (r.amountCents > self.balanceCents) fail('You have insufficient available funds in your Stripe account.', 'balance_insufficient'); self.balanceCents -= r.amountCents; }
      const t: Transfer = { id: nid('tr'), amountCents: r.amountCents, amountReversedCents: 0, currency: r.currency ?? 'cad', accountId: r.accountId, reversed: false, metadata: { ...r.metadata } };
      transfers.set(t.id, t); keys.set(r.idempotencyKey, t.id); return copy(t);
    },
    async reverseTransfer(r) {
      self.calls.push({ op: 'reverse', key: r.idempotencyKey });
      const t = transfers.get(r.transferId) ?? fail(`No such transfer: '${r.transferId}'`, 'resource_missing', 404);
      if (keys.get(r.idempotencyKey) === `rev:${t.id}`) return copy(t);
      const take = r.amountCents ?? t.amountCents - t.amountReversedCents;
      if (take <= 0 || take > t.amountCents - t.amountReversedCents) fail('The reversal is more than what is left of the transfer.', 'amount_too_large');
      t.amountReversedCents += take; t.reversed = t.amountReversedCents === t.amountCents; keys.set(r.idempotencyKey, `rev:${t.id}`);
      if (self.balanceCents !== null) self.balanceCents += take;
      return copy(t);
    }
  };
  function authorize(i: Intent, pm: string, card: IntentCard, canExtend: boolean) {
    i.paymentMethodId = pm; i.card = card; i.lastError = null; i.lastErrorCode = null;
    if (i.setup) { i.status = 'succeeded'; return; }
    i.chargeId = nid('ch');
    if (manual.has(i.id)) {
      i.status = 'requires_capture'; i.amountCapturableCents = i.amountCents; i.extendedAuth = ext.has(i.id) && canExtend;
      i.captureBefore = Math.floor(now() / 1000) + (i.extendedAuth ? 30 : 7) * DAY;
    } else { i.status = 'succeeded'; i.amountReceivedCents = i.amountCents; }
  }
  function make(op: string, key: string, amountCents: number, r: { currency?: string; customerId: string; capture?: 'automatic' | 'manual'; extendedHold?: boolean; metadata: Record<string, string> },
    saved: { id: string; number: string; card: IntentCard } | null): Intent {
    self.calls.push({ op, key });
    if (!key) fail('A write to Stripe needs an idempotency key.', 'idempotency_key_missing');
    const hit = keys.get(key); if (hit) return copy(intents.get(hit)!);
    amount(amountCents);
    const wantsExt = r.capture === 'manual' && r.extendedHold === true;
    const id = nid('pi');
    const i: Intent = { id, status: 'requires_payment_method', amountCents, amountCapturableCents: 0, amountReceivedCents: 0, currency: r.currency ?? 'cad', clientSecret: `${id}_secret_fake`, metadata: { ...r.metadata },
      customerId: r.customerId, paymentMethodId: null, chargeId: null, card: null, lastError: null, lastErrorCode: null, captureBefore: null, extendedAuth: false, setup: false };
    if (r.capture === 'manual') manual.add(id);
    // an off-session hold: Stripe refuses the request up front, and the adapter's contract is the same hold as a standard one
    if (wantsExt && !(saved && self.refuseExtended)) ext.add(id);
    intents.set(id, i); keys.set(key, id);
    if (saved) {
      const known = FAKE_CARDS[saved.number]!;
      if (self.offSessionDecline) { i.paymentMethodId = saved.id; i.card = saved.card; i.lastError = self.offSessionDecline; i.lastErrorCode = 'card_declined'; }
      else if (known.offSession3ds) { i.status = 'requires_action'; i.paymentMethodId = saved.id; i.card = saved.card; i.lastError = 'The bank wants the cardholder to approve this payment.'; i.lastErrorCode = 'authentication_required'; }
      else authorize(i, saved.id, saved.card, known.extended === true);
    }
    return copy(i);
  }
  return self;
}
