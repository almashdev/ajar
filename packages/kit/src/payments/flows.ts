import type { Repo } from '../db/repo.ts';
import { StripeError, type Intent, type PaymentsAdapter } from './adapter.ts';
import { isLinkToken, linkTokenHash, newLinkToken } from './paylink.ts';
import { autoHoldStep, cardAccepted, intentFacts, payCardStep, splitCharge, type OpenPart } from './steps.ts';

// The payment flows a business calls: the processor on one side (a PaymentsAdapter: Stripe, or the fake in tests) and
// the database functions of sql/payments.sql.tmpl on the other. Each flow does the processor step first and records
// what the processor answered, with idempotency keys derived from the business's own ids, so a call repeated after a
// crash or a double click ends in the same state. Card rules a business sets: which fundings a link accepts.
export interface PaymentsDb { rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> }
export const paymentsDb = (repo: Repo, schema = 'app'): PaymentsDb => ({ rpc: (fn, args) => repo.rpc(fn, args, { schema }) });
export interface Party { id: string; email: string; name: string }
export type FlowResult<T = Record<string, never>> = ({ ok: true } & T) | { ok: false; reason: string; message: string };
const words = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Capture an authorization, and when the capture call fails ask the processor what became of the payment before
 *  anyone marks it failed (ported from the reference platform's release 44): a retry or a second settlement may have
 *  captured it already, and a paid record must never read as unpaid. Returns the intent as the processor has it; throws
 *  the original error only when the payment really is not captured. */
export async function captureChecked(p: PaymentsAdapter, intentId: string, key: string, amountCents?: number): Promise<Intent> {
  try {
    return await p.captureIntent(intentId, key, amountCents);
  } catch (e) {
    const now = await p.retrieveIntent(intentId).catch(() => null);
    if (now?.status === 'succeeded') return now;
    throw e;
  }
}

/** The person's processor customer: read from the database, made at the processor once. */
export async function ensureCustomer(p: PaymentsAdapter, db: PaymentsDb, party: Party, known?: string | null): Promise<string> {
  if (known) return known;
  const c = await p.createCustomer({ email: party.email, name: party.name, partyId: party.id, idempotencyKey: `customer:${party.id}` });
  await db.rpc('payment_customer_set', { p_party: party.id, p_customer: c.id });
  return c.id;
}

// ---- pay links (card on file by SetupIntent, a charge, or a deposit hold, entered by the person in Stripe's frame)
export interface PayLinkInput { staffId: string; reference: string; party: Party; customerId?: string | null; kind: 'charge' | 'hold' | 'setup'; amountCents?: number; reason?: string; expiresIn?: string; extendedHold?: boolean }
/** Staff start a link. The token is returned once, to send to the person; the database keeps only its hash. */
export async function createPayLink(p: PaymentsAdapter, db: PaymentsDb, i: PayLinkInput): Promise<{ id: string; token: string; clientSecret: string | null; intentId: string }> {
  const token = newLinkToken();
  const id = await db.rpc<string>('payreq_create', { p_staff: i.staffId, p: { token_sha256: await linkTokenHash(token), reference: i.reference, party_id: i.party.id, kind: i.kind, amount_cents: i.amountCents ?? 0, reason: i.reason ?? null, expires_in: i.expiresIn ?? null } });
  const intent = await linkIntent(p, await ensureCustomer(p, db, i.party, i.customerId), id, i, `payreq:${id}`);
  await db.rpc('payreq_attach', { p_id: id, p_intent: intent.id });
  return { id, token, clientSecret: intent.clientSecret, intentId: intent.id };
}
function linkIntent(p: PaymentsAdapter, customerId: string, id: string, i: Pick<PayLinkInput, 'kind' | 'amountCents' | 'reference' | 'extendedHold'>, key: string): Promise<Intent> {
  const metadata = { reference: i.reference, payment_request_id: id, purpose: `link_${i.kind}` };
  if (i.kind === 'setup') return p.createCardSetup({ customerId, description: `Card on file: ${i.reference}`, metadata, idempotencyKey: key });
  // a charge is authorized first too (manual capture), so a card the business does not take is never charged
  return p.createIntent({ amountCents: i.amountCents ?? 0, customerId, capture: 'manual', extendedHold: i.kind === 'hold' && i.extendedHold === true,
    description: `${i.kind === 'hold' ? 'Deposit hold' : 'Payment'}: ${i.reference}`, metadata, idempotencyKey: key });
}
export interface PayLinkFacts { id: string; reference: string; party_id: string | null; kind: 'charge' | 'hold' | 'setup'; amount_cents: number; reason: string | null; status: string; expires_at: string; intent_id: string | null }
/** The pay page's facts by token; null for anything that is not a link (a malformed token is never looked up). */
export async function payLinkFacts(db: PaymentsDb, token: unknown): Promise<PayLinkFacts | null> {
  if (!isLinkToken(token)) return null;
  return (await db.rpc<PayLinkFacts | null>('payreq_facts', { p_token_sha256: await linkTokenHash(token) })) ?? null;
}
/** After the browser confirmed (and from the webhook): read the intent from the processor again and settle the link. */
export async function settlePayLink(p: PaymentsAdapter, db: PaymentsDb, f: Pick<PayLinkFacts, 'id' | 'kind' | 'intent_id'>, o: { acceptFunding?: readonly string[] } = {}): Promise<FlowResult<{ paymentId: string | null }>> {
  if (!f.intent_id) return { ok: false, reason: 'no_intent', message: 'This link is not ready yet.' };
  let i = f.kind === 'setup' ? await p.retrieveCardSetup(f.intent_id) : await p.retrieveIntent(f.intent_id);
  if (i.status === 'canceled') return { ok: false, reason: 'canceled', message: 'This payment was cancelled. Nothing was charged.' };
  const step = payCardStep(f.kind, i.status, i.card ? cardAccepted(i.card.funding, o.acceptFunding) : true);
  if (step === 'refuse') {
    // the card is not one the business takes: the authorization is voided, and the same link asks for another card
    await p.cancelIntent(i.id, `void:${i.id}`);
    const fresh = await p.createIntent({ amountCents: i.amountCents, customerId: i.customerId ?? '', capture: 'manual', description: `Payment: ${i.metadata.reference ?? ''}`.trim(), metadata: { ...i.metadata }, idempotencyKey: `payreq:${f.id}:after:${i.id}` });
    await db.rpc('payreq_attach', { p_id: f.id, p_intent: fresh.id });
    return { ok: false, reason: 'card_not_accepted', message: 'That kind of card is not accepted here. Nothing was charged: please use another card.' };
  }
  if (step === 'capture') i = await captureChecked(p, i.id, `capture:${i.id}`);
  let res: { ok: boolean; reason?: string; payment_id?: string | null };
  try { res = await db.rpc('payreq_settle', { p_id: f.id, p_intent: intentFacts(i) }); }
  catch (e) {
    // a hold that cannot be recorded (one is already in place): the authorization is voided, so there are never two holds
    if (f.kind === 'hold' && i.status === 'requires_capture') await p.cancelIntent(i.id, `void:${i.id}`).catch(() => undefined);
    throw e;
  }
  if (res.ok) return { ok: true, paymentId: res.payment_id ?? null };
  return { ok: false, reason: res.reason ?? 'not_settled', message: res.reason === 'declined' ? (i.lastError ?? 'The card was declined.') : res.reason === 'pending' ? 'The bank has not confirmed yet.' : 'This payment could not be recorded.' };
}

// ---- the card on file
export interface CardOnFile { customerId: string; paymentMethodId: string }
/** One charge of the card on file for everything open (the parts in order), recorded as one payment split across them. */
export async function chargeCardOnFile(p: PaymentsAdapter, db: PaymentsDb, i: { reference: string; partyId: string; card: CardOnFile; parts: readonly OpenPart[]; amountCents?: number; description: string; chargeKey: string }): Promise<FlowResult<{ paymentId: string; amountCents: number }>> {
  const split = splitCharge(i.parts, i.amountCents);
  let intent: Intent;
  try {
    intent = await p.chargeOffSession({ amountCents: split.totalCents, customerId: i.card.customerId, paymentMethodId: i.card.paymentMethodId, description: i.description,
      metadata: { reference: i.reference, purpose: 'card_on_file' }, idempotencyKey: `charge:${i.chargeKey}` });
  } catch (e) { return { ok: false, reason: e instanceof StripeError ? (e.code ?? 'declined') : 'error', message: words(e) }; }
  const paymentId = await db.rpc<string>('payment_record', { p: { reference: i.reference, party_id: i.partyId, kind: 'charge', off_session: true, intent: intentFacts(intent), parts: split.allocations.map((a) => ({ part: a.part, amount_cents: a.amountCents })) } });
  if (intent.status === 'succeeded') return { ok: true, paymentId, amountCents: split.totalCents };
  return { ok: false, reason: intent.status === 'requires_action' ? 'authentication_required' : 'declined', message: intent.lastError ?? 'The card was declined.' };
}
/** A deposit hold on the card on file, with the person away (the day of the service). A hold the bank wants approved
 *  is voided: the caller sends the person a pay link instead. */
export async function holdCardOnFile(p: PaymentsAdapter, db: PaymentsDb, i: { reference: string; partyId: string; card: CardOnFile; amountCents: number; extendedHold?: boolean; holdKey: string }): Promise<FlowResult<{ paymentId: string; captureBefore: number | null; extended: boolean }>> {
  let intent: Intent | null = null, error: unknown;
  try {
    intent = await p.chargeOffSession({ amountCents: i.amountCents, customerId: i.card.customerId, paymentMethodId: i.card.paymentMethodId, capture: 'manual', extendedHold: i.extendedHold,
      description: `Deposit hold: ${i.reference}`, metadata: { reference: i.reference, purpose: 'hold_card_on_file' }, idempotencyKey: `hold:${i.holdKey}` });
  } catch (e) { error = e; }
  const step = autoHoldStep(intent, error);
  if (step.next === 'failed') {
    if (intent && step.cancel) await p.cancelIntent(intent.id, `void:${intent.id}`).catch(() => undefined);
    return { ok: false, reason: 'hold_failed', message: step.reason };
  }
  try {
    const paymentId = await db.rpc<string>('payment_record', { p: { reference: i.reference, party_id: i.partyId, kind: 'hold', off_session: true, intent: intentFacts(intent!) } });
    return { ok: true, paymentId, captureBefore: intent!.captureBefore, extended: intent!.extendedAuth };
  } catch (e) {
    await p.cancelIntent(intent!.id, `void:${intent!.id}`).catch(() => undefined);   // never a hold the ledger does not know
    return { ok: false, reason: 'not_recorded', message: words(e) };
  }
}
/** Capture a hold (all, or part and release the rest), or release it. The processor first, then the ledger. */
export async function captureHold(p: PaymentsAdapter, db: PaymentsDb, intentId: string, amountCents: number): Promise<{ paymentId: string }> {
  const i = await captureChecked(p, intentId, `capture:${intentId}`, amountCents);
  return { paymentId: await db.rpc<string>('hold_captured', { p_intent: intentId, p_amount_cents: i.amountReceivedCents || amountCents }) };
}
export async function releaseHold(p: PaymentsAdapter, db: PaymentsDb, intentId: string): Promise<{ paymentId: string }> {
  await p.cancelIntent(intentId, `void:${intentId}`);
  return { paymentId: await db.rpc<string>('hold_released', { p_intent: intentId }) };
}

// ---- Connect Express payouts
/** Start (or continue) onboarding: the account is made once per person, and a fresh one-use link is returned. */
export async function connectOnboarding(p: PaymentsAdapter, db: PaymentsDb, i: { party: Party; accountId?: string | null; country?: string; refreshUrl: string; returnUrl: string }): Promise<{ accountId: string; url: string }> {
  let accountId = i.accountId ?? null;
  if (!accountId) {
    const a = await p.createConnectAccount({ email: i.party.email, partyId: i.party.id, country: i.country, idempotencyKey: `connect:${i.party.id}` });
    accountId = a.id;
    await db.rpc('connect_account_sync', { p: accountFacts(a, i.party.id) });
  }
  return { accountId, url: (await p.createAccountLink({ accountId, refreshUrl: i.refreshUrl, returnUrl: i.returnUrl })).url };
}
/** The return page: read the account from the processor and keep what it says (never trust the return URL itself). */
export async function connectRefresh(p: PaymentsAdapter, db: PaymentsDb, accountId: string, partyId?: string): Promise<{ payoutsEnabled: boolean; currentlyDue: string[] }> {
  const a = await p.retrieveConnectAccount(accountId);
  await db.rpc('connect_account_sync', { p: accountFacts(a, partyId ?? a.metadata.party_id ?? null) });
  return { payoutsEnabled: a.payoutsEnabled, currentlyDue: a.currentlyDue };
}
const accountFacts = (a: { id: string; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean; country: string | null; currentlyDue: string[]; disabledReason: string | null }, partyId: string | null) =>
  ({ account_id: a.id, party_id: partyId, charges_enabled: a.chargesEnabled, payouts_enabled: a.payoutsEnabled, details_submitted: a.detailsSubmitted, country: a.country, currently_due: a.currentlyDue, disabled_reason: a.disabledReason });

/** What the payee gets of a gross amount: the platform keeps a percentage (basis points) and a fixed fee. Whole cents;
 *  the rounding goes to the payee, and a fee above the gross leaves nothing to pay rather than a negative payout. */
export function payoutSplit(grossCents: number, feeBps: number, fixedFeeCents = 0): { payeeCents: number; platformCents: number } {
  if (!Number.isInteger(grossCents) || grossCents < 0 || !Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000 || !Number.isInteger(fixedFeeCents) || fixedFeeCents < 0) throw new Error('A payout split needs whole cents and a fee between 0 and 100%.');
  const platformCents = Math.min(grossCents, Math.floor((grossCents * feeBps) / 10_000) + fixedFeeCents);
  return { payeeCents: grossCents - platformCents, platformCents };
}
/** Owner rule 2026-11-24: cards run on Helcim only and Helcim has no Connect, so a payout whose hold has passed becomes
 *  an Admin To do (sql/manual-payout.sql.tmpl): the Admin sends the e-Transfer and marks the To do done, which records
 *  the payout as sent by hand. Run it from the tick in place of runPayouts. Returns how many To dos were added. */
export async function queueManualPayouts(db: PaymentsDb, o: { limit?: number } = {}): Promise<number> {
  return Number((await db.rpc<number>('payouts_manual_todos', { p_limit: o.limit ?? 50 })) ?? 0);
}
export interface PayoutRun { sent: number; failed: number; errors: Array<{ id: string; error: string }> }
interface ClaimedPayout { id: string; party_id: string; reference: string; amount_cents: number; currency: string; account_id: string; source_charge_id: string | null; idempotency_key: string }
/** The tick: send every payout whose hold window has passed. The database claims each one once; the transfer's
 *  idempotency key is the payout's id, so a run that died after Stripe answered sends nothing twice. A failure is
 *  recorded on that payout and never stops the others. */
export async function runPayouts(p: PaymentsAdapter, db: PaymentsDb, o: { limit?: number; fromCharge?: boolean } = {}): Promise<PayoutRun> {
  // Helcim has no Connect and cards may be off: payouts stay queued (none is claimed or failed) until a Connect provider runs
  if (p.name === 'helcim' || p.name === 'off') return { sent: 0, failed: 0, errors: [] };
  const due = (await db.rpc<ClaimedPayout[]>('payout_claim', { p_limit: o.limit ?? 20 })) ?? [];
  const out: PayoutRun = { sent: 0, failed: 0, errors: [] };
  for (const d of due) {
    try {
      const t = await p.createTransfer({ accountId: d.account_id, amountCents: Number(d.amount_cents), currency: d.currency, description: `Payout ${d.reference}`, metadata: { payout_id: d.id, reference: d.reference },
        idempotencyKey: d.idempotency_key, sourceChargeId: o.fromCharge ? d.source_charge_id ?? undefined : undefined, transferGroup: d.reference });
      await db.rpc('payout_sent', { p_id: d.id, p_transfer: t.id });
      out.sent++;
    } catch (e) {
      out.failed++; out.errors.push({ id: d.id, error: words(e) });
      await db.rpc('payout_failed', { p_id: d.id, p_error: words(e) }).catch(() => undefined);
    }
  }
  return out;
}
