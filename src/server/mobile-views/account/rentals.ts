import { stop } from '@almash/kit/time';
import { directionsTo } from '@almash/kit/native-app/directions';
import type { Block, Field } from '@almash/kit/native-app/view';
import { api, said } from '@/lib/db/repo';
import { STATUS_WORDS, dayRange, endSentence, money, plural, when, day } from '@/lib/format';
import { POST as uploadRoute } from '@/app/api/upload/route';
import { POST as evidenceRoute } from '@/app/api/evidence/route';
import type { LastReturn } from '@/features/handover/Results';
import { CLAIM_KIND } from '@/features/handover/words';
import { moneyLines, type Money } from '@/features/pay/RentalMoney';
import { isOver } from '@/features/rentals/next';
import { owedOn, stillToPay } from '@/server/owed';
import { owedBlocks } from '@almash/kit/payments/owed';
import { todayToronto } from '@/features/games/rules';
import { answerOffer, answerRequest, askAgain, cancelRequest, markRental, offerRequest, replyRequest, reviewRental, withdrawOffer } from '@/server/actions/request';
import { blockOf } from '@/server/blocks';
import { requestShip } from '@/server/actions/shipping';
import { tipSet } from '@/server/actions/tips';
import { checkinPick, claimAnswer, claimNote, claimOpen, claimWithdraw, changeAnswer, changePropose, extensionAnswer, extensionAsk, memberBlock, rateRenter, rentalLater, rentalProblem } from '@/server/actions/trust';
import { handoverSerial } from '@/server/actions/serial';
import { serialWords } from '@/features/handover/serial-words';
import { finishVisit, saveCheck, useLastReturn as fromLastReturn } from '@/server/handover';
import { appUrl } from '@/lib/env';
import { CONSENT_TEXT } from '@almash/kit/src/esign/content.ts';
import { isLinkToken, linkTokenHash } from '@almash/kit/src/payments/paylink.ts';
import { idStep } from '@/features/rentals/next';
import { PROBLEMS, PROBLEM_STEPS, extensionLead, extensionState, laterLead, problemLead, type RentalBack } from '@/features/rentals/problem';
import { changeAsk, changeDays, changeLead, changeMoney, changeState, changeWho, changeYes, priceWords, type ChangePrice, type ChangeView } from '@/features/rentals/change';
import { signRentalTerms, startPayment } from '@/server/actions/pay';
import { rentalTerms } from '@/server/rental-terms';
import { holdButtons, holdWords, type Ready } from '@/features/rentals/deposit';
import { readyBlocks } from '../ready';
import { button, date, download, file, finish, form, gone, id, long, me, onWebsite, photo, pictures, refuse, run, select, text, toggle, upload, view, waits, amount, only } from './common';

interface R { id: string; number: string; status: string; start_date: string; end_date: string; days: number; billable_days: number | null; units: number; hours: string | null; start_at: string | null; subtotal_cents: number; currency: string; title: string; slug: string;
  other_first: string; other_verified: boolean; pickup_area?: string; instant: boolean; renter_fee_cents?: number; tax_cents?: number; total_cents?: number; deposit_cents?: number; commission_cents?: number; commission_bps?: number; lister_earnings_cents?: number }
interface View { role: 'lister' | 'renter'; request: R; back?: RentalBack | null; offer: { id: string; start_date: string; end_date: string; subtotal_cents: number; note: string | null; expires_at: string } | null; review: { id: string; rating: number; body: string; reply: string | null } | null;
  messages: Array<{ from: string; body: string; at: string }>; answers?: Array<{ label: string; value: string }>; addons?: Array<{ id: string; name: string; qty: number; cents: number }>; discount?: { code: string; cents: number } | null;
  tip?: { on: boolean; percents: number[]; checkout_cents: number; percent: number | null; after: Array<{ number: string; cents: number; paid_at: string }>; can_add: boolean };
  handoff?: { method: string; address: string | null; postal: string | null; km: number | null; cents: number; lead_days: number | null; tracking: string | null; shipped_at: string | null } | null;
  terms: { signed_at: string | null; document_id: string | null; cancelled_by: string | null; cancel_reason: string | null; cancelled_at: string | null; booked_by_team: boolean } | null;
  cancel: { full: boolean; hours: number; percent: number; refund_cents: number } | null; refunds: Array<{ amount_cents: number; status: string }> }
interface RS { listing_review: { status: string } | null; renter_review: { status: string; rating: number | null } | null; renter_rating: { count: number; average: number | null } | null; blind_days: number }
interface Ext { role: 'lister' | 'renter'; end_date: string; back_by: string; at_once: boolean; can_ask: boolean; late?: Array<{ end: string; total_cents: number; currency: string }> | null; extensions: Array<{ id: string; number: string; new_end: string; days: number; total_cents: number; lister_earnings_cents: number; currency: string; status: string; error: string | null; pay_by: string | null; to_pay: boolean; can_withdraw: boolean }> }
interface Checkin { role: 'lister' | 'renter'; settings: { interval_days: number; checklist: string[]; photo_min: number; place_text: string }; visits: Array<{ status: string; done_at: string | null; damage_found: boolean | null }>;
  next: { id: string; due_on: string; slot_at: string | null; slots: string[] } | null; photos: Array<{ id: string; visit_id: string; key: string }> }
const WHO: Record<string, string> = { renter: 'the renter', lister: 'the lister', staff: 'the support team' };
const TALK = ['new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned'];
const INST: Record<string, string> = { due: 'Due', paid: 'Paid', failed: 'Declined', cancelled: 'Not needed' };
const STARS: Array<[string, string]> = [5, 4, 3, 2, 1].map((n) => [String(n), `${n} of 5`]);

