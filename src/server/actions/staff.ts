'use server';
import type { ClaimMail } from '@almash/kit/claim';
import { sendClaimMail } from '@/server/claim';
import { revalidatePath } from 'next/cache';
import type { DoorCall } from '@almash/kit/src/db/door.ts';
import { captureHold, chargeCardOnFile } from '@almash/kit/src/payments/flows.ts';
import { api, Refusal, said } from '@/lib/db/repo';
import { addLeadEmail, sendLeadEmail, type LeadEmailResult } from '@almash/kit/email';
import { investorDeps } from '@/server/investor';
import { cardIn, payDb, payments } from '@/integrations/payments';
import { giveBack } from '@/server/deposit-hold';
import { asStaff, currentStaff } from '@/server/staff';
import { storage } from '@/integrations/storage';
import { sendAll, sendEmail } from '@/server/mail';
import { randomToken, sha256 } from '@almash/kit/src/auth/crypto.ts';
import type { Result } from '@/features/forms/Form';
import { afterCancel } from '@/server/cancel-mail';
import { SITE } from '@/lib/site-seo';
import { forgetGood } from '@/lib/last-good';
import { day, money, plural } from '@/lib/format';
import { QUOTE_FIELDS } from '@/features/staff/quote';
import { laterAt, torontoLocalToIso } from '@/lib/dates';

