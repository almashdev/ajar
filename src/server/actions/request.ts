'use server';
import { api, said } from '@/lib/db/repo';
import { currentAccount, withinLimit } from '@/server/account';
import { storeHost } from '@/server/store';
import { sendAll, sendEmail, type Notice } from '@/server/mail';
import { afterCancel, type Cancelled } from '@/server/cancel-mail';
import type { Result } from '@/features/forms/Form';

// Rent requests: send, answer (signed in or by the email link), reply, cancel. Each step emails the other side;
// neither side ever gets the other's contact details.
type Sent = { id: string; number: string; token: string; title: string; renter_email: string; renter_first: string; lister_email: string; lister_first: string; staff: string[] } & Record<string, unknown>;
type Answered = { id: string; number: string; status: string; title: string; renter_email: string; renter_first: string; note: string | null; staff: string[] } & Record<string, unknown>;

export async function sendRequest(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  const slug = String(fd.get('slug') ?? '');
  if (!a) return { ok: true, go: `/sign-in?next=${encodeURIComponent(`/listing/${slug}`)}` };
  if (!(await withinLimit('request', 10, '1 hour', a.id))) return { ok: false, message: 'That is a lot of requests. Wait a while and try again.' };
  const start = String(fd.get('start') ?? ''), hours = String(fd.get('hours') ?? ''), start_time = String(fd.get('start_time') ?? '');
  const hourly = !!(hours || start_time), end = hourly ? start : String(fd.get('end') ?? '');
  const missing = hourly ? [...(start ? [] : ['Day']), ...(start_time ? [] : ['Start time']), ...(hours ? [] : ['Hours'])] : [...(start ? [] : ['First day']), ...(end ? [] : ['Last day'])];
  if (missing.length) return { ok: false, missing };
  try {
    const r = await api<NewRequest>('request_create', { slug, account_id: a.id, start, end, units: String(fd.get('units') ?? '1'), start_time, hours, message: String(fd.get('message') ?? '').slice(0, 2000), how: fd.get('how') === 'request' ? 'request' : 'instant',
      addons: addonsOf(fd), promo: String(fd.get('promo') ?? '').trim().slice(0, 24), ...tipOf(fd), handoff: String(fd.get('handoff') ?? 'pickup'), handoff_address: String(fd.get('handoff_address') ?? '').slice(0, 300), handoff_postal: String(fd.get('handoff_postal') ?? '').slice(0, 10),
      answers: Object.fromEntries([...fd.entries()].filter(([k, v]) => k.startsWith('step_') && typeof v === 'string').map(([k, v]) => [k.slice(5), String(v).slice(0, 2000)])) });
    await announce(r, a.id);
    return { ok: true, go: `/account/requests/${r.id}?sent=1` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
type NewRequest = Sent & { instant: boolean; low_units: Record<string, unknown> | null };
/** A new request: on a store it belongs to that store, and both sides and the team are emailed. */
async function announce(r: NewRequest, accountId: string): Promise<void> {
  const host = await storeHost();
  if (host) await api('request_store_set', { host, id: r.id, account_id: accountId });
  if (r.instant) await Promise.all([sendEmail('rent_request_accepted', r.renter_email, r), sendEmail('lister_booking_new', r.lister_email, r), sendEmail('staff_request_accepted', r.staff, r), lowUnits(r.low_units)]);
  else await Promise.all([sendEmail('rent_request_received', r.renter_email, r), sendEmail('lister_rent_request_new', r.lister_email, r), sendEmail('staff_rent_request_new', r.staff, r)]);
}
/** The same request again, in one tap: after an offer that ended, a no, or a cancellation. */
export async function askAgain(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: 'Sending requests is read-only while you act as a member.' };
  if (!(await withinLimit('request', 10, '1 hour', a.id))) return { ok: false, message: 'That is a lot of requests. Wait a while and try again.' };
  try {
    const r = await api<NewRequest>('request_again', { account_id: a.id, id: String(fd.get('id')) });
    await announce(r, a.id);
    return { ok: true, go: `/account/requests/${r.id}?sent=1` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The add-ons ticked on the rent form, as { id: how many } (fields addon_<id>). */
const addonsOf = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([k, v]) => /^addon_[0-9a-f-]{36}$/.test(k) && typeof v === 'string' && /^\d{1,2}$/.test(v) && v !== '0').map(([k, v]) => [k.slice(6), String(v)]));
/** The tip on the rent form: a percent from the list, an amount, or none. */
const tipOf = (fd: FormData) => { const c = String(fd.get('tip_choice') ?? 'none'); return /^\d{1,3}$/.test(c) ? { tip_percent: c } : c === 'custom' ? { tip: String(fd.get('tip_amount') ?? '').slice(0, 12) } : {}; };
const lowUnits = async (l: Record<string, unknown> | null | undefined) => { if (l) await sendEmail('lister_low_units', String(l.email), l); };
/** The price of a rental for the renter, as they choose days or hours (the renter's side only). */
export interface QuoteOk { days: number; billable_days: number | null; hours: string | null; units: number; price_adjust_percent?: number; subtotal_cents: number; renter_fee_cents: number; tax_cents: number; total_cents: number; deposit_cents: number; currency: string; free_units: number; closed: string[]; rental_cents?: number; addons?: Array<{ id: string; name: string; qty: number; cents: number }>; addons_cents?: number; tip_cents?: number; /** when the days are taken: the nearest free ones, and similar items that are available */ near?: Array<{ start: string; end: string }>; like?: Array<{ slug: string; title: string; price_day_cents: number; currency: string }> }
export type Quote = QuoteOk | { error: string };
export async function priceFor(p: { slug: string; start: string; end: string; units: string; hours: string; addons?: Record<string, number>; tip_percent?: string; tip?: string }): Promise<Quote | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.start) || !/^\d{4}-\d{2}-\d{2}$/.test(p.end)) return null;
  if (!(await withinLimit('quote', 240, '1 hour'))) return { error: 'Too many tries. Wait a while.' };
  try { return (await api<QuoteOk | null>('quote', { slug: p.slug.slice(0, 120), start: p.start, end: p.end, units: p.units, hours: p.hours, tip_percent: /^\d{1,3}$/.test(p.tip_percent ?? '') ? p.tip_percent : '', tip: String(p.tip ?? '').slice(0, 12),
    addons: Object.fromEntries(Object.entries(p.addons ?? {}).filter(([k, v]) => /^[0-9a-f-]{36}$/.test(k) && Number.isInteger(v) && v > 0 && v <= 50).slice(0, 20).map(([k, v]) => [k, String(v)])) })) ?? { error: 'Those dates cannot be priced. Check them and try again.' }; } catch (e) { return { error: said(e) }; }
}
/** The lister takes back an offer nobody has answered: the days are available again and the renter is told. */
export async function withdrawOffer(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<{ notices: Notice[] }>('request_offer_withdraw', { account_id: a.id, id: String(fd.get('id')), note: String(fd.get('note') ?? '').slice(0, 500) });
    await sendAll(r.notices);
    return { ok: true, message: 'Taken back. The renter has been told and the days are available again.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
async function afterAnswer(r: Answered & { low_units?: Record<string, unknown> | null }) {
  if (r.status === 'accepted') await Promise.all([sendEmail('rent_request_accepted', r.renter_email, r), sendEmail('staff_request_accepted', r.staff, r), lowUnits(r.low_units)]);
  else if (r.status === 'declined') await sendEmail('rent_request_declined', r.renter_email, r);
  else await sendEmail('renter_request_needs_info', r.renter_email, r);
}
export async function answerRequest(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await afterAnswer(await api<Answered>('request_answer', { account_id: a.id, id: String(fd.get('id')), action: String(fd.get('action')), note: String(fd.get('note') ?? '') })); return { ok: true, message: 'Sent. The renter has been told.' }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
export async function answerByToken(fd: FormData): Promise<Result> {
  if (!(await withinLimit('answer', 20, '1 hour'))) return { ok: false, message: 'Too many tries. Wait a while.' };
  try { await afterAnswer(await api<Answered>('request_answer_token', { token: String(fd.get('token')), action: String(fd.get('action')), note: String(fd.get('note') ?? '') })); return { ok: true, go: '/answer/done' }; }
  catch (e) { return { ok: false, message: said(e) }; }
}
export async function replyRequest(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (!(await withinLimit('message', 60, '1 hour', a.id))) return { ok: false, message: 'That is a lot of messages. Wait a while.' };
  try {
    const r = await api<{ id: string; title: string; from: string; to_email: string; to_first: string; lister_email: string; message: string }>('request_reply', { account_id: a.id, id: String(fd.get('id')), body: String(fd.get('body') ?? '') });
    await sendEmail(r.from === 'renter' ? 'lister_request_reply' : 'renter_request_message', r.to_email, r);
    return { ok: true, message: 'Sent.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The lister offers other days or another price. */
export async function offerRequest(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const r = await api<Record<string, unknown>>('request_offer', { account_id: a.id, id: String(fd.get('id')), start: String(fd.get('start') ?? ''), end: String(fd.get('end') ?? ''), price: String(fd.get('price') ?? ''), note: String(fd.get('note') ?? '') });
    if (r.check) return { ok: false, message: String(r.check) };   // far below the listing: asked once, sent the second time
    await sendEmail('rent_offer_ready', String(r.renter_email), r);
    return { ok: true, message: r.changed ? 'The renter has your new offer. The one before it no longer counts.' : 'Your offer was sent to the renter.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function answerOffer(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    const accept = fd.get('accept') === 'true';
    const r = await api<Record<string, unknown> & { staff: string[]; low_units: Record<string, unknown> | null }>('request_offer_answer', { account_id: a.id, id: String(fd.get('id')), accept, ...(fd.get('offer_id') ? { offer_id: String(fd.get('offer_id')) } : {}) });
    await Promise.all([sendEmail(accept ? 'rent_offer_accepted' : 'rent_offer_declined', String(r.lister_email), r), accept ? sendEmail('staff_request_accepted', r.staff, r) : null, lowUnits(r.low_units)]);
    return { ok: true, message: accept ? 'Accepted. Sign the rental terms and pay on your rental page to book it.' : 'You declined the offer.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** The lister marks a rental picked up or returned. */
export async function markRental(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await api('request_mark', { account_id: a.id, id: String(fd.get('id')), what: String(fd.get('what')) }); return { ok: true, message: 'Saved.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
export async function reviewRental(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try {
    if (fd.get('reply_to')) { await api('review_reply', { account_id: a.id, id: String(fd.get('reply_to')), body: String(fd.get('body') ?? '') }); return { ok: true, message: 'Your reply is public now.' }; }
    const r = await api<Record<string, unknown>>('review_create', { account_id: a.id, id: String(fd.get('id')), rating: String(fd.get('rating') ?? ''), body: String(fd.get('body') ?? '') });
    await sendEmail('lister_review_received', String(r.lister_email), r);
    return { ok: true, message: 'Thank you. Your review shows once the lister rates you too, or after 14 days.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
export async function cancelRequest(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  try { await api('request_cancel', { account_id: a.id, id: String(fd.get('id')) }); return { ok: true, message: 'Your request is cancelled.' }; } catch (e) { return { ok: false, message: said(e) }; }
}
/** Cancel a confirmed rental: the renter by the refund tiers, the lister with a reason (the renter gets everything back). */
export async function cancelRental(fd: FormData): Promise<Result> {
  const a = await currentAccount();
  if (!a) return { ok: false, message: 'Sign in to continue.' };
  if (a.acting) return { ok: false, message: 'Cancelling is read-only while you act as a member. Cancel from the staff portal.' };
  try {
    const r = await api<Cancelled>('rental_cancel', { account_id: a.id, id: String(fd.get('id')), reason: String(fd.get('reason') ?? '').slice(0, 1000) });
    await afterCancel(r);
    return { ok: true, message: r.by === 'renter' ? 'Your rental is cancelled. Check your email for the refund.' : 'The rental is cancelled. The renter gets everything back.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}
