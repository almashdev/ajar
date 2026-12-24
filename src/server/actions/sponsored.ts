'use server';
import { newLinkToken, linkTokenHash } from '@almash/kit/src/payments/paylink.ts';
import { ensureCustomer } from '@almash/kit/src/payments/flows.ts';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { payDb, payments } from '@/integrations/payments';
import { money } from '@/lib/format';
import type { Result } from '@/features/forms/Form';

// What a lister buys from Ajar: featured placement for a listing (by package), a top-up of the ad balance, a promoted
// listing paid per click (from the balance). A card purchase opens the same pay page as a rental; the balance pays
// at once. The database checks every amount and rule; while an Admin acts as a member these are refused.
const READ_ONLY = 'Payments, payouts and passwords are read-only while you act as a member.';
interface Begin { paid: boolean; number?: string; payreq_id: string; reference: string; amount_cents: number; currency: string; title: string; party: { id: string; email: string; name: string }; customer_id: string | null }

/** Start a purchase (kind ad_topup or featured; later kinds use the same path): paid now from the balance, or a pay link. */
export async function startPurchase(p: Record<string, string>, call: 'purchase_begin' | 'gift_card_begin' = 'purchase_begin'): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  if (!(await withinLimit('purchase', 20, '1 hour', a.id))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try {
    const token = newLinkToken();
    const b = await api<Begin>(call, { ...p, account_id: a.id, token_sha256: await linkTokenHash(token) });
    if (b.paid) return { ok: true, message: 'Paid from your ad balance. It is live now.' };
    const { adapter, provider } = payments(); const db = await payDb();
    if (provider === 'off') return { ok: true, go: `/pay/${token}` }; // cards off: the link opens with the e-Transfer steps
    const customerId = await ensureCustomer(adapter, db, b.party, b.customer_id);
    const intent = await adapter.createIntent({ amountCents: b.amount_cents, currency: b.currency, customerId, capture: 'manual', saveCard: true, description: `Ajar ${b.title}`.slice(0, 200),
      metadata: { reference: b.reference, payment_request_id: b.payreq_id, purpose: 'link_charge' }, idempotencyKey: `payreq:${b.payreq_id}` });
    await db.rpc('payreq_attach', { p_id: b.payreq_id, p_intent: intent.id });
    return { ok: true, go: `/pay/${token}` };
  } catch (e) { return { ok: false, message: said(e, 'That could not be started. Try again in a moment.') }; }
}
const pick = (fd: FormData, keys: string[]) => Object.fromEntries(keys.map((k) => [k, String(fd.get(k) ?? '')]));
export async function buyFeatured(fd: FormData): Promise<Result> { return startPurchase({ kind: 'featured', ...pick(fd, ['listing_id', 'package', 'pay']) }); }
/** A gift card for someone else: the same pay page; the database checks the amount, the email and the day. */
export async function buyGiftCard(fd: FormData): Promise<Result> { return startPurchase(pick(fd, ['amount', 'recipient_name', 'recipient_email', 'message', 'send_on']), 'gift_card_begin'); }
/** Add a gift card code to my wallet. Few tries, so codes cannot be guessed. */
export async function useGiftCard(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  if (!(await withinLimit('gift-code', 10, '1 hour', a.id)) || !(await withinLimit('gift-code-net', 30, '1 hour'))) return { ok: false, message: 'Too many tries. Wait an hour, or write to our team.' };
  try {
    const r = await api<{ amount_cents: number; balance_cents: number }>('gift_card_use', { account_id: a.id, code: String(fd.get('code') ?? '').slice(0, 40) });
    return { ok: true, message: `${money(r.amount_cents)} added. Your wallet now holds ${money(r.balance_cents)}.` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function topUpAds(fd: FormData): Promise<Result> { return startPurchase({ kind: 'ad_topup', ...pick(fd, ['amount']) }); }

/** Create or change a promoted listing, or pause, resume or end it. */
export async function savePromo(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: READ_ONLY };
  try {
    const r = await api<{ ok: boolean; showing?: boolean }>('promo_save', { account_id: a.id, ...pick(fd, ['what', 'id', 'listing_id', 'bid', 'daily_cap', 'budget']) });
    const what = String(fd.get('what') ?? 'save');
    return { ok: true, message: what === 'pause' ? 'Paused.' : what === 'resume' ? 'Showing again.' : what === 'end' ? 'Ended.' : r.showing ? 'Saved. Your listing is promoted now.' : 'Saved. It shows once your ad balance covers a click.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