/** A change that waits for a yes, and the form to ask for one: the price first, then it is sent (features/rentals/ChangePart.tsx). */
async function changePart(account: string, rid: string, v: ChangeView, query: URLSearchParams): Promise<Block[]> {
  const b: Block[] = [{ t: 'h2', text: 'Change the rental', id: 'change' }], other = v.role === 'renter' ? 'lister' : 'renter';
  for (const x of v.list) {
    b.push({ t: 'p', text: `${changeWho(x, v.role)}, ${changeState(x)}. ${changeDays(x)}: ${changeMoney(x, v.currency)}.` }, ...(x.note ? [{ t: 'quiet', text: x.note } as Block] : []));
    if (x.can_answer) b.push({ t: 'quiet', text: changeYes(x) }, button('Yes, change it', 'change_answer', { proposal_id: x.id, accept: 'true' }, { kind: 'primary' }), button('No, keep it as it is', 'change_answer', { proposal_id: x.id, accept: 'false' }));
    if (x.can_withdraw) b.push(button('Take it back', 'change_answer', { proposal_id: x.id, accept: 'false' }));
  }
  if (!v.can_ask) return b;
  const ask = { start: (query.get('cs') ?? '').slice(0, 10), end: (query.get('ce') ?? '').slice(0, 10), price: (query.get('cp') ?? '').slice(0, 12) };
  b.push({ t: 'h3', text: changeAsk(v) }, { t: 'quiet', text: changeLead(v) }, form('change', 'See the new price', 'change_price', [...(v.hourly ? [] : [...(v.out ? [] : [date('start', 'First day', ask.start || v.start_date, true)]), date('end', 'Last day', ask.end || v.end_date, true)]), ...(v.role === 'lister' ? [amount('price', 'Price for the whole rental, before fees (empty keeps the price a day)', ask.price)] : [])]));
  if (!ask.start && !ask.end && !ask.price) return b;
  try {
    const p = await api<ChangePrice>('change_price', { account_id: account, id: rid, ...ask });
    b.push({ t: 'note', tone: 'accent', text: priceWords(p, v.role) }, form('change_send', `Ask the ${other}`, 'change_send', [long('note', `Why, for the ${other} (optional)`)], { start: p.start_date, end: p.end_date, price: ask.price }));
  } catch (e) { b.push({ t: 'note', tone: 'bad', text: said(e) }); }
  return b;
}
view({
  route: '/account/requests/:id', auth: 'member',
  get: async (c) => {
    const a = me(c), rid = id(c);
    const [blk, v, rs, m, ext, ci, owed, ready, change] = await Promise.all([blockOf(a.id, { request_id: rid }), api<View | null>('request_view', { account_id: a.id, id: rid }), api<RS | null>('review_state', { account_id: a.id, id: rid }), api<Money | null>('rental_money', { account_id: a.id, id: rid }),
      api<Ext | null>('extension_view', { account_id: a.id, id: rid }).catch(() => null), api<Checkin | null>('checkin_view', { account_id: a.id, id: rid }).catch(() => null), stillToPay(a.id, rid), api<Ready | null>('rental_ready', { account_id: a.id, id: rid }).catch(() => null), api<ChangeView | null>('change_view', { account_id: a.id, id: rid }).catch(() => null)]);
    if (!v) return gone();
    const r = v.request, open = r.status === 'new' || r.status === 'needs_info', renter = v.role === 'renter', $ = (n: number) => money(n, r.currency), rid_ = { id: r.id };
    const b: Block[] = [];
    if (c.query.get('sent')) b.push({ t: 'note', tone: 'ok', text: 'Sent. The lister has been asked, and you will get an email with the answer.' });
    b.push({ t: 'badges', items: [{ text: STATUS_WORDS[r.status] ?? r.status }] });
    const past = isOver(r.status, v.offer?.expires_at, r.end_date, todayToronto());
    b.push(...owedBlocks(owed, owedOn(`/account/requests/${r.id}`)));
    // nothing ends without a next step: the same request again, or other days
    if (renter && (past || ['expired', 'declined', 'cancelled'].includes(r.status))) b.push({ t: 'panel', title: r.status === 'cancelled' ? 'This rental is cancelled' : r.status === 'declined' ? 'This request ended with a no' : r.status === 'accepted' ? 'The days of this rental have passed' : 'This offer has expired', blocks: [{ t: 'p', text: 'Do you still need the item?' },
      ...(r.status !== 'accepted' && r.start_date >= todayToronto() ? [button(`Ask again for ${dayRange(r.start_date, r.end_date)}`, 'again', rid_, { kind: 'primary' })] : []), { t: 'button', label: 'Choose new days', kind: 'quiet', to: `/listing/${r.slug}` }] });
    const rows: [string, string][] = [['Item', r.title], [renter ? 'Lister' : 'Renter', `${r.other_first}${r.other_verified ? ' (email confirmed)' : ''}`],
      [r.hours ? 'When' : 'Days', r.hours && r.start_at ? `${when(r.start_at)}, ${plural(Number(r.hours), 'hour')}` : `${dayRange(r.start_date, r.end_date)} (${plural(r.billable_days ?? r.days, 'day')})${r.units > 1 ? `, ${r.units} items` : ''}`], ...(v.back && ['accepted', 'confirmed', 'active'].includes(r.status) ? [['Back by', `${v.back.back_by.replace(/^the /, 'The ')}${v.back.agreed ? ' (agreed later, free of charge)' : ''}`] as [string, string]] : []), ['Rental', $(r.subtotal_cents)]];
    if (renter) rows.push(['Service fee', $(r.renter_fee_cents ?? 0)], ...(r.tax_cents ? [['Tax', $(r.tax_cents)] as [string, string]] : []), ['Total', $(r.total_cents ?? r.subtotal_cents)], ...(r.deposit_cents ? [[m?.deposit_invoice ? 'Deposit hold' : 'Deposit hold (returned)', $(r.deposit_cents)] as [string, string]] : []));
    else rows.push([`Ajar commission (${((r.commission_bps ?? 0) / 100).toFixed((r.commission_bps ?? 0) % 100 ? 1 : 0)}%)`, $(r.commission_cents ?? 0)], ['You keep', $(r.lister_earnings_cents ?? r.subtotal_cents)]);
    if (r.pickup_area) rows.push(['Pickup area', r.pickup_area]);
    b.push({ t: 'kv', rows }, { t: 'button', label: 'See the listing', kind: 'quiet', to: `/listing/${r.slug}` });
    if (r.pickup_area && (r.status === 'confirmed' || r.status === 'active') && (v.handoff?.method ?? 'pickup') === 'pickup' && renter) b.push({ t: 'button', label: 'Directions to the pickup area', kind: 'quiet', to: directionsTo(`${r.pickup_area}, Canada`) });
    if (r.status === 'accepted' && !past) b.push(renter ? payPanel(r, m) : { t: 'note', tone: 'accent', text: 'Accepted. The rental is confirmed as soon as the renter pays.' });
    if (v.terms?.signed_at) b.push({ t: 'quiet', text: `Rental terms signed ${stop(when(v.terms.signed_at))}${v.terms.document_id ? '' : ' The signed copy is being made.'}` }, ...(v.terms.document_id ? [download('Download the signed copy', `/account/documents/${v.terms.document_id}`, 'ajar-rental-terms.pdf')] : []));
    if (r.status === 'cancelled' && v.terms?.cancelled_by) b.push({ t: 'note', tone: 'warn', text: `Cancelled by ${WHO[v.terms.cancelled_by] ?? v.terms.cancelled_by}${v.terms.cancelled_at ? ` ${stop(when(v.terms.cancelled_at))}` : '.'}${v.terms.cancel_reason ? ` "${v.terms.cancel_reason}"` : ''}` });
    for (const x of v.refunds ?? []) b.push({ t: 'quiet', text: `Refund of ${$(x.amount_cents)}: ${x.status === 'done' ? 'sent to your card' : x.status === 'failed' ? 'our team is looking into it' : x.status === 'waiting' ? 'our team checks it first' : x.status === 'declined' ? 'not approved. Send our team a message if you do not agree' : 'on its way'}.` });
    if (m) for (const x of moneyLines(m)) b.push({ t: 'quiet', text: x });
    if (m && ['confirmed', 'active', 'returned', 'closed', 'cancelled'].includes(m.status)) {
      if (m.wallet_cents) b.push({ t: 'quiet', text: `${money(m.wallet_cents, m.currency)} was paid from ${m.role === 'renter' ? 'your' : "the renter's"} wallet credit.` });
      if (m.plan === 'pickup') b.push({ t: 'quiet', text: m.cash_received_at ? `Paid in cash at pickup, confirmed ${day(m.cash_received_at)}.` : `Paid in cash at pickup: ${money(m.total_cents ?? 0, m.currency)}.` });
      if (m.plan === 'pickup' && m.role === 'lister' && !m.cash_received_at && m.status !== 'cancelled') b.push(onWebsite('Marking cash as received', `/account/requests/${r.id}`));
      if (m.plan === 'invoice' && m.company) b.push({ t: 'quiet', text: `Billed to ${m.company.name} ${m.company.invoice ? `on invoice ${m.company.invoice}${m.company.invoice_status === 'paid' ? ', paid' : `, due ${day(m.company.due_on ?? null)}`}` : 'on its next monthly invoice'}.` });
      if (m.instalments.length) b.push({ t: 'table', head: ['Payment', 'Date', 'Amount', 'State'], rows: m.instalments.map((i) => [String(i.seq), day(i.due_on), money(i.amount_cents, m.currency), INST[i.status] ?? i.status]) });
    }
    if (r.status === 'confirmed') b.push({ t: 'note', tone: 'ok', text: 'This rental is confirmed. Use the messages to agree on the pickup time.' }, download('Add it to my calendar', `/account/requests/${r.id}/calendar.ics`, `ajar-${r.number}.ics`));
    if (r.status === 'confirmed' && ready) b.push(...readyBlocks(ready.lines, 'the pickup'));
    if (ready?.hold) b.push({ t: 'panel', title: 'Deposit', blocks: [{ t: 'p', text: holdWords(ready.hold, r.currency) }, ...(holdButtons(ready.hold).other ? [{ t: 'button', label: ready.hold.has_card ? 'Try again or use another card on ajar.rent' : 'Add a card on ajar.rent', kind: 'primary', to: `${appUrl()}/account/requests/${r.id}#deposit` } as Block] : [])] });
    if (r.status === 'active') b.push({ t: 'note', tone: 'ok', text: renter ? `The item is out. Return it by ${endSentence(v.back?.back_by ?? `the end of ${dayRange(r.end_date, r.end_date)}`)}` : 'The item is out. Mark it returned when you have it back.' });
    if (r.status === 'returned') b.push({ t: 'note', tone: 'ok', text: 'Returned. The rental closes after the return window, then the review opens.' });
    if (v.offer && r.status === 'offered' && !(past && renter)) {
      b.push({ t: 'panel', title: renter ? 'The lister made you an offer' : 'Your offer is with the renter', blocks: [{ t: 'p', text: `${dayRange(v.offer.start_date, v.offer.end_date)} for ${$(v.offer.subtotal_cents)}${renter ? ` (total ${$(r.total_cents ?? 0)} with the service fee and tax)` : ''}. It waits until ${endSentence(when(v.offer.expires_at))}` }, ...(v.offer.note ? [{ t: 'quiet', text: v.offer.note } as Block] : []),
        ...(renter ? [button('Accept the offer', 'offer_answer', { id: r.id, offer_id: v.offer.id, accept: 'true' }, { kind: 'primary' }), button('Decline', 'offer_answer', { id: r.id, accept: 'false' })] : [])] });
      if (!renter) b.push({ t: 'h3', text: 'Change the offer' }, form('offer', 'Send the new offer', 'offer', [date('start', 'First day', r.start_date), date('end', 'Last day', r.end_date), amount('price', 'Price for the whole rental (empty keeps the price a day)'), long('note', 'Note to the renter (optional)', v.offer.note ?? '')], rid_), form('withdraw', 'Take back the offer', 'offer_withdraw', [text('note', 'Why, for the renter (optional)')], rid_, 'Take back this offer? The request closes and the renter is told.'));
    }
    if (!renter && r.status === 'confirmed') b.push(button('Mark as picked up', 'mark', { id: r.id, what: 'picked_up' }, { kind: 'primary' }));
    if (!renter && r.status === 'active') b.push(button('Mark as returned', 'mark', { id: r.id, what: 'returned' }, { kind: 'primary' }));
    if (c.query.get('check')) b.push({ t: 'note', tone: 'ok', text: c.query.get('check') === 'findings' ? 'Check saved. Something was not fine at the return: you can open a claim within the return window.' : 'Check saved. The other side was emailed.' });
    if (['confirmed', 'active', 'returned', 'closed'].includes(r.status)) b.push({ t: 'chips', items: [...(['confirmed', 'active'].includes(r.status) ? [{ label: 'Pickup check', to: `/account/requests/${r.id}/check?stage=pickup` }] : []), ...(['active', 'returned'].includes(r.status) ? [{ label: 'Return check', to: `/account/requests/${r.id}/check?stage=return` }] : []), { label: 'Claims', to: `/account/requests/${r.id}/claim` }] });
    if (!renter && rs?.renter_rating?.count) b.push({ t: 'quiet', text: `Renter rated ${rs.renter_rating.average} of 5 by ${plural(rs.renter_rating.count, 'lister')}` });
    if (r.status === 'closed') {
      b.push({ t: 'h2', text: 'Review' });
      if (v.review) {
        b.push({ t: 'p', text: `${v.review.rating} of 5. ${v.review.body}` });
        if (v.review.reply) b.push({ t: 'quiet', text: `The lister replied: ${v.review.reply}` });
        else if (!renter) b.push(form('reply-review', 'Reply once, in public', 'review', [long('body', 'Your reply', '', true)], { reply_to: v.review.id }));
      } else if (rs?.listing_review?.status === 'waiting') b.push({ t: 'quiet', text: `${renter ? 'Your review is sealed until the lister rates you too' : 'The renter left a review. It shows once you rate the renter'}, or after ${rs.blind_days} days.` });
      else if (renter) b.push(form('review', 'Send my review', 'review', [select('rating', 'Stars', STARS, '', true), long('body', 'How was the item and the lister?')], rid_));
      else b.push({ t: 'quiet', text: 'The renter has not reviewed this rental yet.' });
      if (!renter) b.push(rs?.renter_review ? { t: 'quiet', text: `You rated the renter ${rs.renter_review.rating} of 5${rs.renter_review.status === 'waiting' ? '. It shows to other listers once the renter has reviewed too.' : '.'}` }
        : form('rate', 'Rate the renter', 'rate', [select('rating', 'Stars for the renter', STARS, '', true), long('body', 'How was the renter? Other listers read this.')], rid_));
    }
    // what waits for the lister comes first, above the details
    if (!renter && open) {
      b.push({ t: 'h2', text: 'Your answer' }, button('Accept', 'answer', { id: r.id, action: 'accept' }, { kind: 'primary' }), button('Decline', 'answer', { id: r.id, action: 'decline' }, { confirm: 'Decline this request?' }));
      if (!r.hours) b.push({ t: 'h3', text: 'Or offer other days or another price' }, form('offer', 'Send the offer', 'offer', [date('start', 'First day', r.start_date), date('end', 'Last day', r.end_date), amount('price', 'Price for the whole rental (CAD, optional)'), long('note', 'Note to the renter (optional)')], rid_));
      b.push({ t: 'h3', text: 'Or ask a question first' }, form('ask', 'Ask the renter', 'answer', [long('note', 'A question for the renter', '', true)], { id: r.id, action: 'needs_info' }));
    }
    if (ci) b.push(...checkinBlocks(r.id, ci, await pictures(ci.photos.map((p) => p.key))));
    if (ext && (ext.can_ask || ext.extensions.length)) {
      b.push({ t: 'h2', text: 'Keep it longer' });
      for (const x of ext.extensions) {
        b.push({ t: 'p', text: `${x.number}, ${extensionState(x, when)}: until ${dayRange(x.new_end, x.new_end)} (${plural(x.days, 'more day')}), ${ext.role === 'renter' ? money(x.total_cents, x.currency) : `you keep ${money(x.lister_earnings_cents, x.currency)}`}${x.status === 'failed' && x.error ? `. ${x.error}` : ''}` });
        // agreeing charges the renter's card at once, so it stays on the website
        if (x.status === 'asked' && ext.role === 'lister') b.push(onWebsite('Agreeing to an extension (the card is charged)', `/account/requests/${r.id}`), button('Decline', 'extension', { extension_id: x.id, accept: 'false' }));
        if (x.can_withdraw && ext.role === 'renter') b.push(button(x.status === 'asked' ? 'Withdraw my ask' : 'I no longer need these days', 'extension', { extension_id: x.id, accept: 'false' }));
      }
      if (ext.late?.length) b.push({ t: 'note', tone: 'warn', text: `It was due back by ${endSentence(ext.back_by)} You can keep it until ${ext.late.map((x) => `${dayRange(x.end, x.end)} for ${money(x.total_cents, x.currency)}`).join(', or ')}${ext.at_once ? '' : ', if the lister agrees'}.` });
      // agreed at once: nothing is charged by asking, so it is done here. Else the card on file pays once the lister agrees, which stays on the website
      if (ext.can_ask) b.push(...(ext.at_once ? [form('extend', 'Ask to extend', 'extend', [date('end', `New last day (now ${dayRange(ext.end_date, ext.end_date)})`, '', true)], rid_), { t: 'quiet', text: extensionLead(true) } as Block] : [onWebsite('Asking to keep it longer (your card on file is charged once agreed)', `/account/requests/${r.id}`)]));
    }
    if (change && (change.can_ask || change.list.length)) b.push(...await changePart(a.id, rid, change, c.query));
    if (v.back?.can_later) b.push({ t: 'h2', text: 'Agree on a later return', id: 'later' }, { t: 'quiet', text: laterLead(v.back) }, form('later', 'Save the later return', 'later', [date('day', 'Back on', r.end_date, true), text('time', 'Back by', '', true, 'For example 18:00')], rid_));
    if (v.back?.can_report) b.push({ t: 'h2', text: 'Something went wrong with the item', id: 'problem' }, { t: 'bullets', items: PROBLEM_STEPS }, form('problem', 'Send to our team', 'problem', [select('kind', 'What happened', [['', 'Choose'], ...PROBLEMS], '', true), long('text', 'In a few words')], rid_), { t: 'quiet', text: problemLead(v.back.team_only) });
    if (v.handoff && v.handoff.method !== 'pickup') {
      const h = v.handoff, ship = h.method === 'shipping';
      b.push({ t: 'h2', text: ship ? 'Shipping' : 'Delivery' }, { t: 'kv', rows: [['To', `${h.address}${h.postal ? `, ${h.postal}` : ''}`], ['Fee', `${$(h.cents)}${h.km != null ? ` (${h.km} km)` : ''}`], ...(h.shipped_at ? [[ship ? 'Shipped' : 'Sent out', `${when(h.shipped_at)}${h.tracking ? `, tracking ${h.tracking}` : ''}`] as [string, string]] : [])] });
      if (!renter && !h.shipped_at && (r.status === 'confirmed' || r.status === 'active')) b.push(form('ship', ship ? 'Mark as shipped' : 'Mark as out for delivery', 'ship', [text('tracking', `Tracking number${ship ? '' : ' (optional)'}`, '', ship)], rid_));
    }
    const tip = v.tip;
    if (v.discount || tip?.checkout_cents || tip?.after.length || (renter && tip?.can_add)) {
      b.push({ t: 'h2', text: 'Tip and discount' }, { t: 'kv', rows: [...(v.discount ? [[`Code ${v.discount.code}`, `-${$(v.discount.cents)} (paid by Ajar)`] as [string, string]] : []), ...(tip?.checkout_cents ? [[`Tip in the total${tip.percent ? ` (${tip.percent}%)` : ''}`, $(tip.checkout_cents)] as [string, string]] : []), ...(tip?.after ?? []).map((t): [string, string] => [`Tip ${t.number}`, `${$(t.cents)}, ${when(t.paid_at)}`])] });
      if (renter && tip?.on && tip.can_add) b.push(r.status === 'returned' || r.status === 'closed' ? onWebsite('Tipping by card after the rental', `/account/requests/${r.id}`)
        : form('tip', 'Save the tip', 'tip', [select('tip_choice', 'Tip', [['none', 'No tip'], ...tip.percents.map((p): [string, string] => [String(p), `${p}%`]), ['custom', 'Other amount']], tip.percent ? String(tip.percent) : 'none'), ...only('tip_choice', ['custom'], [amount('tip_amount', 'Other amount')])], rid_));
    }
    if (v.addons?.length) b.push({ t: 'h2', text: 'Add-ons' }, { t: 'kv', rows: v.addons.map((x): [string, string] => [`${x.name}${x.qty > 1 ? ` x ${x.qty}` : ''}`, $(x.cents)]) });
    if (v.answers?.length) b.push({ t: 'h2', text: 'Answers at checkout' }, { t: 'kv', rows: v.answers.map((x): [string, string] => [x.label, x.value]) });
    b.push({ t: 'h2', text: 'Messages' }, ...(v.messages.length ? v.messages.map((x): Block => ({ t: 'card', blocks: [{ t: 'quiet', text: `${x.from === v.role ? 'You' : x.from === 'staff' ? 'Support team' : x.from === 'lister' ? 'Lister' : 'Renter'}, ${when(x.at)}` }, { t: 'p', text: x.body }] })) : [{ t: 'quiet', text: 'No messages yet.' } as Block]),
      { t: 'quiet', text: 'Phone numbers and emails are hidden in messages. That keeps both sides protected.' });
    if (TALK.includes(r.status)) b.push(form(`message-${v.messages.length}`, 'Send message', 'message', [long('body', `Message to the ${renter ? 'lister' : 'renter'}`, '', true)], rid_));
    if (r.status === 'confirmed') b.push(onWebsite(renter ? 'Cancelling a paid rental (it refunds you)' : 'Cancelling a paid rental (it refunds the renter)', `/account/requests/${r.id}`));
    if (renter && (open || r.status === 'accepted' || r.status === 'offered')) b.push(button('Cancel my request', 'cancel', rid_, { confirm: 'Cancel this request?' }));
    b.push({ t: 'button', label: `Report the ${renter ? 'lister' : 'renter'} or a message`, kind: 'quiet', to: `/report?about=${encodeURIComponent(`/account/requests/${r.id}`)}` },
      blk ? button(`Unblock this ${renter ? 'lister' : 'renter'}`, 'block', { undo: blk.id }) : button(`Block this ${renter ? 'lister' : 'renter'}`, 'block', { request_id: r.id }, { confirm: 'You stop getting requests and messages from each other. They are not told. Undo it any time under My privacy.' }));
    return { title: `Request ${r.number}`, path: `/account/requests/${r.id}`, blocks: b };
  },
  acts: {
    offer_answer: run(answerOffer), mark: run(markRental), review: run(reviewRental), rate: run(rateRenter),
    extension: async (c) => (c.body.accept === 'false' ? run(extensionAnswer)(c) : refuse('refused', 'Agree to an extension on the website: the card is charged.', 403)),
    extend: async (c) => {
      const x = await api<Ext | null>('extension_view', { account_id: me(c).id, id: id(c) });
      return x?.at_once ? run(extensionAsk)(c) : refuse('refused', 'Ask for more days on the website: your card on file is charged once the lister agrees.', 403);
    },
    change_price: async (c) => ({ to: `/account/requests/${id(c)}?${new URLSearchParams(Object.entries({ cs: String(c.body.start ?? ''), ce: String(c.body.end ?? ''), cp: String(c.body.price ?? '') }).filter(([, x]) => x))}` }),
    change_send: async (c) => { const r = await run(changePropose, (fd) => fd.set('id', id(c)))(c); return r.reload ? { message: r.message, to: `/account/requests/${id(c)}` } : r; }, change_answer: run(changeAnswer),
    later: run(rentalLater), problem: run(rentalProblem),
    ship: run(requestShip), message: run(replyRequest), answer: run(answerRequest), offer: run(offerRequest), offer_withdraw: run(withdrawOffer), cancel: run(cancelRequest), again: run(askAgain), block: run(memberBlock), file,
    // a tip after the rental is a card payment, which the app does not take
    tip: async (c) => {
      const v = await api<View | null>('request_view', { account_id: me(c).id, id: id(c) });
      if (!v || ['returned', 'closed'].includes(v.request.status)) return refuse('refused', 'Tip by card on the website.', 403);
      return run(tipSet)({ ...c, body: { ...c.body, id: v.request.id } });
    },
    // the payment link is made here, the terms are signed in the app, and only the paying itself is on the website
    pay: async (c) => { const r = await run(startPayment, (fd) => fd.set('id', id(c)))(c); return { ...r, to: r.to?.replace(/^\/pay\//, `/account/requests/${id(c)}/sign?pay=`) }; },
    checkin_pick: run(checkinPick),
    checkin_photo: upload(uploadRoute, (c) => ({ kind: 'checkin', visit: String(c.body.visit ?? '') }), 'Photo added.'),
    // the web form repeats a field "item" for each checklist line and names its answer ok:<line>
    checkin_done: finish('checkin', finishVisit, (fd, c) => { String(c.body.items ?? '').split('\n').forEach((item, i) => { if (!item) return; fd.append('item', item); fd.set(`ok:${item}`, String(c.body[`ok_${i}`] ?? '')); }); })
  }
});

/** An accepted rental: how to pay (the website's choices), and the button to the terms. An ID that is still missing comes first, as on the website. */
function payPanel(r: R, m: Money | null): Block {
  const need = idStep(m?.id), total = m?.total_cents ?? r.total_cents ?? 0, $ = (n: number) => money(n, r.currency);
  if (need) return { t: 'panel', title: 'The lister said yes', blocks: [{ t: 'p', text: need === 'wait' ? 'Your ID is being checked. You can pay as soon as it is approved; we email you.' : need === 'short' ? `Your ID runs out before your rental ends on ${day(m?.id?.short?.rental_ends ?? null)}. Add one that is valid until then.` : 'Verify your ID once before paying. It takes a minute.' },
    ...(need === 'wait' ? [] : [{ t: 'button', label: need === 'short' ? 'Add my ID' : 'Verify my ID', kind: 'primary', to: '/account/id' } as Block])] };
  const credit = m ? Math.max(Math.min(m.wallet_balance_cents, total - m.wallet_min_card_cents), 0) : 0;
  const plans: Array<[string, string]> = [['full', `All now, ${$(total - credit)}`], ...(m?.monthly ? [['monthly', `Monthly by card, ${plural(m.months, 'payment')}`] as [string, string]] : []), ...(m?.pickup ? [['pickup', `Cash at pickup, ${$(total)}. A card is saved, nothing is charged`] as [string, string]] : []),
    ...(m?.company?.offer ? [['invoice', `Bill ${m.company.name}, ${$(total)}. A card is saved, nothing is charged`] as [string, string]] : [])];
  const fields = [...(plans.length > 1 ? [select('plan', 'How would you like to pay?', plans, 'full', true)] : []), ...(credit ? [toggle('use_wallet', `Use ${$(credit)} of my wallet credit`, true)] : [])];
  return { t: 'panel', title: 'The lister said yes', blocks: [{ t: 'p', text: 'Sign the rental terms here, then pay. The item is yours for these days once it is paid.' },
    fields.length ? form('pay', 'Sign and pay', 'pay', fields) : button('Sign and pay', 'pay', {}, { kind: 'primary' })] };
}

/** The terms as blocks of the app: lines of one list stay one list. */
const termBlocks = (all: Array<{ t: 'title' | 'h' | 'p' | 'li'; text: string }>) => all.reduce<Block[]>((out, x) => {
  const last = out.at(-1);
  if (x.t === 'li' && last?.t === 'bullets') last.items.push(x.text);
  else out.push(x.t === 'li' ? { t: 'bullets', items: [x.text] } : { t: x.t === 'title' ? 'h2' : x.t === 'h' ? 'h3' : 'p', text: x.text });
  return out;
}, []);
view({
  route: '/account/requests/:id/sign', auth: 'member',
  get: async (c) => {
    const rid = id(c), token = c.query.get('pay') ?? '', back: Block = { t: 'button', label: 'Back to my rental', kind: 'quiet', to: `/account/requests/${rid}` };
    const v = await api<View | null>('request_view', { account_id: me(c).id, id: rid });
    if (!v || v.role !== 'renter' || !isLinkToken(token)) return gone();
    if (v.request.status !== 'accepted') return { title: 'Sign and pay', blocks: [{ t: 'note', tone: 'ok', text: `Rental ${v.request.number}: ${STATUS_WORDS[v.request.status] ?? v.request.status}.` }, back] };
    // a link of another rental never shows its terms here
    if ((await api<{ request_id: string } | null>('pay_view', { token_sha256: await linkTokenHash(token) }))?.request_id !== rid) return gone();
    const { signed, terms } = await rentalTerms(token), total = money(v.request.total_cents ?? v.request.subtotal_cents, v.request.currency);
    if (signed) return { title: 'Sign and pay', blocks: [{ t: 'note', tone: 'ok', text: 'The rental terms are signed. The signed copy is on its way to you and the lister.' }, { t: 'h2', text: 'Step 2 of 2: pay' },
      { t: 'kv', rows: [['Item', v.request.title], ['Days', dayRange(v.request.start_date, v.request.end_date)], ['Total', total]] }, { t: 'p', text: 'The payment page opens in your browser. You do not have to sign in there.' },
      { t: 'button', label: 'Continue to payment', kind: 'primary', to: `${appUrl()}/pay/${token}` }, back] };
    if (!terms) return { title: 'Sign and pay', blocks: [{ t: 'note', tone: 'warn', text: 'This page was open for too long. Start again from your rental.' }, back] };
    return { title: 'Sign and pay', blocks: [{ t: 'h2', text: 'Step 1 of 2: sign the rental terms' }, ...termBlocks(terms.blocks),
      form('sign', 'Sign and continue', 'sign', [text('signed_name', 'Type your full name to sign', '', true, `As it appears above: ${terms.signer}.`), toggle('consent', CONSENT_TEXT, false)], { token, content_sha256: terms.sha }), { t: 'quiet', text: 'You and the lister each get the signed copy by email. Nothing is charged until step 2.' }] };
  },
  acts: { sign: async (c) => { const r = await run(signRentalTerms)(c); return { message: r.message ?? 'Signed.', reload: true }; } }
});

function checkinBlocks(rid: string, ci: Checkin, picture: (key: string) => string): Block[] {
  const n = ci.next, photos = n ? ci.photos.filter((p) => p.visit_id === n.id) : [], done = ci.visits.filter((v) => v.status === 'done');
  const b: Block[] = [{ t: 'h2', text: 'Monthly check-in visit' }, { t: 'quiet', text: `On a long rental, the lister looks the item over with the renter about every ${ci.settings.interval_days} days: ${ci.settings.place_text.toLowerCase()}. About 15 minutes, never charged.` },
    { t: 'p', text: n ? (n.slot_at ? `Booked for ${stop(when(n.slot_at))}` : `The next one is due around ${day(n.due_on)}.`) : 'No check-in visit is open right now.' }];
  if (n && ci.role === 'renter') b.push(n.slots.length ? form('pick', n.slot_at ? 'Change the time' : 'Book this time', 'checkin_pick', [select('at', 'A time', n.slots.map((t): [string, string] => [t, when(t)]), n.slot_at ?? n.slots[0], true)], { visit: n.id })
    : { t: 'quiet', text: 'Times open five days before the check-in visit is due. Message the lister for another day.' });
  if (n && ci.role === 'lister') {
    const group = `checkin:${n.id}`;
    b.push({ t: 'h3', text: `Photos (${photos.length}; at least ${ci.settings.photo_min})` }, ...photos.map((p): Block => ({ t: 'image', src: picture(p.key), alt: 'Check-in visit photo', ratio: 1.33 })), photo('Photos of the item', 'checkin_photo', { visit: n.id }, { group, max: 12, already: photos.length, keys: photos.map((p) => p.key), hold: true }));
    b.push(waits(form('checkin', 'The check-in visit is done', 'checkin_done', [...ci.settings.checklist.map((item, i) => select(`ok_${i}`, item, [['yes', 'Yes'], ['no', 'No']], '', true)), toggle('damage', 'I found damage', false), long('notes', 'What you found (a No or damage goes to our Trust and safety team)')], { id: n.id, items: ci.settings.checklist.join('\n') }), { group, label: 'The check-in visit', href: `/account/requests/${rid}`, needs: [{ have: photos.length, min: ci.settings.photo_min, words: `${ci.settings.photo_min} photos of the item` }] }));
  }
  if (done.length) b.push({ t: 'quiet', text: `Done: ${done.map((v) => when(v.done_at)).join(', ')}${done.some((v) => v.damage_found) ? '. Damage was noted.' : '.'}` });
  return b;
}

interface Check { stage: 'pickup' | 'return'; by_role: string; checklist: string; items: Array<{ label: string; photo: boolean }>; results: Record<string, { ok: boolean; note: string }>; completed_at: string | null; serial?: string | null; serial_read?: string | null; serial_same?: boolean | null; photos: Array<{ item: number; key: string }> }
const STAGE = { pickup: 'Pickup', return: 'Return' } as const;
const results = (c: Check, title: string, picture: (key: string) => string): Block[] => [{ t: 'h3', text: title }, ...(c.serial ? [{ t: 'quiet', text: serialWords(c)! } as Block] : []), ...c.items.map((it, i): Block => ({ t: 'card', blocks: [{ t: 'quiet', text: it.label }, { t: 'p', text: `${c.results[i]?.ok === false ? 'Not fine' : 'Fine'} ${c.results[i]?.note ?? ''}`.trim() }, ...c.photos.filter((p) => p.item === i).map((p): Block => ({ t: 'image', src: picture(p.key), alt: `${it.label}, photo`, ratio: 1.33 }))] }))];

view({
  route: '/account/requests/:id/check', auth: 'member',
  get: async (c) => {
    const rid = id(c), stage = c.query.get('stage') === 'return' ? 'return' : 'pickup';
    const back: Block = { t: 'button', label: 'Back to the rental', kind: 'quiet', to: `/account/requests/${rid}` };
    let h: { mine: Check; last: LastReturn | null; other: Check | null; pickup: Check | null; number: string; title: string };
    try { h = await api('handover_get', { account_id: me(c).id, id: rid, stage, unit: c.query.get('unit') ?? '' }); }
    catch (e) { return { title: `${STAGE[stage]} check`, blocks: [{ t: 'note', tone: 'bad', text: said(e) }, back] }; }
    const m = h.mine;
    const picture = await pictures([...m.photos, ...(h.other?.photos ?? []), ...(h.last?.photos ?? [])].map((p) => p.key));
    const b: Block[] = [{ t: 'quiet', text: `Checklist: ${m.checklist}. ${m.by_role === 'lister' ? `Finishing it marks the item as ${stage === 'pickup' ? 'picked up' : 'returned'}.` : 'Your own record of the item, kept with the rental.'} Photos are seen only by the two of you and our Trust and Safety team.` }];
    const ready = stage === 'pickup' && !m.completed_at ? await api<Ready | null>('rental_ready', { account_id: me(c).id, id: rid }).catch(() => null) : null;
    if (ready) b.push(...readyBlocks(ready.lines, 'the pickup'));
    if (m.completed_at) b.push(...results(m, 'Your check (complete)', picture));
    else {
      const group = `check:${rid}:${stage}`;
      if (h.last && !m.photos.length) b.push({ t: 'card', blocks: [{ t: 'h3', text: 'Still like at the last return?' }, { t: 'quiet', text: `Your check of ${stop(when(h.last.at))} If the item still looks like this, use these photos and answers. If not, take your own below.` },
        ...h.last.photos.map((p): Block => ({ t: 'image', src: picture(p.key), alt: `${m.items[p.item]?.label ?? 'The item'}, at the last return`, ratio: 1.33 })), button('This is accurate', 'last')] });
      b.push({ t: 'h2', text: 'Photos' }, ...m.items.flatMap((it, i): Block[] => [...m.photos.filter((p) => p.item === i).map((p): Block => ({ t: 'image', src: picture(p.key), alt: `${it.label}, photo`, ratio: 1.33 })), photo(`Photos: ${it.label}${it.photo ? ' (needed)' : ''}`, 'photo', { item: String(i), stage }, { group, max: 60, already: m.photos.length, keys: m.photos.map((p) => p.key), hold: true, by: 'item' })]));
      b.push({ t: 'h2', text: 'Serial number (optional)' }, m.serial ? { t: 'note', tone: m.serial_same === false ? 'bad' : 'accent', text: serialWords(m)! } : { t: 'quiet', text: 'For an item with a serial number or an IMEI: write it here, so both of you know it is the same item that comes back.' },
        form('serial', 'Save the number', 'serial', [text('serial', 'Serial number or IMEI', m.serial ?? '')], { stage }));
      const fields: Field[] = m.items.flatMap((it, i) => {
        const before = h.pickup ? (h.pickup.results[i]?.ok === false ? `not fine${h.pickup.results[i]?.note ? `, ${h.pickup.results[i]!.note}` : ''}` : 'fine') : '';
        return [select(`ok_${i}`, `${it.label}${before ? ` (at pickup: ${before})` : ''}`, [['yes', 'Fine'], ['no', 'Not fine']], m.results[i] ? (m.results[i]!.ok ? 'yes' : 'no') : '', true), text(`note_${i}`, `${it.label}: note (optional)`, m.results[i]?.note ?? '')];
      });
      b.push(waits(form('check', `Finish the ${stage} check`, 'save', fields, { stage, complete: 'true' }), { group, label: `${STAGE[stage]} check for ${h.number}`, href: `/account/requests/${rid}/check?stage=${stage}`, go: `/account/requests/${rid}`,
        needs: m.items.flatMap((it, i) => (it.photo ? [{ of: String(i), have: m.photos.filter((p) => p.item === i).length, min: 1, words: `a photo of ${it.label}` }] : [])) }));
    }
    if (h.other) b.push(...results(h.other, 'The other side’s check', picture));
    return { title: `${STAGE[stage]} check: ${h.title}`, blocks: [...b, back] };
  },
  acts: { serial: run(handoverSerial, (fd, c) => fd.set('id', id(c))), last: finish('check-last', fromLastReturn, (fd, c) => fd.set('id', id(c))), save: finish('check', saveCheck, (fd, c) => fd.set('id', id(c))), photo: upload(uploadRoute, (c) => ({ kind: 'handover', request: id(c), stage: String(c.body.stage ?? ''), item: String(c.body.item ?? '0') }), 'Photo added.') }
});

interface Claim { id: string; number: string; kind: string; kind_label: string | null; status: string; amount_cents: number; approved_cents: number | null; description: string; renter_note: string | null; decision_note: string | null; answer_by: string | null; created_at: string; missing: string[];
  evidence: Array<{ id: string; kind: string; source: string; label: string; key: string | null; content_type: string | null; at: string }>; handovers: Array<Check & { id: string }> }
const STATE: Record<string, string> = { open: 'With Trust and Safety', approved: 'Approved, being collected', declined: 'Declined', charged: 'Collected', withdrawn: 'Withdrawn' };
const SOURCE: Record<string, string> = { auto: 'Ajar records', lister: 'The lister', renter: 'The renter', staff: 'Trust and Safety' };
view({
  route: '/account/requests/:id/claim', auth: 'member',
  get: async (c) => {
    const rid = id(c);
    const v = await api<{ role: 'lister' | 'renter'; number: string; deposit_cents: number | null; currency: string; price_day_cents: number; can_open: boolean; late_window: boolean; types: Array<{ code: string; label: string; help: string; cents: number | null; late_ok: boolean }>; answer_days: number; late_days: number; late_fee_percent: number; claims: Claim[] } | null>('claim_view', { account_id: me(c).id, id: rid });
    if (!v) return gone();
    const $ = (n: number) => money(n, v.currency), late = v.late_days > 0 ? Math.round((v.price_day_cents * v.late_fee_percent) / 100) * v.late_days : 0;
    const picture = await pictures(v.claims.flatMap((x) => [...x.evidence.flatMap((e) => (e.key ? [e.key] : [])), ...x.handovers.flatMap((h) => h.photos.map((p) => p.key))]));
    const b: Block[] = [];
    for (const x of v.claims) {
      b.push({ t: 'h2', text: `${x.kind_label ?? CLAIM_KIND[x.kind] ?? x.kind} ${x.number}` }, { t: 'p', text: `${$(x.approved_cents ?? x.amount_cents)}, ${STATE[x.status] ?? x.status}, ${day(x.created_at)}` },
        ...(x.status === 'open' && x.answer_by && v.role === 'renter' ? [{ t: 'quiet', text: `Answer by ${day(x.answer_by)}. Nothing is charged before Trust and Safety decide.` } as Block] : []), { t: 'p', text: x.description },
        ...(x.renter_note ? [{ t: 'quiet', text: `The renter answered: ${x.renter_note}` } as Block] : []), ...(x.decision_note ? [{ t: 'quiet', text: `Trust and Safety: ${x.decision_note}` } as Block] : []));
      if (x.status === 'open' && v.role === 'renter') b.push(form(`answer-${x.id}`, 'Send my answer', 'answer', [long('note', 'Your side, in a few sentences', x.renter_note ?? '', true)], { claim_id: x.id }));
      if (x.status === 'open' && v.role === 'lister') b.push(button('Withdraw the claim', 'withdraw', { claim_id: x.id }, { confirm: 'Withdraw this claim?' }));
      b.push({ t: 'h3', text: `Evidence (${x.evidence.length})` });
      if (x.status === 'open' && x.missing.length) b.push({ t: 'note', tone: 'bad', text: `Still needed before this charge can be approved: ${x.missing.join(', ').replace(/_/g, ' ')}.` });
      for (const e of x.evidence) b.push({ t: 'quiet', text: `${e.label || e.kind} (${SOURCE[e.source] ?? e.source}, ${when(e.at)})` }, ...(e.key ? [e.content_type === 'application/pdf' ? download('Open the PDF', `/media/${e.key}`, 'evidence.pdf') : { t: 'image', src: picture(e.key), alt: e.label, ratio: 1.33 } as Block] : []));
      if (x.status === 'open') b.push(photo('Add photos to the evidence', 'evidence_photo', { claim: x.id }, { group: `evidence:${x.id}`, max: 20 }),
        form(`file-${x.id}`, 'Add this file', 'evidence', [text('label', 'What is in the file (a few words)', '', true), { id: 'file', kind: 'file', label: 'A photo or a PDF', accept: '*/*', maxBytes: 11 * 1024 * 1024, required: true }], { claim: x.id, behind: `evidence:${x.id}` }),
        form(`note-${x.id}`, 'Add the note', 'note', [long('label', 'Or add a written note (10 characters or more)', '', true)], { claim_id: x.id }));
      b.push(download('Download the dispute kit (PDF)', `/account/requests/${rid}/claim/${x.id}/kit`, `dispute-kit-${x.number}.pdf`));
      for (const h of x.handovers) b.push(...results(h, `${STAGE[h.stage]} check by the ${h.by_role}`, picture));
    }
    if (v.can_open) {
      const types = v.types.filter((t) => !v.late_window || t.late_ok);
      b.push({ t: 'h2', text: 'Open a charge' }, { t: 'quiet', text: `${v.late_window ? 'The return window has passed: only charges that can arrive late can still be opened.' : 'Open it while the item is out or within the return window.'} It is collected from the deposit hold (${$(v.deposit_cents ?? 0)}) first and then from the renter's card on file, once Trust and Safety approve it. The renter has ${v.answer_days} days to answer.${late ? ` For ${v.late_days} late ${v.late_days === 1 ? 'day' : 'days'} the usual charge is ${$(late)}.` : ''}` },
        { t: 'bullets', items: types.map((t) => `${t.label}: ${t.help}`) },
        form('claim', 'Send the charge', 'open', [select('kind', 'What happened', types.map((t): [string, string] => [t.code, `${t.label}${t.cents ? ` (usually ${$(t.cents)})` : ''}`]), v.late_days ? 'late' : v.late_window ? '' : 'damage', true), text('amount', `Amount you ask for (${v.currency.toUpperCase()})`, late ? (late / 100).toFixed(2) : '', true), long('description', 'Describe it (20 characters or more)', '', true)], { id: rid }));
    } else if (!v.claims.length) b.push({ t: 'quiet', text: 'No charges on this rental.' });
    b.push({ t: 'button', label: 'Back to the rental', kind: 'quiet', to: `/account/requests/${rid}` });
    return { title: `Charges on rental ${v.number}`, blocks: b };
  },
  acts: { open: run(claimOpen, (fd, c) => fd.set('id', id(c))), answer: run(claimAnswer), withdraw: run(claimWithdraw), note: run(claimNote), file,
    evidence: upload(evidenceRoute, (c) => ({ claim: String(c.body.claim ?? ''), label: String(c.body.label ?? ''), kind: 'upload' }), 'Added to the evidence.'),
    evidence_photo: upload(evidenceRoute, (c) => ({ claim: String(c.body.claim ?? ''), label: 'Photo from the app', kind: 'upload' }), 'Added to the evidence.') }
});