// Staff and Admin actions. Each one is a name on the door's allow-list; the database checks the role again.
const WRITES: Record<string, DoorCall> = {
  request_answer: 'ops_do', request_confirm: 'ops_do', listing_decide: 'ops_do', lister_decide: 'ops_do', account_suspend: 'ops_do', order_note: 'staff_do', request_message: 'staff_do',
  lead_take: 'staff_do', lead_give_back: 'staff_do', lead_outcome: 'staff_do', lead_assign: 'staff_do', lead_status: 'staff_do', lead_note: 'staff_do', todo_close: 'staff_do', todo_snooze: 'staff_do', todo_assign: 'staff_do', alert_read: 'staff_do',
  setting_set: 'admin_do', lister_field_set: 'admin_do', category_set: 'admin_do', owner_step_done: 'admin_do', prize_set: 'admin_do', game_kind_set: 'admin_do', gsc_disconnect: 'admin_do', listing_seo_set: 'staff_do', request_mark: 'ops_do', request_later: 'ops_do', commission_set: 'staff_do', fee_change_cancel: 'staff_do', lead_followup_send: 'staff_do', closed_day_set: 'admin_do', review_hide: 'staff_do', question_hide: 'staff_do', refund_ask: 'staff_do', refund_decide: 'admin_do', deposit_release: 'staff_do', deposit_clear: 'staff_do', deposit_change: 'staff_do', payout_hold: 'staff_do',
  // a quote, a change that waits for a yes, extra days, a request to pay, and a step put right (0291)
  request_offer: 'ops_do', request_propose: 'ops_do', request_propose_end: 'ops_do', request_extend: 'ops_do', request_collect: 'ops_do', request_step: 'ops_do',
  rental_cancel: 'ops_do', request_change: 'ops_do', request_change_send: 'ops_do', hold_set: 'staff_do', draft_close: 'staff_do', attribute_set: 'admin_do', content_save: 'admin_do', nav_set: 'admin_do',
  // R3: these screens sent names that were missing here, so their buttons answered "not available" (fixed)
  feature_grant: 'staff_do', feature_package_set: 'admin_do', plan_grant: 'admin_do', lister_package_set: 'admin_do', sponsored_stop: 'staff_do', store_set: 'staff_do', ad_credit: 'staff_do',
  permission_set: 'admin_do', privacy_decide: 'staff_do', claim_decide: 'staff_do', claim_capture: 'staff_do', checklist_save: 'staff_do',
  catalog_save: 'staff_do', catalog_decide: 'staff_do', catalog_photo_remove: 'staff_do', price_rule_save: 'staff_do', collection_save: 'staff_do', slide_save: 'staff_do', reco_save: 'staff_do',
  promo_save: 'staff_do', account_fraud: 'staff_do', account_person_only: 'staff_do', fees_default_set: 'staff_do', tax_rule_set: 'staff_do',
  wallet_credit: 'staff_do', gift_card_void: 'staff_do', fx_set: 'staff_do', sale_resolve: 'staff_do', checkout_step_save: 'admin_do', checkout_step_move: 'admin_do', ledger_entry: 'staff_do', ledger_period: 'staff_do', company_decide: 'staff_do', company_paid: 'staff_do', id_decide: 'staff_do', id_view: 'staff_do',
  // R48: charges, the terms notice, the social plan, duplicate leads
  terms_ack: 'staff_do', terms_publish: 'admin_do', social_decide: 'staff_do', lead_merge: 'staff_do',
  // R4: check-in visits on long rentals, the lister step pipeline (0086)
  checkin: 'staff_do', checkin_settings: 'admin_do', lister_nudge: 'staff_do', lister_step_override: 'admin_do',
  // REQ-088: lister payouts through Airwallex (0104)
  payout_bank_verify: 'admin_do', payout_approve: 'admin_do', payout_switch: 'admin_do', payout_release: 'admin_do', payout_cancel: 'admin_do',
  // an e-Transfer that arrived while cards are off (0133)
  etransfer_record: 'staff_do',
  // the bank's emails about them, one that did not work, and a payment put right (0277)
  bank_receipt_settle: 'staff_do', bank_receipt_switch: 'staff_do', etransfer_declined: 'staff_do', payment_fix: 'staff_do',
  // payments by hand, invoices to anyone, lister statements, expenses (0290)
  payment_hand: 'staff_do', invoice_do: 'staff_do', statement_do: 'staff_do', expense_do: 'staff_do',
  // REQ-031: notes about a rental shop, wanted requests (0129)
  shop_note_do: 'staff_do', shop_claim_do: 'staff_do', lead_call: 'staff_do', wanted_close: 'staff_do',
  // REQ-029: data checks (0113)
  data_check_answer: 'staff_do', data_check_remind: 'staff_do',
  // booked calls, one email to everybody, lead finders (0292)
  meeting_do: 'staff_do', promo_mail_do: 'staff_do', lead_finder_do: 'staff_do',
  // the item catalogue and the pages to refresh (0130)
  item_page_set: 'staff_do', item_model_set: 'staff_do', page_refresh_do: 'staff_do',
  // joined accounts, a lister's documents and the program terms (0293)
  account_join: 'admin_do', lister_document_decide: 'staff_do', program_terms_publish: 'admin_do'
};
type Notice = { code: string; to: string[]; data: Record<string, unknown> };
const BOOL = new Set(['approve', 'on', 'requires_approval', 'active', 'remove', 'hide', 'hold', 'required', 'is_filter', 'checked']);
export async function staffDo(fd: FormData): Promise<Result> {
  const s = await currentStaff();
  if (!s) return { ok: false, message: 'Your session ended. Sign in again from the hub.' };
  const name = String(fd.get('_do') ?? '');
  const call = WRITES[name];
  if (!call) return { ok: false, message: 'That action is not available.' };
  const p: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) {
    if (k.startsWith('_') || k.startsWith('$') || typeof v !== 'string') continue;
    p[k] = BOOL.has(k) ? v === 'true' || v === 'on' : v;
  }
  try {
    if (name === 'setting_set') { try { p.value = JSON.parse(String(fd.get('value_json') ?? p.value)); } catch { p.value = String(p.value ?? ''); } delete p.value_json; }
    // the privacy export link: the token goes only into the member's email; the database keeps its hash
    let token = '';
    if (name === 'privacy_decide' && p.do === 'complete') { token = randomToken(); p.token_sha256 = sha256(token); }
    // an ID image opens through a link that works for one minute; the database logs the view and keeps only the hash
    if (name === 'id_view') { token = randomToken(); p.token_sha256 = sha256(token); }
    if (name === 'checkin' && p.op === 'complete') { const items = fd.getAll('item').map(String); p.checklist = Object.fromEntries(items.map((i) => [i, fd.get(`ok:${i}`) === 'yes'])); p.damage_found = fd.get('damage') === 'on'; for (const k of Object.keys(p)) if (k.startsWith('ok:') || k === 'item' || k === 'damage') delete p[k]; }
    if (name === 'checkin_settings') { p.enabled = fd.get('enabled') === 'on'; p.checklist = String(fd.get('checklist') ?? '').split('\n').map((x) => x.trim()).filter(Boolean); }
    if (name === 'price_rule_save') p.weekdays = fd.getAll('weekdays').map(String).join(',');
    // an unticked box is not sent: no tick means nobody is emailed
    if (name === 'request_change') p.tell = fd.get('tell') === 'on';
    if (name === 'todo_snooze') p.until = new Date(Date.now() + Number(p.days ?? 1) * 86_400_000).toISOString();
    if (name === 'request_step' && (p.day || p.time)) { p.at = laterAt(p.day, p.time) ?? 'x'; delete p.day; delete p.time; }
    if (name === 'request_later') { p.at = laterAt(p.day, p.time) ?? ''; delete p.day; delete p.time; }
    if (name === 'content_save') p.publish_at = torontoLocalToIso(String(p.publish_at ?? '')) ?? '';
    if (name === 'category_set' && p.deposit !== undefined) { p.deposit_cents = Math.round(Number(p.deposit) * 100); delete p.deposit; }
    const r = await asStaff<Record<string, unknown>>(call, name, p);
    revalidatePath('/', 'layout');   // the public pages kept for five minutes show the save at once
    if (name === 'id_view') return { ok: true, message: 'Opening the image (the link works for one minute).', go: `/staff/id/${token}` };
    if (name === 'lead_take') return { ok: true, message: 'It is yours. Make contact now.', go: `/staff/leads/${String(r.id)}` };
    if (name === 'lead_call') { await sendAll(r.notices as Notice[]); return { ok: true, message: p.answer === 'yes' ? 'Saved. The renter has the good news, and everyone else is told it is taken.' : 'Saved. Try the next shop on the list.' }; }
    if (name === 'shop_claim_do') {
      forgetGood();
      await sendClaimMail(r.send as ClaimMail | undefined);
      return { ok: true, message: r.send ? (p.do === 'refuse' ? 'Refused. They get a short email.' : 'The link is on its way to them.') : p.do === 'undo' ? `Undone. ${String(r.business)} is unclaimed again and what they entered is removed.` : 'Done.' };
    }
    if (name === 'shop_note_do') forgetGood();
    if (name === 'shop_note_do') { const send = r.send as ClaimMail | undefined; await sendClaimMail(send); return { ok: true, message: send ? `The link is on its way to ${send.email}.` : p.do === 'photos' ? 'The photos are off Ajar. The shop stays.' : p.do === 'remove' ? 'The shop is off Ajar.' : 'Closed.' }; }
    if (name === 'catalog_photo_remove' && typeof r.key === 'string') await storage().delete(r.key).catch(() => null);
    // money actions: the database decides who may and how much, then the payment provider is asked, then the ledger records its answer
    // refunds: the database approves within the Finance limit at once (the tick sends it) or asks another Admin
    if (name === 'refund_ask') {
      if (r.status === 'waiting') { await sendEmail('staff_refund_approval', r.staff as string[], r); return { ok: true, message: 'Above the Finance limit: the other Admins are asked to approve it.' }; }
      return { ok: true, message: 'Approved. The refund goes to the card within a minute and the renter is emailed.' };
    }
    // an approved claim: the amount comes from the deposit hold (the rest is let go), then the ledger and the renter's email
    if (name === 'claim_capture') {
      const hold = Number(r.amount_cents ?? 0); const extra = Number(r.extra_cents ?? 0);
      if (hold > 0 && r.intent_id) await captureHold(payments().adapter, await payDb(), String(r.intent_id), hold);
      // the part the hold does not cover is charged to the card on file under the charge's own number
      let extraId: string | null = null; let extraError: string | null = null;
      if (extra > 0) {
        const x = await chargeCardOnFile(cardIn(String(r.currency)), await payDb(), { reference: String(r.number), partyId: String(r.party_id), card: { customerId: String(r.customer_id), paymentMethodId: String(r.method_id) },
          parts: [{ part: 'charge', openCents: extra }], description: `Ajar charge ${String(r.number)}`, chargeKey: `claim:${String(r.claim_id)}:${String(r.try)}` });
        if (x.ok) extraId = x.paymentId; else extraError = x.message;
      }
      const done = await api<{ notices: Notice[]; collected_cents: number }>('claim_captured', { claim_id: r.claim_id, hold_cents: hold, extra_payment_id: extraId, extra_error: extraError });
      await sendAll(done.notices);
      if (!done.collected_cents) return { ok: false, message: `Nothing was collected: ${extraError ?? 'the card on file was not charged'}. The renter can pay it from their rental page.` };
      return { ok: true, message: extraError ? 'The deposit hold was collected. The card on file was declined for the rest: the renter was emailed and can pay it from their rental page.' : 'Collected. The renter and the lister were emailed.' };
    }
    // an invoice with a held deposit: the part it needs is collected, then the books say what was collected and the invoice goes out
    if (name === 'invoice_do' && r.collect) {
      const c = r.collect as { intent_id: string | null; amount_cents: number };
      try { if (c.intent_id) await captureHold(payments().adapter, await payDb(), c.intent_id, c.amount_cents); } catch (e) {
        // only a hold the processor still has is a no: money it took and we did not hear about is finished with the next press
        const now = await payments().adapter.retrieveIntent(String(c.intent_id)).catch(() => null);
        await api('invoice_collected', { id: r.id, failed: !!now && now.status !== 'succeeded' });
        console.error(`deposit not collected for an invoice: ${e instanceof Error ? e.name : 'error'}`);
        return { ok: false, message: 'The card processor did not give us the deposit, so nothing was sent. Look at the deposit on the rental, then try again in two minutes.' };
      }
      const done = await api<{ notices: Notice[]; collected: boolean }>('invoice_collected', { id: r.id });
      await sendAll(done.notices);
      return done.collected ? { ok: true, message: 'The deposit was collected and the invoice was emailed.' } : { ok: false, message: 'The deposit was not collected yet. Press it again in two minutes.' };
    }
    if (name === 'refund_decide') return { ok: true, message: r.status === 'approved' ? 'Approved. The refund goes to the card within a minute.' : 'Declined. The person who asked can see it on the rental.' };
    if (name === 'rental_cancel') { await afterCancel(r as Parameters<typeof afterCancel>[0]); return { ok: true, message: r.refund_waiting ? 'Cancelled. The renter and the lister were emailed. The refund is above the Finance limit: another Admin approves it.' : 'Cancelled. The renter and the lister were emailed, and the refund is on its way.' }; }
    if (name === 'deposit_release') {
      await giveBack(String(r.id), String(r.intent_id));
      return { ok: true, message: 'The deposit hold was released.' };
    }
    // the emails that follow a staff decision, in the Ajar theme
    if (Array.isArray(r.notices)) await sendAll((r.notices as Notice[]).map((x) => (token && x.code === 'account_privacy_export_ready' ? { ...x, data: { ...x.data, token } } : x)));
    if (name === 'request_change') return { ok: true, message: `Saved. The new total is ${money(Number(r.total_cents), String(r.currency))}.${Number(r.due_cents) > 0 ? ` The renter still owes ${money(Number(r.due_cents), String(r.currency))}.` : ''} ${r.told ? 'The renter and the lister were emailed.' : 'Nobody was emailed.'}` };
    if (name === 'request_offer') return { ok: true, go: `/staff/requests/${String(p.id)}`, message: `Sent. The renter pays ${money(Number(r.total_cents), String(r.currency))} when they accept. The lister was told.` };
    if (name === 'request_collect') return { ok: true, message: `The renter was emailed to pay ${money(Number(r.cents), String(r.currency))}.` };
    if (r.planned && typeof r.starts_on === 'string') return { ok: true, message: `Planned for ${day(r.starts_on)}. Its listers get an email in about ten minutes.` };
    if (name === 'promo_mail_do' && p.do === 'approve') return { ok: true, message: `Approved. It goes to ${plural(Number(r.people), 'person', 'people')} on its day, from 10 a.m.` };
    if (name === 'lead_followup_send') return { ok: true, message: r.sent ? `Sent to ${plural(Number(r.sent), 'person', 'people')}.` : 'Nobody was left to ask.' };
    if (name === 'listing_decide') await sendEmail(r.status === 'published' ? 'listing_published' : 'listing_not_approved', String(r.email), r);
    if (name === 'lister_decide' && r.status === 'approved') await sendEmail('lister_approved', String(r.email), { first: String(r.name).split(' ')[0], published: r.published });
    if (name === 'request_confirm') await sendEmail('rent_request_confirmed', String(r.renter_email), r);
    if (name === 'request_answer') await sendEmail(r.status === 'accepted' ? 'rent_request_accepted' : r.status === 'declined' ? 'rent_request_declined' : 'renter_request_needs_info', String(r.renter_email), r);
    if (name === 'statement_do' && r.count === 0) return { ok: true, message: 'Nothing new to draft: no lister earned or was paid in that month, or an older draft waits to be sent.' };
    return { ok: true, message: String(fd.get('_done') ?? 'Done.'), ...(typeof r.go === 'string' ? { go: r.go } : {}) };
  } catch (e) { return { ok: false, message: said(e) }; }
}

