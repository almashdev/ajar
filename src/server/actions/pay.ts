'use server';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { completeSignature, createSignRequest } from '@almash/kit/src/esign/flow.ts';
import { signatureCheck } from '@almash/kit/src/esign/content.ts';
import { esign } from '@/integrations/esign';
import { isLinkToken, newLinkToken, linkTokenHash } from '@almash/kit/src/payments/paylink.ts';
import { connectOnboarding, connectRefresh, ensureCustomer, payLinkFacts, payLinkTrouble, settlePayLink } from '@almash/kit/src/payments/flows.ts';
import type { FakePayments } from '@almash/kit/src/payments/fake.ts';
import { api, said } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { currentAccount, withinLimit } from '@/server/account';
import { cardRefused, payDb, payments, paymentsReady } from '@/integrations/payments';
import { placeHold, type HoldDue } from '@/server/deposit-hold';
import { encryptField, fieldKeysFromEnv, last4 } from '@almash/kit/src/security/field-crypto.ts';
import { clientIp } from '@/lib/identity';
import type { Result } from '@/features/forms/Form';

// Paying a rental and getting paid for one. The renter pays an accepted rental on one page (the card goes to the
// payment provider's own frame, never to this server) and the rental is booked at once. The lister connects a payout
// account with the provider and withdraws what closed rentals earned.
const READ_ONLY = 'Payments, payouts and passwords are read-only while you act as a member.';
interface Begin { payreq_id: string; reference: string; amount_cents: number; kind: 'charge' | 'setup'; plan: string; currency: string; title: string; party: { id: string; email: string; name: string }; customer_id: string | null }

