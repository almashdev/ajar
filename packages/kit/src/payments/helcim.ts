import type { Intent, IntentCard, IntentStatus, PaymentsAdapter, Refund } from './adapter.ts';
import type { PaymentsDb } from './flows.ts';
import { cents, dollars, HelcimError, helcimApi, verifyCheckoutHash, type HelcimApi, type HelcimTransaction } from './helcim-api.ts';
import { holdWindowDays } from './provider.ts';

// The Helcim adapter, beside the Stripe one (adapter.ts) behind the same PaymentsAdapter, so the kit flows (pay links,
// card on file, holds, captures, refunds) run on Helcim with no change to the callers. Ported from the reference
// platform (release 50).
//   - A card form opens HelcimPay.js with a checkout session made here; the session's checkoutToken is the "client
//     secret" the forms already pass. The modal's answer comes back to the business's confirm route, which calls
//     confirmCheckout: the hash is checked with the session's secret token (never sent to the browser) and the
//     transaction is read again from Helcim before anything is recorded.
//   - Helcim has no PaymentIntent: one row per payment is kept in the database (sql/helcim.sql.tmpl, app.helcim_intent),
//     in Stripe's words (requires_payment_method, requires_capture, succeeded, canceled). Ids start hc_.
//   - Holds are Helcim preauths, captured within 7 days or they expire. A hold whose metadata says it must last longer
//     (hold_days above the window) is charged and refunded at release instead (heldAsCharge).
//   - The saved card is Helcim's card token: off-session charges and holds use it.
//   - Refunds: Helcim's refund, or a reverse when the batch is still open (no fee).
//   - Helcim has no Connect: payouts stay on the business's own payout route (Stripe Connect when it is set up, or bank
//     transfer recorded by Finance).

export interface HelcimIntentRow {
  id: string; key: string;
  kind: 'checkout' | 'setup' | 'charge';
  capture: 'manual' | 'automatic' | 'verify';
  status: IntentStatus;
  amountCents: number; capturableCents: number; capturedCents: number; refundedCents: number;
  metadata: Record<string, string>;
  customerCode: string | null; description: string;
  checkoutToken: string | null; secretToken: string | null; tokenAt: number | null;
  transactionId: number | null; captureTransactionId: number | null;
  cardToken: string | null; card: IntentCard | null; lastError: string | null;
  heldAsCharge: boolean; placedAt: number | null; createdAt: number;
}

export interface HelcimStore {
  get(id: string): Promise<HelcimIntentRow | null>;
  byKey(key: string): Promise<HelcimIntentRow | null>;
  byTransaction(id: number): Promise<HelcimIntentRow | null>;
  /** the payment a HelcimPay.js session belongs to (the browser knows only its checkoutToken) */
  byCheckoutToken(token: string): Promise<HelcimIntentRow | null>;
  /** open checkout sessions of this customer and amount, newest first (a webhook for a modal the browser never confirmed) */
  openFor(customerCode: string | null, amountCents: number, sinceMs: number): Promise<HelcimIntentRow[]>;
  put(row: HelcimIntentRow): Promise<void>;
  /** the result of a call kept by its idempotency key (Helcim keeps its keys only 5 minutes; ours are kept for good) */
  callGet(key: string): Promise<unknown | null>;
  callPut(key: string, result: unknown): Promise<void>;
}

export interface HelcimOptions {
  terminalId?: number;
  now?: () => number;
  /** Helcim asks for the customer's IP on every Payment API call; the server's own calls send this one. */
  serverIp?: string;
  /** Customer codes start with this (two letters of the business, for example ZL). */
  customerPrefix?: string;
}

const TOKEN_LIFE_MS = 55 * 60 * 1000; // a checkout session lasts 60 minutes (Helcim): renewed 5 minutes before
const DAY = 86_400_000;
const BRANDS: Record<string, string> = { VI: 'visa', MC: 'mastercard', AX: 'amex', DI: 'discover', DCI: 'diners', JCB: 'jcb', UP: 'unionpay', IN: 'interac', DB: 'debit' };