type Booked = { id: string; number: string; title: string; renter_email: string; lister_email: string; low_units: Record<string, unknown> | null } & Record<string, unknown>;
/** Book it now: staff set up a rental for a renter who asked by phone or chat. It waits for the renter to sign and pay. */
export async function bookNow(fd: FormData): Promise<Result> {
  const s = await currentStaff();
  if (!s) return { ok: false, message: 'Your session ended. Sign in again from the hub.' };
  const g = (k: string) => String(fd.get(k) ?? '').trim();
  const missing = [...(g('slug') ? [] : ['Listing']), ...(g('renter_email') ? [] : ['Renter email']), ...(g('start') ? [] : ['First day']), ...(g('reason') ? [] : ['Why'])];
  if (missing.length) return { ok: false, missing };
  try {
    const r = await asStaff<Booked>('staff_do', 'book_now', { slug: g('slug'), renter_email: g('renter_email'), start: g('start'), end: g('end') || g('start'), units: g('units') || '1', start_time: g('start_time'), hours: g('hours'), price: g('price'), reason: g('reason'), message: g('message') });
    await Promise.all([sendEmail('renter_booked_by_team', r.renter_email, r), sendEmail('lister_booked_by_team', r.lister_email, r), r.low_units ? sendEmail('lister_low_units', String(r.low_units.email), r.low_units) : Promise.resolve()]);
    if (g('draft_id')) await asStaff('staff_do', 'draft_close', { id: g('draft_id') }).catch(() => null);
    return { ok: true, go: `/staff/requests/${r.id}?booked=1` };
  } catch (e) { return { ok: false, message: said(e) }; }
}
/** Keep a Book it now form to finish later (only the person who saved it sees it). */
export async function saveDraft(fd: FormData): Promise<Result> {
  const s = await currentStaff();
  if (!s) return { ok: false, message: 'Your session ended. Sign in again from the hub.' };
  const data: Record<string, string> = {};
  for (const k of ['slug', 'renter_email', 'start', 'end', 'units', 'start_time', 'hours', 'price', 'reason', 'message']) data[k] = String(fd.get(k) ?? '').slice(0, 1000);
  try {
    await asStaff('staff_do', 'draft_save', { id: String(fd.get('draft_id') ?? '') || null, kind: 'book_now', title: `${data.renter_email || 'Renter'}: ${data.slug || 'listing'}`.slice(0, 120), data });
    return { ok: true, go: '/staff/book?saved=1' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** Keep a half made quote to finish later (only the person who saved it sees it). */
export async function saveQuote(fd: FormData): Promise<Result> {
  if (!(await currentStaff())) return { ok: false, message: 'Your session ended. Sign in again from the hub.' };
  const g = (k: string) => String(fd.get(k) ?? '').slice(0, 2000);
  try {
    await asStaff('staff_do', 'draft_save', { id: g('draft_id') || null, kind: 'quote', title: g('title').slice(0, 120), data: { request_id: g('id'), ...Object.fromEntries(QUOTE_FIELDS.map((k) => [k, g(k)])) } });
    return { ok: true, go: `/staff/requests/${g('id')}/quote`, message: 'Draft saved. It is here when you come back.' };
  } catch (e) { return { ok: false, message: said(e) }; }
}

/** Email a lead from the site (kit lead-email): the email is made here, never in the browser. */
export async function emailLead(id: string, v: { subject: string; body: string }): Promise<LeadEmailResult> {
  const s = await currentStaff();
  if (!s) return { ok: false, message: 'Your session ended. Sign in again from the hub.' };
  return sendLeadEmail({ brand: investorDeps().brand, id, subject: v.subject, body: v.body, from: s.name, send: (p) => asStaff('staff_do', 'lead_email', p), refusal: (e) => (e instanceof Refusal ? e.message : null) });
}

/** The email address of a lead who left none, as they said it on the phone. */
export async function addLeadAddress(id: string, email: string): Promise<LeadEmailResult> {
  if (!(await currentStaff())) return { ok: false, message: 'Your session ended. Sign in again from the hub.' };
  return addLeadEmail({ id, email, save: (p) => asStaff('staff_do', 'lead_email_add', p), refusal: (e) => (e instanceof Refusal ? e.message : null) });
}