/** Start paying: one pay link for the whole rental, then the pay page. */
export async function startPayment(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  if (!(await withinLimit('pay', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try {
    const { adapter, provider } = payments(); const db = await payDb();
    // monthly payments, cash at pickup and a company invoice all keep a card on file, so they wait until cards are back
    if (provider === 'off' && String(fd.get('plan') ?? 'full') !== 'full') return { ok: false, message: 'Card payments are paused, so this rental is paid in full by e-Transfer for now. Choose "Pay in full".' };
    const token = newLinkToken();
    // how to pay (in full, monthly, or cash at pickup) and whether wallet credit goes first: the database checks both
    const b = await api<Begin>('pay_begin', { account_id: a.id, id: String(fd.get('id')), token_sha256: await linkTokenHash(token), plan: String(fd.get('plan') ?? 'full'), use_wallet: fd.get('use_wallet') !== 'false' && fd.get('use_wallet') !== null });
    // cards off: the link opens with the Interac e-Transfer steps instead of a card (no intent is made)
    if (provider === 'off') return { ok: true, go: `/pay/${token}` };
    const customerId = await ensureCustomer(adapter, db, b.party, b.customer_id);
    // cash at pickup: the card is only saved (for the deposit hold), nothing is charged
    const intent = b.kind === 'setup' ? await adapter.createCardSetup({ customerId, description: `Card on file: Ajar rental ${b.reference}`, metadata: { reference: b.reference, payment_request_id: b.payreq_id, purpose: 'link_setup' }, idempotencyKey: `payreq:${b.payreq_id}` })
    // authorized first (manual capture) and captured when it settles; the card is kept on file for the deposit hold
    : await adapter.createIntent({ amountCents: b.amount_cents, currency: b.currency, customerId, capture: 'manual', saveCard: true, description: `Ajar rental ${b.reference}`,
      metadata: { reference: b.reference, payment_request_id: b.payreq_id, purpose: 'link_charge' }, idempotencyKey: `payreq:${b.payreq_id}`, transferGroup: b.reference });
    await db.rpc('payreq_attach', { p_id: b.payreq_id, p_intent: intent.id });
    return { ok: true, go: `/pay/${token}` };
  } catch (e) {
    // paid in another tab: the rental page shows it
    const v = await api<{ request: { status: string } } | null>('request_view', { account_id: a.id, id: String(fd.get('id')) }).catch(() => null);
    if (v && ['confirmed', 'active', 'returned', 'closed'].includes(v.request.status)) return { ok: true, go: `/account/requests/${String(fd.get('id'))}` };
    return { ok: false, message: said(e, 'Payment could not be started. Try again in a moment.') };
  }
}
/** Pay one row of "Still to pay": the database works out the amount now and closes the renter's earlier link for it. */
export async function payOwed(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  if (!(await withinLimit('pay', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try {
    const { adapter, provider } = payments(); const db = await payDb();
    const token = newLinkToken();
    const b = await api<Begin & { request_id: string | null; nothing?: boolean }>('owed_begin', { account_id: a.id, reference: String(fd.get('reference')), token_sha256: await linkTokenHash(token) });
    if (b.nothing) return { ok: true, go: b.request_id ? `/account/requests/${b.request_id}?paid=1` : '/account/orders' };
    if (provider === 'off') return { ok: true, go: `/pay/${token}` };
    const intent = await adapter.createIntent({ amountCents: b.amount_cents, currency: b.currency, customerId: await ensureCustomer(adapter, db, b.party, b.customer_id), capture: 'manual', saveCard: true, description: `Ajar payment ${b.reference}`,
      metadata: { reference: b.reference, payment_request_id: b.payreq_id, purpose: 'link_charge' }, idempotencyKey: `payreq:${b.payreq_id}`, transferGroup: b.reference });
    await db.rpc('payreq_attach', { p_id: b.payreq_id, p_intent: intent.id });
    return { ok: true, go: `/pay/${token}` };
  } catch (e) { return { ok: false, message: said(e, 'Payment could not be started. Try again in a moment.') }; }
}
/** The renter places the deposit hold (REQ-112): the card on file again, or another card, which is saved on the card page first. */
export async function placeDeposit(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  if (!(await withinLimit('pay', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  if (!paymentsReady()) return { ok: false, message: 'Card payments are paused right now. Write to us and we help you with the deposit.' };
  const id = String(fd.get('id')), how = fd.get('how') === 'other' ? 'other' : 'same';
  try {
    if (how === 'same') {
      const h = await api<HoldDue | { nothing: true }>('hold_begin', { account_id: a.id, id, how });
      const ok = 'nothing' in h ? true : await placeHold(h, 'renter');
      return ok ? { ok: true, message: 'The deposit is held. Nothing was charged.' } : { ok: false, message: ok === null ? 'The bank did not answer. We try again by ourselves in a few minutes.' : 'Your bank said no. Check that the card has room for the deposit, or use another card.' };
    }
    const token = newLinkToken(), { adapter } = payments(), db = await payDb();
    const b = await api<{ nothing: true } | { payreq_id: string; reference: string; party: { id: string; email: string; name: string }; customer_id: string | null }>('hold_begin', { account_id: a.id, id, how, token_sha256: await linkTokenHash(token) });
    if ('nothing' in b) return { ok: true, message: 'Nothing is left to do for the deposit.' };
    const intent = await adapter.createCardSetup({ customerId: await ensureCustomer(adapter, db, b.party, b.customer_id), description: `Card for the deposit: Ajar rental ${b.reference}`, metadata: { reference: b.reference, payment_request_id: b.payreq_id, purpose: 'link_setup' }, idempotencyKey: `payreq:${b.payreq_id}` });
    await db.rpc('payreq_attach', { p_id: b.payreq_id, p_intent: intent.id });
    return { ok: true, go: `/pay/${token}` };
  } catch (e) { return { ok: false, message: said(e, 'That could not be started. Try again in a moment.') }; }
}
/** After the card was confirmed in the provider's frame (and from the pay page's return): read the payment from the provider and book. */
export async function settlePayment(token: string): Promise<Result> {
  if (!(await withinLimit('pay-settle', 60, '1 hour'))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try {
    const db = await payDb();
    const f = await payLinkFacts(db, token);
    if (!f) return { ok: false, message: 'This payment link is not valid.' };
    if (f.status === 'paid') return { ok: true, go: `/pay/${token}` };
    if (f.status !== 'open') return { ok: false, message: 'This payment link has expired. Start again from your rental.' };
    const r = await settlePayLink(payments().adapter, db, f);
    if (!r.ok) return { ok: false, message: r.message };
    // another card for the deposit: the hold is asked on it at once (the job asks with the same key when this page is closed first)
    const h = await api<HoldDue | { nothing: true } | null>('hold_card_saved', { token_sha256: await linkTokenHash(token) });
    if (h && !('nothing' in h)) await placeHold(h, 'renter').catch(() => null);
    return { ok: true, go: `/pay/${token}` };
  } catch (e) { return { ok: false, message: said(e, 'The payment could not be confirmed. Nothing was charged twice; try again.') }; }
}
/** The card form did not open in the payer's browser: staff hear of it once for each payment, while its link is open. */
export async function cardFormTrouble(token: string, what: string): Promise<void> {
  if (await withinLimit('card-trouble', 10, '1 hour')) await payLinkTrouble(await payDb(), token, what, cardRefused);
}
/** The payer sent the e-Transfer: Finance gets one to-do to look for it. Nothing is booked until Finance records it. */
export async function etransferSent(fd: FormData): Promise<Result> {
  const token = String(fd.get('token') ?? '');
  if (!isLinkToken(token)) return { ok: false, message: 'This payment link is not valid.' };
  if (!(await withinLimit('etransfer-sent', 10, '1 hour'))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try {
    const r = await api<{ paid: boolean }>('etransfer_sent', { token_sha256: await linkTokenHash(token) });
    return { ok: true, message: r.paid ? 'This is already paid. Thank you.' : 'Thank you. Our team looks for it and emails you when it arrives.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** Tests and local work only: the fake provider plays the provider's card frame. Refused when the provider is real. */
export async function payWithTestCard(fd: FormData): Promise<Result> {
  const { adapter, mode } = payments();
  if (mode !== 'fake') return { ok: false, message: 'That action is not available.' };
  const token = String(fd.get('token') ?? '');
  const f = await payLinkFacts(await payDb(), token);
  if (!f?.intent_id || f.status !== 'open') return { ok: false, message: 'This payment link is not open.' };
  try { await (adapter as FakePayments).confirm(f.intent_id, { number: String(fd.get('card') ?? '4242424242424242') }); } catch (e) { return { ok: false, message: e instanceof Error ? e.message : 'The card was declined.' }; }
  return settlePayment(token);
}

/** The lister sets up (or continues setting up) the payout account with the payment provider. */
export async function startPayoutSetup(): Promise<void> {
  const a = await currentAccount();
  if (!a) redirect('/sign-in?next=/account/payouts');
  if (a.acting) redirect('/account/payouts?read_only=1');
  const b = await api<{ account: { account_id: string } | null; party: { id: string; email: string; name: string } }>('balance', { account_id: a.id });
  const { adapter, mode } = payments(); const db = await payDb();
  // owner rule 2026-11-24: no payout accounts with a card processor: payouts go by e-Transfer, sent by the team
  if (mode !== 'fake') redirect('/account/payouts');
  const r = await connectOnboarding(adapter, db, { party: b.party, accountId: b.account?.account_id ?? null, country: 'CA', refreshUrl: `${appUrl()}/account/payouts`, returnUrl: `${appUrl()}/account/payouts?back=1` });
  // the fake provider has no hosted form: the account is finished at once
  if (mode === 'fake') { await (adapter as FakePayments).completeOnboarding(r.accountId); await connectRefresh(adapter, db, r.accountId, a.id); redirect('/account/payouts?back=1'); }
  redirect(r.url);
}
export async function withdraw(): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  try {
    const r = await api<{ payouts: number; amount_cents: number; account_ready: boolean }>('withdraw', { account_id: a.id });
    return { ok: true, message: r.account_ready ? 'Your withdrawal is on its way. It reaches your bank in a few business days.' : 'Your withdrawal is queued. It is sent as soon as your payout account is set up.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** The rental terms (YP-15), signed on the pay page before the card shows. The text shown is built from the rental's
 *  values at that moment; the sign request keeps those values and the hash of what was shown, and the signature is
 *  accepted only for that same hash. The signed PDF is made by the tick and both sides are emailed. */
export async function signRentalTerms(fd: FormData): Promise<Result> {
  const token = String(fd.get('token') ?? '');
  if (!isLinkToken(token)) return { ok: false, message: 'This payment link is not valid.' };
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  if (!(await withinLimit('sign', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  const name = String(fd.get('signed_name') ?? '').trim(), consent = fd.get('consent') === 'on', shown = String(fd.get('content_sha256') ?? '');
  const missing = [...(name ? [] : ['Your full name']), ...(consent ? [] : ['The box to sign electronically'])];
  if (missing.length) return { ok: false, missing };
  try {
    const t = await api<{ number: string; subject: string; party_id: string; signer_name: string; signer_email: string; fields: Record<string, string>; signed: boolean }>('terms_begin', { token_sha256: await linkTokenHash(token) });
    if (t.party_id !== a.id) return { ok: false, message: 'Sign in as the renter of this rental to sign.' };
    if (t.signed) return { ok: true, go: `/pay/${token}` };
    const check = signatureCheck({ method: 'typed', signedName: name, signerName: t.signer_name, consent });
    if (!check.ok) return { ok: false, message: check.message };
    const db = await esign();
    const r = await createSignRequest(db, { kind: 'rental_terms', subject: t.subject, partyId: t.party_id, signerName: t.signer_name, signerEmail: t.signer_email, fields: t.fields, expiresIn: '1 day' });
    if (r.contentSha256 !== shown) return { ok: false, message: 'The terms changed while the page was open. Read them again and sign.', go: `/pay/${token}` };
    const h = await headers();
    const done = await completeSignature(db, r.token, { signer_name: t.signer_name }, { method: 'typed', signedName: name, consent, contentSha256: shown,
      ip: ((ip) => (ip === 'unknown' ? null : ip))(clientIp(h)), userAgent: h.get('user-agent')?.slice(0, 300) ?? null });
    if (!done.ok) return { ok: false, message: done.message };
    return { ok: true, go: `/pay/${token}` };
  } catch (e) { return { ok: false, message: said(e, 'The terms could not be signed. Try again in a moment.') }; }
}

/** The lister's bank account for payouts (REQ-088). The number is encrypted here before it reaches the database; only the
 *  last four digits are ever shown again. An Admin verifies the account before any payout uses it. */
export async function bankSave(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  const digits = String(fd.get('account_no') ?? '').replace(/\D/g, '');
  let enc = '';
  if (digits.length >= 7 && digits.length <= 12) {
    try { enc = await encryptField(digits, fieldKeysFromEnv(process.env)); } catch { return { ok: false, message: 'Bank details cannot be saved right now. Please try again later.' }; }
  }
  try {
    await api('bank_save', { account_id: a.id, account_holder: String(fd.get('holder') ?? ''), institution_no: String(fd.get('institution_no') ?? ''), transit_no: String(fd.get('transit_no') ?? ''), account_no: enc, account_last4: enc ? last4(digits) : '' });
    return { ok: true, message: 'Saved. Our team checks it with you before payouts use it.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