/** Helcim's card in the shape the kit records (brand and last four only). Only Helcim's own debit and Interac types
 *  count as debit: Helcim does not say whether a Visa or Mastercard is a debit card. */
export function cardOf(t: Partial<HelcimTransaction>): IntentCard | null {
  const last4 = String(t.cardNumber ?? '').replace(/\D/g, '').slice(-4);
  if (!/^\d{4}$/.test(last4)) return null;
  const code = String(t.cardType ?? '').toUpperCase();
  return { brand: BRANDS[code] ?? (String(t.cardType ?? '').toLowerCase() || 'card'), last4, expMonth: 0, expYear: 0, funding: code === 'DB' || code === 'IN' ? 'debit' : 'credit',
    name: t.cardHolderName ? String(t.cardHolderName) : null, fingerprint: t.cardToken ? `helcim:${String(t.cardToken).slice(-12)}` : null, country: null };
}

export function helcimIntent(r: HelcimIntentRow, windowDays = 7): Intent {
  const held = r.status === 'requires_capture';
  return {
    id: r.id, status: r.status, amountCents: r.amountCents, amountCapturableCents: held ? r.capturableCents : 0, amountReceivedCents: r.capturedCents, currency: 'cad',
    clientSecret: r.status === 'requires_payment_method' ? r.checkoutToken : null, metadata: { ...r.metadata }, customerId: r.customerCode,
    paymentMethodId: r.cardToken, chargeId: r.captureTransactionId ? String(r.captureTransactionId) : r.transactionId ? String(r.transactionId) : null,
    card: r.card, lastError: r.lastError, lastErrorCode: r.lastError ? 'card_declined' : null,
    // a preauth must be captured within the window; a hold charged instead never lapses
    captureBefore: held && !r.heldAsCharge && r.placedAt ? Math.floor((r.placedAt + windowDays * DAY) / 1000) - 3600 : null,
    extendedAuth: false, setup: r.capture === 'verify'
  };
}

const notOnHelcim = (what: string) => new Error(`${what} is not available with Helcim (Helcim has no Connect): pay out by bank transfer and record it`);

export interface HelcimAdapter extends PaymentsAdapter {
  readonly name: 'helcim';
  /** The business's confirm route: what the HelcimPay.js modal reported, checked by its hash and read again from Helcim. */
  confirmCheckout(id: string, message: unknown): Promise<Intent>;
  /** the payment of a checkout session (the card forms know its checkoutToken only) */
  idForCheckout(checkoutToken: string): Promise<string | null>;
  /** a new checkout session for the same payment (the modal was declined or closed: Helcim's session is used up) */
  renewCheckout(id: string): Promise<Intent>;
  /** the webhook: a card transaction Helcim reports, tied to its payment (null: not one of ours) */
  reconcile(transactionId: number): Promise<{ intent: Intent; tx: HelcimTransaction } | { intent: null; tx: HelcimTransaction | null }>;
  transaction(id: number): Promise<HelcimTransaction>;
  connectionTest(): Promise<Record<string, unknown>>;
}

export function helcimAdapter(token: string, store: HelcimStore, o: HelcimOptions = {}, f?: typeof fetch): HelcimAdapter {
  const api: HelcimApi = helcimApi(token, f);
  const now = o.now ?? (() => Date.now());
  const ip = o.serverIp ?? '';
  const window = holdWindowDays('helcim');
  const prefix = (o.customerPrefix ?? 'AL').replace(/[^A-Z]/g, '').slice(0, 4) || 'AL';
  const newId = () => `hc_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;

  async function session(r: HelcimIntentRow): Promise<HelcimIntentRow> {
    const s = await api.initialize({ paymentType: expectedType(r) as 'purchase' | 'preauth' | 'verify', amount: dollars(r.amountCents), currency: 'CAD',
      ...(r.customerCode ? { customerCode: r.customerCode } : {}), ...(o.terminalId ? { terminalId: o.terminalId } : {}) });
    return { ...r, checkoutToken: s.checkoutToken, secretToken: s.secretToken, tokenAt: now() };
  }
  async function fresh(r: HelcimIntentRow): Promise<HelcimIntentRow> {
    if (r.status !== 'requires_payment_method' || r.kind === 'charge' || (r.checkoutToken && r.tokenAt && now() - r.tokenAt < TOKEN_LIFE_MS)) return r;
    const x = await session(r);
    await store.put(x);
    return x;
  }
  async function must(id: string): Promise<HelcimIntentRow> {
    const r = await store.get(id);
    if (r) return r;
    if (/^(pi|seti|ch)_/.test(id)) throw new Error(`${id} is a Stripe payment and Stripe is not the card processor now: handle it in the Stripe dashboard`);
    throw new Error(`No such Helcim payment: '${id}'`);
  }
  /** a hold that must outlast Helcim's 7-day preauth is charged now and refunded at release */
  const chargesInstead = (capture: 'manual' | 'automatic', md: Record<string, string>) => capture === 'manual' && Number(md.hold_days ?? 0) > window;
  const row = (key: string, kind: HelcimIntentRow['kind'], capture: HelcimIntentRow['capture'], amountCents: number, customerCode: string | null, description: string,
    metadata: Record<string, string>, cardToken: string | null = null): HelcimIntentRow => {
    const heldAsCharge = capture !== 'verify' && chargesInstead(capture, metadata);
    return { id: newId(), key, kind, capture, status: 'requires_payment_method', amountCents, capturableCents: 0, capturedCents: 0, refundedCents: 0,
      metadata: { ...metadata, processor: 'helcim', ...(heldAsCharge ? { held_as_charge: 'true' } : {}) }, customerCode: customerCode || null, description,
      checkoutToken: null, secretToken: null, tokenAt: null, transactionId: null, captureTransactionId: null, cardToken, card: null, lastError: null,
      heldAsCharge, placedAt: null, createdAt: now() };
  };
  async function checkout(key: string, kind: 'checkout' | 'setup', capture: HelcimIntentRow['capture'], amountCents: number, customerCode: string | null,
    description: string, metadata: Record<string, string>): Promise<Intent> {
    const hit = await store.byKey(key);
    if (hit) return helcimIntent(await fresh(hit), window);
    const r = await session(row(key, kind, capture, amountCents, customerCode, description, metadata));
    await store.put(r);
    return helcimIntent(r, window);
  }
  /** a transaction Helcim approved, on its payment: the card, the token, and the state in Stripe's words */
  function settled(r: HelcimIntentRow, t: HelcimTransaction): HelcimIntentRow {
    if (String(t.status).toUpperCase() !== 'APPROVED') return { ...r, lastError: 'Your card was declined.' };
    const base = { ...r, transactionId: t.transactionId, cardToken: t.cardToken ?? r.cardToken, card: cardOf(t) ?? r.card, lastError: null, placedAt: now() };
    if (r.capture === 'verify') return { ...base, status: 'succeeded' };
    if (r.capture === 'manual') return { ...base, status: 'requires_capture', capturableCents: r.amountCents, capturedCents: r.heldAsCharge ? r.amountCents : 0 };
    return { ...base, status: 'succeeded', capturedCents: r.amountCents };
  }
  function expectedType(r: HelcimIntentRow): string { return r.capture === 'verify' ? 'verify' : r.capture === 'manual' && !r.heldAsCharge ? 'preauth' : 'purchase'; }
  async function once<T>(key: string, run: () => Promise<T>): Promise<T> {
    const hit = await store.callGet(key);
    if (hit !== null && hit !== undefined) return hit as T;
    const out = await run();
    await store.callPut(key, out);
    return out;
  }
  async function refundTx(txId: number, amountCents: number, fullCents: number, key: string): Promise<HelcimTransaction> {
    try { return await api.refund({ originalTransactionId: txId, amount: dollars(amountCents), ipAddress: ip, ecommerce: true }, key); }
    catch (e) {
      // a payment still in an open batch is reversed in full instead (no fee, it never settles)
      if (amountCents === fullCents && e instanceof HelcimError && e.status < 500) return api.reverse({ cardTransactionId: txId, ipAddress: ip, ecommerce: true }, `${key}:reverse`);
      throw e;
    }
  }

  const adapter: HelcimAdapter = {
    name: 'helcim',
    mode: 'live',
    async createCustomer(r) {
      const code = `${prefix}${r.partyId.replace(/[^A-Za-z0-9]/g, '').slice(0, 20).toUpperCase()}`;
      return once(`customer:${code}`, async () => {
        try { return { id: (await api.createCustomer({ customerCode: code, contactName: r.name || r.email, email: r.email })).customerCode || code }; }
        catch (e) { if (e instanceof HelcimError && /exist|taken|duplicate/i.test(e.message)) return { id: code }; throw e; }
      });
    },
    createIntent: (r) => checkout(r.idempotencyKey, 'checkout', r.capture ?? 'automatic', r.amountCents, r.customerId, r.description, r.metadata),
    createCardSetup: (r) => checkout(r.idempotencyKey, 'setup', 'verify', 0, r.customerId, r.description, r.metadata),
    async retrieveIntent(id) { return helcimIntent(await fresh(await must(id)), window); },
    async retrieveCardSetup(id) { return helcimIntent(await fresh(await must(id)), window); },
    // Helcim has no extended authorization: a hold is a 7-day preauth, so there is nothing to step down from
    async standardHold(id) { return helcimIntent(await must(id), window); },

    async confirmCheckout(id, message) {
      const r = await must(id);
      if (r.status !== 'requires_payment_method') return helcimIntent(r, window);
      const ok = await verifyCheckoutHash(message, r.secretToken ?? '');
      if (!ok) throw new Error('The card answer did not come from Helcim for this payment');
      // the browser's word is never taken for money: the transaction is read again from Helcim
      const t = await api.transaction(String(ok.data.transactionId ?? ''));
      if (t.type !== expectedType(r)) throw new Error(`Helcim reports a ${t.type}, not the ${expectedType(r)} this payment asked for`);
      if (r.capture !== 'verify' && cents(t.amount) !== r.amountCents) throw new Error('Helcim reports another amount for this payment');
      const other = await store.byTransaction(t.transactionId);
      if (other && other.id !== r.id) throw new Error('This Helcim transaction is already recorded on another payment');
      const x = settled(r, t);
      await store.put(x);
      return helcimIntent(x, window);
    },
    async idForCheckout(t) { return t ? (await store.byCheckoutToken(t))?.id ?? null : null; },
    async renewCheckout(id) {
      const r = await must(id);
      if (r.status !== 'requires_payment_method') return helcimIntent(r, window);
      const x = await session(r);
      await store.put(x);
      return helcimIntent(x, window);
    },
    async reconcile(transactionId) {
      const t = await api.transaction(transactionId);
      let r = await store.byTransaction(t.transactionId);
      if (!r && String(t.status).toUpperCase() === 'APPROVED' && ['purchase', 'preauth', 'verify'].includes(t.type)) {
        // a modal paid but never confirmed by the browser: the one open session of this customer and amount in the last
        // 2 hours, and only when exactly one matches
        const open = (await store.openFor(t.customerCode || null, cents(t.amount), now() - 2 * 3600_000)).filter((x) => expectedType(x) === t.type);
        if (open.length === 1) { r = settled(open[0]!, t); await store.put(r); }
      }
      return r ? { intent: helcimIntent(r, window), tx: t } : { intent: null, tx: t };
    },
    async captureIntent(id, key, amountCents) {
      return once(`capture:${key}`, async () => {
        const r = await must(id);
        if (r.status === 'succeeded') return helcimIntent(r, window);
        if (r.status !== 'requires_capture') throw new Error(`This payment could not be captured because it has a status of ${r.status}.`);
        const amount = Math.min(amountCents ?? r.amountCents, r.amountCents);
        let x: HelcimIntentRow;
        if (r.heldAsCharge) {
          const rest = r.amountCents - amount;
          if (rest > 0 && r.transactionId) await refundTx(r.transactionId, rest, r.amountCents, `${key}:rest`);
          x = { ...r, status: 'succeeded', capturableCents: 0, capturedCents: amount, refundedCents: r.refundedCents + rest, amountCents: amount };
        } else {
          const c = await api.capture({ preAuthTransactionId: r.transactionId!, amount: dollars(amount), ipAddress: ip, ecommerce: true }, key);
          if (String(c.status).toUpperCase() !== 'APPROVED') throw new Error('Helcim did not capture this hold');
          x = { ...r, status: 'succeeded', capturableCents: 0, capturedCents: amount, amountCents: amount, captureTransactionId: c.transactionId };
        }
        await store.put(x);
        return helcimIntent(x, window);
      });
    },
    async cancelIntent(id, key) {
      return once(`cancel:${key}`, async () => {
        const r = await must(id);
        if (r.status === 'canceled') return helcimIntent(r, window);
        if (r.status === 'succeeded') throw new Error('You cannot cancel this payment because it has a status of succeeded.');
        let note: string | null = null;
        if (r.status === 'requires_capture' && r.transactionId) {
          if (r.heldAsCharge) await refundTx(r.transactionId, r.amountCents, r.amountCents, `${key}:refund`);
          else {
            try { await api.reverse({ cardTransactionId: r.transactionId, ipAddress: ip, ecommerce: true }, key); }
            catch (e) { note = `Helcim did not reverse the hold (${e instanceof Error ? e.message.slice(0, 120) : 'error'}): it is never captured and lapses within 7 days`; }
          }
        }
        const x: HelcimIntentRow = { ...r, status: 'canceled', capturableCents: 0, refundedCents: r.heldAsCharge ? r.amountCents : r.refundedCents, lastError: note ?? r.lastError };
        await store.put(x);
        return helcimIntent(x, window);
      });
    },
    async chargeOffSession(r) {
      const hit = await store.byKey(r.idempotencyKey);
      if (hit) return helcimIntent(hit, window);
      const capture = r.capture ?? 'automatic';
      const base = row(r.idempotencyKey, 'charge', capture, r.amountCents, r.customerId, r.description, r.metadata, r.paymentMethodId);
      const body = { ipAddress: ip, ecommerce: false, currency: 'CAD', amount: dollars(r.amountCents), ...(r.customerId ? { customerCode: r.customerId } : {}),
        ...(o.terminalId ? { terminalId: o.terminalId } : {}), cardData: { cardToken: r.paymentMethodId } };
      let x: HelcimIntentRow;
      try {
        const t = capture === 'manual' && !base.heldAsCharge ? await api.preauth(body, r.idempotencyKey) : await api.purchase(body, r.idempotencyKey);
        x = settled(base, t);
      } catch (e) {
        if (!(e instanceof HelcimError) || e.status >= 500) throw e;
        x = { ...base, lastError: e.message || 'Your card was declined.' };
      }
      await store.put(x);
      return helcimIntent(x, window);
    },
    async refund(r) {
      return once(`refund:${r.idempotencyKey}`, async (): Promise<Refund> => {
        const p = r.paymentIntentId ? await must(r.paymentIntentId) : r.chargeId && /^\d+$/.test(r.chargeId) ? await store.byTransaction(Number(r.chargeId)) : null;
        if (!p) throw new Error(r.paymentIntentId || r.chargeId ? `${r.paymentIntentId ?? r.chargeId} is not a Helcim payment: refund it where it was taken` : 'No payment to refund');
        if (p.status !== 'succeeded') throw new Error(`This payment cannot be refunded because it has a status of ${p.status}.`);
        const tx = p.captureTransactionId ?? p.transactionId;
        if (!tx) throw new Error('This payment has no Helcim transaction');
        if (r.amountCents > p.capturedCents - p.refundedCents) throw new Error('Refund amount is greater than the charge.');
        const t = await refundTx(tx, r.amountCents, p.capturedCents - p.refundedCents, `refund:${r.idempotencyKey}`);
        const ok = String(t.status).toUpperCase() === 'APPROVED';
        if (ok) await store.put({ ...p, refundedCents: p.refundedCents + r.amountCents });
        return { id: `hcr_${t.transactionId}`, status: ok ? 'succeeded' : 'failed', amountCents: r.amountCents, failureReason: ok ? null : 'Helcim declined the refund' };
      });
    },
    transaction: (id) => api.transaction(id),
    connectionTest: () => api.connectionTest(),
    async createConnectAccount() { throw notOnHelcim('A payout account'); },
    async retrieveConnectAccount() { throw notOnHelcim('A payout account'); },
    async createAccountLink() { throw notOnHelcim('Payout onboarding'); },
    async createLoginLink() { throw notOnHelcim('The payout dashboard'); },
    async createTransfer() { throw notOnHelcim('A payout'); },
    async reverseTransfer() { throw notOnHelcim('A payout reversal'); }
  };
  return adapter;
}

/** A store in memory, for tests and local work without a database. */
export function memoryHelcimStore(): HelcimStore & { rows: Map<string, HelcimIntentRow> } {
  const rows = new Map<string, HelcimIntentRow>();
  const calls = new Map<string, unknown>();
  const find = (p: (r: HelcimIntentRow) => boolean) => { for (const r of rows.values()) if (p(r)) return structuredClone(r); return null; };
  return {
    rows,
    async get(id) { return find((r) => r.id === id); },
    async byKey(key) { return find((r) => r.key === key); },
    async byTransaction(id) { return find((r) => r.transactionId === id || r.captureTransactionId === id); },
    async byCheckoutToken(t) { return find((r) => r.checkoutToken === t); },
    async openFor(code, amount, since) {
      return [...rows.values()].filter((r) => r.status === 'requires_payment_method' && r.amountCents === amount && (r.customerCode ?? null) === (code ?? null) && r.createdAt >= since)
        .sort((a, b) => b.createdAt - a.createdAt).map((r) => structuredClone(r));
    },
    async put(r) { rows.set(r.id, structuredClone(r)); },
    async callGet(k) { return calls.has(k) ? structuredClone(calls.get(k)) : null; },
    async callPut(k, v) { calls.set(k, structuredClone(v)); }
  };
}

/** The store in the business's database (sql/helcim.sql.tmpl), through the same rpc the kit flows use. */
export function dbHelcimStore(db: PaymentsDb): HelcimStore {
  const one = async (by: string, value: string) => ((await db.rpc<HelcimIntentRow | null>('helcim_intent_find', { p_by: by, p_value: value })) ?? null);
  return {
    get: (id) => one('id', id),
    byKey: (key) => one('key', key),
    byTransaction: (id) => one('transaction', String(id)),
    byCheckoutToken: (t) => one('checkout', t),
    async openFor(code, amount, since) { return (await db.rpc<HelcimIntentRow[] | null>('helcim_intent_open', { p_customer: code ?? '', p_amount: amount, p_since_ms: since })) ?? []; },
    async put(r) { await db.rpc('helcim_intent_put', { p_row: r }); },
    async callGet(k) { return (await db.rpc<unknown>('helcim_call_get', { p_key: k })) ?? null; },
    async callPut(k, v) { await db.rpc('helcim_call_put', { p_key: k, p_result: v }); }
  };
}
