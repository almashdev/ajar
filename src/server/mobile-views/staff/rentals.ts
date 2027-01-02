import { stop } from '@almash/kit/time';
import 'server-only';
import type { ActResult, BarButton, Block, Field } from '@almash/kit/native-app/view';
import { asStaff, mayChange } from '@/server/staff';
import { staffDb } from '@/server/chat';
import { replyReach, staffAction, tasteLine } from '@almash/kit/chat';
import { bookNow, saveDraft, saveQuote } from '@/server/actions/staff';
import { callOnSharedLine, showNumber } from '@/server/actions/call';
import { POST as addEvidence } from '@/app/api/evidence/route';
import { appUrl } from '@/lib/env';
import { said } from '@/lib/db/repo';
import { settle } from '@/lib/settle';
import { CLAIM_KIND, CLAIM_STATE } from '@/features/handover/words';
import { EMAIL_STOPPED, plainWords, talks } from '@/features/staff/words';
import { EV_KIND, EV_NEED, EV_SOURCE, type Ev } from '@/features/handover/Evidence';
import { serialWords } from '@/features/handover/serial-words';
import { STAGE, type Check } from '@/features/handover/Results';
import { STATUS_WORDS, day, dayRange, money, plural, when, perDay } from '@/lib/format';
import { todayIso } from '@/lib/dates';
import type { ReadyLine } from '@almash/kit/ready/model';
import { waitLine, type Hold, type HoldWait } from '@/features/rentals/deposit';
import { readyBlocks } from '../ready';
import { changeDays, changeMoney, changeState, changeWho, type Proposal } from '@/features/rentals/change';
import { QUOTE_FIELDS, quoteRows, type QuoteView } from '@/features/staff/quote';
import type { StaffRequest } from '@/app/staff/requests/page';
import { done, formData, gone, refuse, type Ctx } from '../registry';
import { button, card, chips, date, dos, download, email, find, form, h2, idOf, image, kv, link, list, long, may, mediaUrl, note, p, page, q, quiet, req, select, staffDoIn, text, to, toggle, UUID } from './kit';
import { photo, upload } from '../account/common';
import { fileName } from './rules';

export const call = (c: Ctx, kind: string, id: string, side = '', label = 'Call'): Block => button(label, 'call', { kind, id, side }, { quiet: true });
/** The same call as a button of the app's bar, for the one or two people a page is about. The page keeps its own button. */
export const barCall = (kind: string, id: string, side = '', label = 'Call'): BarButton => ({ key: 'callthem', label, act: { act: 'call', label, params: { kind, id, side } } });
const whom = (c: Ctx) => formData({ kind: c.body.kind, id: c.body.id, side: c.body.side });
/** The acts of every page that shows a customer's number: call it, and show it to a role that sees only its end. */
export const phoneActs = { call: async (c: Ctx): Promise<ActResult> => done(await callOnSharedLine(whom(c))), show_number: async (c: Ctx): Promise<ActResult> => done(await showNumber(whom(c))) };
export const showLine = (phone: string, kind: string, id: string, side = ''): Block[] => (phone.includes('•') ? [button('Show the number', 'show_number', { kind, id, side }, { quiet: true })] : []);

// ---- rent requests
const TABS: Array<[string, string]> = [['', 'Open'], ['new', 'Waiting'], ['accepted', 'Accepted'], ['confirmed', 'Confirmed'], ['declined', 'Declined'], ['cancelled', 'Cancelled'], ['expired', 'Expired']];
page({
  route: '/staff/requests',
  get: async (c) => {
    const status = q(c, 'status', 20), find_ = q(c, 'q');
    const rows = await asStaff<StaffRequest[]>('staff_read', 'requests', { status, q: find_ });
    return { title: 'Rent requests', search: true, blocks: [
      chips(TABS.map(([k, l]) => [l, to('/staff/requests', { status: k }), k === status])),
      list(rows.map((r) => ({ id: r.id, title: `${r.number}: ${r.title}`, detail: `${r.renter.name} from ${r.lister.name} · ${dayRange(r.start_date, r.end_date)} · ${money(r.subtotal_cents, r.currency)} · ${when(r.created_at)}`, to: `/staff/requests/${r.id}`, badge: { text: STATUS_WORDS[r.status] ?? r.status } }))),
      button('Download as a spreadsheet', 'csv', { status, q: find_ }, { quiet: true })
    ] };
  },
  acts: { csv: (c) => download(c, `/staff/requests/export.csv?${new URLSearchParams({ status: String(c.body.status ?? ''), q: String(c.body.q ?? '') })}`, 'ajar-rentals.csv', 'text/csv') }
});

interface More { proposals?: Proposal[]; picked_up_at: string | null; returned_at: string | null; owed?: unknown[]; ready?: ReadyLine[] | null; hold?: Hold | null; hold_waits?: HoldWait[] | null; answers?: Array<{ label: string; value: string }>; conflicts: Array<{ id: string; number: string; status: string; start_date: string; end_date: string; units: number }>; units: number; free: number; signed_at: string | null; booked_by: string | null; book_now_reason: string | null;
  cancelled_at: string | null; cancelled_by: string | null; cancel_reason: string | null; refunds: Array<{ id: string; amount_cents: number; reason: string; status: string; asked_by: string; decided_by: string | null; error: string | null }> }
const REFUND: Record<string, string> = { waiting: 'Waiting for an Admin', approved: 'Approved, sending', sending: 'Sending', done: 'Refunded', declined: 'Declined', failed: 'Failed at the provider' };
page({
  route: '/staff/requests/:id',
  get: async (c) => {
    const id = idOf(c);
    const [r, m] = await Promise.all([asStaff<StaffRequest | null>('staff_read', 'request', { id }), settle(asStaff<More | null>('staff_read', 'request_more', { id }), null, 'request more')]);
    if (!r) return gone();
    const ops = may(c, 'admin', 'support', 'trust_safety'), sells = ops || may(c, 'marketing'), out = ['confirmed', 'active'].includes(r.status);
    const cur = r.currency, open = r.status === 'new' || r.status === 'needs_info';
    const pay = r.paid_at ? `Paid by card ${when(r.paid_at)}` : r.payment_mode === 'manual' ? 'Confirmed by hand' : r.payment_mode === 'pickup' ? 'Cash at pickup' : r.status === 'accepted' ? 'Waiting for the renter to pay' : 'Not yet';
    const person = (who: string, x: StaffRequest['renter'], side: 'renter' | 'lister'): Block => card([{ t: 'h3', text: who }, p(x.name), quiet([x.email, x.phone].filter(Boolean).join(' · ')), ...(r.email_stopped[side] ? [note('warn', EMAIL_STOPPED[r.email_stopped[side]!]!)] : []), may(c, 'admin', 'support', 'trust_safety', 'finance') ? link('Account', `/staff/accounts/${x.id}`) : null, x.phone ? call(c, 'request', r.id, side, `Call the ${side}`) : null, ...(x.phone ? showLine(x.phone, 'request', r.id, side) : [])]);
    return { title: `Request ${r.number}`, live: 60, bar: [...(r.renter.phone ? [barCall('request', r.id, 'renter', 'Call the renter')] : []), ...(r.lister.phone ? [barCall('request', r.id, 'lister', 'Call the lister')] : [])], blocks: [
      ...(c.query.get('booked') ? [note('ok', 'Booked for the renter. They were emailed to sign the rental terms and pay.')] : []),
      ...(m?.conflicts.length ? [note('bad', `Other rentals on the same days (${plural(m.units, 'unit')}, ${m.free} available): ${m.conflicts.map((x) => `${x.number} ${STATUS_WORDS[x.status] ?? x.status}`).join(', ')}`), list(m.conflicts.map((x) => ({ id: x.id, title: x.number, detail: dayRange(x.start_date, x.end_date), to: `/staff/requests/${x.id}` })))] : []),
      kv([['Status', STATUS_WORDS[r.status] ?? r.status], ['Item', r.title], ['Days', `${dayRange(r.start_date, r.end_date)} (${plural(r.days, 'day')})`], ...(r.back_by && ['accepted', 'confirmed', 'active'].includes(r.status) ? [['Back by', `${r.back_by.replace(/^the /, 'The ')}${r.return_agreed_at ? ' (later return agreed)' : ''}`] as [string, string]] : []), ['Rental', money(r.subtotal_cents, cur)], ['Renter pays', money(r.total_cents ?? r.subtotal_cents, cur)],
        ['Lister keeps', money(r.lister_earnings_cents ?? r.subtotal_cents, cur)], ...(r.deposit_cents ? [['Deposit hold', money(r.deposit_cents, cur)] as [string, string]] : []), ['Payment', `${pay}${r.deposit_state ? ` · deposit ${r.deposit_state}` : r.deposit_error ? ` · deposit failed: ${r.deposit_error}` : ''}${r.payout_state ? ` · payout ${r.payout_state}` : ''}`], ['Sent', when(r.created_at)]]),
      link('See the listing', `/listing/${r.slug}`),
      ...(m?.ready ? readyBlocks(m.ready, 'the pickup') : []),
      ...(m?.hold && m.hold.state !== 'done' ? [note(m.hold.state === 'needed' ? 'warn' : 'accent', m.hold.refused ? `The card refused the deposit hold of ${money(m.hold.amount_cents, cur)}. The renter can use another card on their rental page.` : m.hold.state === 'needed' ? `The deposit hold of ${money(m.hold.amount_cents, cur)} is not placed.` : `The deposit hold of ${money(m.hold.amount_cents, cur)} is placed by itself.`)] : []),
      ...(m?.hold_waits?.length ? [h2('The deposit waits'), ...m.hold_waits.map((w, i) => card([p(waitLine(w)), w.source && may(c, 'admin', 'finance', 'trust_safety') ? form(`clear-${i}`, 'deposit_clear', 'Not damage to charge', [text('reason', 'Why this is not damage to charge', '', req)], { id, source: w.source }) : null]))] : []),
      person('Renter', r.renter, 'renter'), person('Lister', r.lister, 'lister'),
      quiet('Never read one side\'s phone or email to the other. Pass messages on.'),
      ...(m ? [kv([['Rental terms', m.signed_at ? `Signed ${when(m.signed_at)}` : 'Not signed'], ...(m.answers ?? []).map((x): [string, string] => [x.label, x.value]), ...(m.booked_by ? [['Booked by', `${m.booked_by}: ${m.book_now_reason}`] as [string, string]] : []),
        ...(m.cancelled_at ? [['Cancelled', `${when(m.cancelled_at)} by ${m.cancelled_by}${m.cancel_reason ? `: ${m.cancel_reason}` : ''}`] as [string, string]] : []), ...m.refunds.map((x): [string, string] => [`Refund ${money(x.amount_cents, cur)}`, `${REFUND[x.status] ?? x.status}: ${x.reason}`])])] : []),
      ...(m?.proposals?.length ? [h2('Changes that need a yes'), ...m.proposals.map((x) => card([p(`${changeWho(x, 'staff')}, ${changeState(x)}`), quiet(`${changeDays(x)}: ${changeMoney(x, cur)}.${x.note ? ` ${x.note}` : ''}`), x.can_withdraw && sells ? button('Take it back', 'request_propose_end', { id }, { quiet: true }) : null]))] : []),
      h2('Actions'),
      ...(sells && ['new', 'needs_info', 'offered'].includes(r.status) ? [link(r.status === 'offered' ? 'Change the quote' : 'Make a quote', `/staff/requests/${id}/quote`)] : []),
      ...(open && ops ? [button('Accept for the lister', 'request_answer', { id, action: 'accept' }, { confirm: 'Accept this request for the lister?' }), button('Decline for the lister', 'request_answer', { id, action: 'decline' }, { confirm: 'Decline this request?', danger: true })] : []),
      ...(r.status === 'confirmed' && ops ? [button('Mark picked up', 'request_mark', { id, what: 'picked_up' })] : []),
      ...(r.status === 'active' && ops ? [button('Mark returned', 'request_mark', { id, what: 'returned' })] : []),
      ...((r.status === 'confirmed' || r.status === 'active') && may(c, 'admin', 'support', 'trust_safety') ? [form('later', 'request_later', 'Save the later return', [date('day', 'Later return: back on', r.end_date, req), text('time', 'Back by (18:00)', '', req), text('reason', 'Who agreed, and how', '', req)], { id })] : []),
      ...(sells && out && !m?.proposals?.some((x) => x.status === 'open') ? [h2('Ask for a yes first'), form('propose', 'request_propose', 'Ask them', [select('to', 'Who has to say yes', [['', 'Choose'], ['renter', 'The renter'], ['lister', 'The lister']], '', req), ...(r.hours ? [] : [...(r.status === 'active' ? [] : [date('start', 'First day', r.start_date)]), date('end', 'Last day', r.end_date)]), text('price', 'Price for the whole rental, before fees (empty keeps the price a day)'), long('note', 'Message to them')], { id })] : []),
      ...(sells && out && !r.hours ? [h2('Add days for the renter'), form('extend', 'request_extend', 'Ask for the extra days', [date('end', 'New last day', '', req)], { id }), quiet('The same rules as on the renter\'s own page. The days count once they are paid.')] : []),
      ...((sells || may(c, 'finance')) && m?.owed?.length ? [button('Ask the renter to pay', 'request_collect', { id }, { confirm: 'Email the renter what is still to pay, with the button to pay it?', quiet: true })] : []),
      ...(ops && ['confirmed', 'active', 'returned'].includes(r.status) ? [h2('Put a step right'), quiet(`For a step that was written down late or by mistake. Nobody is told.${m?.picked_up_at ? ` Picked up ${when(m.picked_up_at)}` : ''}${m?.returned_at ? ` Back ${when(m.returned_at)}` : ''}`),
        form('step', 'request_step', 'Save it, tell nobody', [select('step', 'What is right', [['', 'Choose'], ['picked_up', 'Picked up at this time'], ...(r.status === 'confirmed' ? [] : [['returned', 'Back at this time'] as [string, string]]), ...(r.status === 'active' ? [['undo_picked_up', 'It was not picked up yet'] as [string, string]] : r.status === 'returned' ? [['undo_returned', 'It is still out'] as [string, string]] : [])], '', req), date('day', 'Day (empty is now)'), text('time', 'Time (18:00)'), text('reason', 'Why (kept with the rental)', '', req)], { id })] : []),
      note('accent', 'Refunds, cancellations with a refund, deposit releases and payments taken another way are done on the website.'),
      h2('Messages and notes'),
      list((r.messages ?? []).map((x, i) => ({ id: String(i), title: x.body, detail: `${x.staff_only ? 'Staff note' : plainWords(x.from)} · ${when(x.at)}` })), 'No messages yet.'),
      ...(talks(r.status) && may(c, 'admin', 'support', 'trust_safety') ? [form('message', 'request_message', 'Send the message', [long('text', 'Write to both: the renter and the lister read it', '', req)], { id })] : []),
      form('note', 'order_note', 'Add note', [long('text', 'Staff note (never shown to customers)', '', req)], { id })
    ] };
  },
  acts: { ...dos('request_answer', 'request_mark', 'request_later', 'request_message', 'order_note', 'deposit_clear', 'request_propose', 'request_propose_end', 'request_extend', 'request_collect', 'request_step'), ...phoneActs }
});

// a request becomes a quote: fill what you know, see what the renter gets and what is missing, send it or keep a draft
page({
  route: '/staff/requests/:id/quote', roles: ['admin', 'support', 'trust_safety', 'marketing'],
  get: async (c) => {
    const id = idOf(c), typed = Object.fromEntries(QUOTE_FIELDS.filter((k) => c.query.has(k)).map((k) => [k, c.query.get(k)!.slice(0, 2000)]));
    let v: QuoteView;
    try { v = await asStaff<QuoteView>('staff_read', 'request_quote', { id, ...typed }); } catch (e) { return { title: 'Make a quote', blocks: [note('bad', said(e)), link('Back to the request', `/staff/requests/${id}`)] }; }
    const f = v.form, values = { start: f.start, end: f.end, price: f.price ?? '', note: f.note ?? '', agreed: f.agreed ?? '' }, ready = v.lines.every((x) => x.done || x.optional);
    return { title: `${v.again ? 'Change the quote' : 'Make a quote'} for ${v.number}`, blocks: [
      quiet(`${v.title}. Asked for ${dayRange(v.asked.start_date, v.asked.end_date)}, ${money(v.asked.total_cents, v.asked.currency)} in all.${v.saved_at ? ` Your draft was saved ${when(v.saved_at)}` : ''}`),
      form('quote', 'see', 'See the quote', [...(v.hourly ? [] : [date('start', 'First day', f.start), date('end', 'Last day', f.end)]), text('price', 'Price for the whole rental, before fees (empty keeps the listing\'s price)', f.price), long('note', 'Message to the renter (optional)', f.note), text('agreed', 'Who agreed for the lister, and how', f.agreed)]),
      h2('What the renter gets'), v.quote.problem ? note('bad', v.quote.problem) : kv(quoteRows(v)),
      ...readyBlocks(v.lines, 'the quote'),
      ...(ready ? [button(v.again ? 'Send the new quote' : 'Send the quote', 'send', values, { confirm: 'Email this quote to the renter and tell the lister?' })] : [quiet('It can be sent once the lines above are done. Press See the quote after you filled them.')]),
      button('Save as a draft', 'draft', { ...values, draft_id: v.draft_id ?? '', title: `${v.number}: ${v.title}` }, { quiet: true })
    ] };
  },
  acts: { see: (c) => Promise.resolve({ to: `/staff/requests/${idOf(c)}/quote?${new URLSearchParams(QUOTE_FIELDS.map((k) => [k, String(c.body[k] ?? '').slice(0, 2000)]))}` }),
    send: (c) => staffDoIn('request_offer', { ...c.body, id: idOf(c) }), draft: async (c) => done(await saveQuote(formData({ ...c.body, id: idOf(c) }))) }
});

// ---- which items are available
page({
  route: '/staff/availability',
  get: async (c) => {
    const d = /^\d{4}-\d{2}-\d{2}$/;
    const from = d.test(q(c, 'from')) ? q(c, 'from') : todayIso(), till = d.test(q(c, 'to')) ? q(c, 'to') : from;
    type Row = { id: string; slug: string; title: string; category: string | null; units: number; price_day_cents: number | null; free: boolean; free_units: number; reason: string | null; next_free: string | null };
    const WHY: Record<string, string> = { booked: 'Booked', blocked: 'Blocked by the lister', closed: 'Closed on one of those days', not_yet: 'Not available yet', still_out: 'Still out: mark that rental returned first' };
    let rows: Row[] = [], problem = '';
    try { rows = await asStaff<Row[]>('staff_read', 'availability', { from, to: till, category: q(c, 'category'), max_day: q(c, 'max_day') }); } catch (e) { problem = said(e); }
    return { title: 'Which items are available', blocks: [
      form('dates', 'find', 'Show', [date('from', 'Pickup', from, req), date('to', 'Return', till, req), text('category', 'Category (optional)', q(c, 'category')), text('max_day', 'Highest price a day (optional)', q(c, 'max_day'))]),
      problem ? note('bad', problem) : quiet(`${rows.filter((r) => r.free).length} of ${rows.length} live listings are available from ${day(from)} to ${day(till)}.`),
      list(rows.map((r) => ({ id: r.id, title: r.title, detail: `${perDay(r.price_day_cents, r.category)} · ${r.free ? `Available (${r.free_units} of ${r.units})` : `${WHY[r.reason ?? ''] ?? r.reason ?? 'Not available'}, available next ${r.next_free ? day(r.next_free) : 'not in 90 days'}`}`, to: `/listing/${r.slug}`, badge: r.free ? { text: 'Available', tone: 'ok' as const } : { text: 'Not available', tone: 'warn' as const } })), 'No live listings match.')
    ] };
  },
  acts: { find: find('/staff/availability', ['from', 'to', 'category', 'max_day']) }
});

// ---- book it now
page({
  route: '/staff/book',
  get: async (c) => {
    const [found, drafts, holds] = await Promise.all([asStaff<Array<{ slug: string; title: string; category_id: string | null; lister: string; price_day_cents: number; rent_mode: string; units: number }>>('staff_read', 'book_search', { q: q(c, 'q') }),
      asStaff<Array<{ id: string; title: string; data: Record<string, string>; updated_at: string }>>('staff_read', 'drafts', { kind: 'book_now' }),
      asStaff<Array<{ id: string; title: string; start_date: string; end_date: string; expires_at: string; by: string | null }>>('staff_read', 'holds')]);
    const draft = q(c, 'draft'), d = drafts.find((x) => x.id === draft)?.data ?? {};
    const v = (k: string) => d[k] ?? (k === 'slug' ? q(c, 'slug') : '');
    const rental: Field[] = [text('slug', 'Listing address (the part after /listing/)', v('slug'), req), email('renter_email', 'Renter email (their Ajar account)', v('renter_email'), req), date('start', 'First day', v('start'), req), date('end', 'Last day', v('end')),
      text('units', 'Units', v('units') || '1'), text('price', 'Price for the whole rental (CAD, optional)', v('price')), text('start_time', 'Start time, for an hourly rental (14:00)', v('start_time')), text('hours', 'Hours, for an hourly rental', v('hours')),
      text('reason', 'Why you are booking for them', v('reason'), req), long('message', 'Message to the lister (optional)', v('message'))];
    return { title: 'Book it now', blocks: [
      quiet('For a renter who asks by phone or chat. They get an email to sign the rental terms and pay; nothing is booked until they pay.'),
      ...(c.query.get('saved') ? [note('ok', 'Draft saved. It is below whenever you come back.')] : []),
      form('find', 'find', 'Search', [text('q', 'Find a live listing', q(c, 'q'))]),
      list(found.map((f) => ({ id: f.slug, title: f.title, detail: `${f.lister} · ${f.rent_mode === 'hourly' ? 'by the hour' : perDay(f.price_day_cents, f.category_id)}`, to: to('/staff/book', { slug: f.slug, q: q(c, 'q') }) })), 'No live listing matches.'),
      ...(may(c, 'admin', 'support', 'marketing') ? [h2('The rental'), form('book', 'book', 'Book it for the renter', rental, { draft_id: draft }, 'Set up this rental and email the renter to sign and pay?'),
        form('draft', 'draft', 'Save as a draft', [text('slug', 'Listing address', v('slug')), email('renter_email', 'Renter email', v('renter_email')), date('start', 'First day', v('start')), date('end', 'Last day', v('end')), text('reason', 'Why', v('reason'))], { draft_id: draft })]
        : [note('accent', 'Admin, Support and Marketing book for renters. You can hold days below while a renter decides.')]),
      h2('My drafts'), ...(drafts.length ? drafts.flatMap((x) => [list([{ id: x.id, title: x.title || 'Draft', detail: when(x.updated_at), to: `/staff/book?draft=${x.id}` }]), button('Close the draft', 'draft_close', { id: x.id }, { quiet: true })]) : [quiet('No drafts.')]),
      h2('Hold days while a renter decides'),
      form('hold', 'hold_set', 'Hold the days', [text('slug', 'Listing address', v('slug'), req), date('start', 'First day', '', req), date('end', 'Last day'), text('note', 'Note')]),
      ...(holds.length ? holds.flatMap((h) => [list([{ id: h.id, title: h.title, detail: `${dayRange(h.start_date, h.end_date)} · until ${when(h.expires_at)}${h.by ? ` · ${h.by}` : ''}` }]), button('Let go', 'hold_set', { id: h.id, remove: 'true' }, { quiet: true })]) : [quiet('No days are held.')])
    ] };
  },
  acts: { ...dos('draft_close', 'hold_set'), find: find('/staff/book', ['q']),
    book: async (c) => (may(c, 'admin', 'support', 'marketing') ? done(await bookNow(formData(c.body))) : refuse('refused', 'Admin, Support and Marketing book for renters.', 403)),
    draft: async (c) => done(await saveDraft(formData(c.body))) }
});

// ---- deposits, quotes
page({
  route: '/staff/deposits',
  get: async () => {
    const rows = await asStaff<Array<{ id: string; number: string; status: string; end_date: string; listing: string; deposit_cents: number; deposit_error: string | null; ready: boolean; open_claims: number; waits: HoldWait[] }>>('staff_read', 'deposits');
    return { title: 'Deposits', blocks: [quiet('A hold is not money received. It goes back by itself after a rental closes, unless something is still open.'),
      list(rows.map((d) => ({ id: d.id, title: `${d.number}: ${d.listing}`, detail: `Last day ${day(d.end_date)} · hold ${money(d.deposit_cents)}${d.waits.length ? ` · ${[...new Set(d.waits.map((w) => w.label))].join(', ')}` : ''}`, to: `/staff/requests/${d.id}`,
        badge: d.deposit_error ? { text: 'Hold refused', tone: 'bad' as const } : d.waits.length ? { text: 'Waits', tone: 'warn' as const } : d.ready && !d.open_claims ? { text: 'Ready to release', tone: 'ok' as const } : { text: d.status === 'active' ? 'Still out' : 'Waiting' } })), 'No deposit holds are open.')] };
  }
});

page({
  route: '/staff/quotes',
  get: async () => {
    const all = await asStaff<Array<{ id: string; kind: 'quote' | 'wanted'; place: string | null; budget_cents: number | null; matches: number; guest: boolean; number: string; title: string; status: string; quantity: number; start_date: string; end_date: string; category: string | null; created_at: string; invited: number; replies: number; low_cents: number | null; request_id: string | null }>>('staff_read', 'quotes');
    const STATUS: Record<string, string> = { open: 'Open', accepted: 'Accepted', closed: 'Closed by the renter', expired: 'Closed after 7 days' };
    const rows = all.filter((x) => x.kind === 'quote'), wanted = all.filter((x) => x.kind === 'wanted');
    return { title: 'Requests and quotes', blocks: [h2('Wanted'), quiet('What people could not find. We email them when a match is listed. Help them by hand: ask a rental shop, or find a lister.'),
      ...(wanted.length ? wanted.map((x) => card([p(`${x.number}: ${x.title}`), quiet(`${x.place ?? 'Anywhere'} · ${dayRange(x.start_date, x.end_date)}${x.budget_cents ? ` · up to ${money(x.budget_cents)} a day` : ''} · ${x.matches} ${x.matches === 1 ? 'match' : 'matches'} · ${x.status === 'open' ? 'watching' : x.status === 'expired' ? 'days passed' : 'stopped'}${x.guest ? ' · guest' : ''}`), x.status === 'open' ? button('Stop', 'wanted_close', { id: x.id }, { quiet: true, confirm: 'Stop this request? The person gets no more email about it.' }) : null])) : [quiet('Nobody has asked yet.')]),
      h2('Quote requests'), quiet('Renters ask listers in a category for a price on a bigger or unusual need.'),
      list(rows.map((x) => ({ id: x.id, title: `${x.number}: ${x.title}`, detail: `${x.category ?? 'No category'} · ${dayRange(x.start_date, x.end_date)} · ${x.quantity} wanted · ${x.invited} listers, ${x.replies} replies${x.low_cents ? `, lowest ${money(x.low_cents)}` : ''} · ${day(x.created_at)}`, badge: { text: STATUS[x.status] ?? x.status }, to: x.request_id ? `/staff/requests/${x.request_id}` : undefined })), 'No quote requests yet.')] };
  },
  acts: dos('wanted_close')
});

// ---- check-in visits
type Visit = { id: string; seq: number; due_on: string; status: string; bucket: string; slot_at: string | null; done_at: string | null; damage_found: boolean | null; number: string; title: string };
page({
  route: '/staff/checkins',
  get: async (c) => {
    const d = await asStaff<{ settings: { enabled: boolean; min_nights: number; interval_days: number; photo_min: number; checklist: string[] }; visits: Visit[] }>('staff_read', 'checkin_queue', {});
    const part = ([b, title]: [string, string]): Block[] => { const rows = d.visits.filter((v) => v.bucket === b); return rows.length ? [h2(`${title} (${rows.length})`), list(rows.map((v) => ({ id: v.id, title: v.title, to: `/staff/checkins/${v.id}`, detail: `Rental ${v.number}, visit ${v.seq}, ${b === 'booked' ? when(v.slot_at) : b === 'done' ? when(v.done_at) : `due ${day(v.due_on)}`}${v.damage_found ? ', damage noted' : ''}` })))] : []; };
    return { title: 'Check-in visits', blocks: [quiet(`Long rentals get a short check about every ${d.settings.interval_days} days.${d.settings.enabled ? '' : ' Check-in visits are switched off.'}`),
      ...(d.visits.length ? ([['booked', 'Booked'], ['overdue', 'Overdue'], ['due', 'Waiting for a time'], ['done', 'Done in the last 30 days']] as Array<[string, string]>).flatMap(part) : [quiet('No check-in visit in the next week.')]),
      ...(may(c, 'admin') ? [h2('Settings'), form('settings', 'checkin_settings', 'Save the settings', [toggle('enabled', 'Check-in visits are on', d.settings.enabled), text('min_nights', 'Days a rental needs', d.settings.min_nights), text('interval_days', 'Days between visits', d.settings.interval_days), text('photo_min', 'Photos needed', d.settings.photo_min), long('checklist', 'Checklist, one line each', d.settings.checklist.join('\n'))])] : [])] };
  },
  acts: dos('checkin_settings')
});

type V = { id: string; seq: number; due_on: string; status: string; slot_at: string | null; picked_by: string | null; checklist: Record<string, boolean> | null; notes: string | null; done_at: string | null; closed_reason: string | null; request_id: string; number: string; title: string; renter_first: string; lister_first: string; settings: { checklist: string[]; photo_min: number }; slots: string[]; photos: Array<{ id: string; key: string }> };
const visit = async (c: Ctx) => { const v = await asStaff<V | null>('staff_read', 'checkin_visit', { id: idOf(c) }); return v?.id ? v : gone(); };
page({
  route: '/staff/checkins/:id',
  get: async (c) => {
    const v = await visit(c), open = v.status === 'due' || v.status === 'booked';
    return { title: `Check-in visit ${v.seq}: ${v.title}`, blocks: [
      link(`Rental ${v.number}`, `/staff/requests/${v.request_id}`),
      p(`${v.renter_first} (renter) and ${v.lister_first} (lister). Due ${day(v.due_on)}. ${v.slot_at ? `Booked for ${stop(when(v.slot_at))}` : 'No time yet.'}`),
      ...(open && v.slots.length ? [form('time', 'book', 'Save the time', [select('at', 'Set the time after a call', v.slots.map((s): [string, string] => [s, when(s)]), v.slot_at ?? v.slots[0])])] : []),
      h2(`Photos (${v.photos.length})`),
      ...(v.photos.length ? await Promise.all(v.photos.map(async (ph) => image(await mediaUrl(c, ph.key), 'Check-in visit photo'))) : [quiet('The lister adds them on the rental page.')]),
      ...(open ? [h2('Checklist'), ...(v.photos.length < v.settings.photo_min ? [note('warn', `It needs ${v.settings.photo_min} photos from the lister first.`)] : []),
        form('record', 'complete', 'Record the check-in visit', [...v.settings.checklist.map((item, i) => select(`ok${i}`, item, [['', 'Choose'], ['yes', 'Yes'], ['no', 'No']], '', req)), toggle('damage', 'Damage was found', false), long('notes', 'What was found')]),
        form('skip', 'skip', 'Skip this check-in visit', [text('reason', 'Why (kept with the rental)', '', req)])] : []),
      ...(v.status === 'done' ? [h2(`Done ${when(v.done_at)}`), ...Object.entries(v.checklist ?? {}).map(([k, ok]) => p(`${ok ? 'Yes' : 'No'}: ${k}`)), ...(v.notes ? [p(v.notes)] : [])] : []),
      ...(v.status === 'skipped' || v.status === 'cancelled' ? [note('accent', `${v.status === 'skipped' ? 'Skipped' : 'Cancelled'}: ${v.closed_reason}`)] : [])
    ] };
  },
  acts: {
    book: (c) => staffDoIn('checkin', { op: 'book', id: idOf(c), at: c.body.at }),
    skip: (c) => staffDoIn('checkin', { op: 'skip', id: idOf(c), reason: c.body.reason }),
    complete: async (c) => {
      const v = await visit(c);
      return staffDoIn('checkin', { op: 'complete', id: v.id, notes: c.body.notes }, (fd) => {
        v.settings.checklist.forEach((item, i) => { fd.append('item', item); fd.set(`ok:${item}`, String(c.body[`ok${i}`] ?? '')); });
        if (c.body.damage === true) fd.set('damage', 'on');
      });
    }
  }
});

// ---- claims
interface Row { id: string; number: string; title?: string; kind: string; status: string; amount_cents: number; approved_cents?: number | null; created_at?: string; decided_at?: string | null }
page({
  route: '/staff/claims',
  get: async () => {
    const d = await asStaff<{ open: Row[]; recent: Row[] }>('staff_read', 'claims');
    const rows = (l: Row[]) => l.map((x) => ({ id: x.id, title: `${x.number}${x.title ? `: ${x.title}` : ''}`, detail: `${CLAIM_KIND[x.kind] ?? x.kind} · ${money(x.approved_cents ?? x.amount_cents)}${x.created_at ? ` · ${day(x.created_at)}` : x.decided_at ? ` · ${day(x.decided_at)}` : ''}`, to: `/staff/claims/${x.id}`, badge: { text: CLAIM_STATE[x.status] ?? x.status } }));
    return { title: 'Claims', blocks: [quiet('A lister opens a claim while the item is out or within the return window.'), list(rows(d.open), 'No open claims.', 'Open'), list(rows(d.recent), 'Nothing answered yet.', 'Recently answered')] };
  }
});

interface Claim { id: string; number: string; request_id: string; title: string; kind: string; status: string; amount_cents: number; approved_cents: number | null; description: string; renter_note: string | null; decision_note: string | null; deposit_cents: number | null; currency: string; hold: string | null; kind_label: string | null; extra_error: string | null; evidence: Ev[]; missing: string[]; finance_limit_cents: number; handovers: Check[] }
page({
  route: '/staff/claims/:id',
  get: async (c) => {
    const id = idOf(c);
    const [d, rentalsWrite] = await Promise.all([asStaff<Claim | null>('staff_read', 'claim', { id }), mayChange('rentals')]);
    if (!d?.id) return gone();
    const team = may(c, 'admin', 'trust_safety') && rentalsWrite, decide = d.status === 'open' && team;
    const evidence: Block[] = [];
    for (const e of d.evidence) {
      evidence.push(quiet(`${EV_KIND[e.kind] ?? e.kind} · ${EV_SOURCE[e.source] ?? e.source} · ${when(e.at)}`));
      if (e.kind === 'timeline') evidence.push(kv(Object.entries(e.detail).filter(([, v]) => v !== null && v !== undefined).map(([k, v]): [string, string] => [k.replace(/_/g, ' '), /_at$|due_back/.test(k) ? when(String(v)) : String(v)])));
      else if (e.key && e.content_type !== 'application/pdf') evidence.push(image(await mediaUrl(c, e.key), e.label));
      else if (e.key) evidence.push(button(`Open ${e.label || 'the document'} (PDF)`, 'pdf', { key: e.key }, { quiet: true }));
      else evidence.push(p(e.label));
    }
    const handovers: Block[] = [];
    for (const h of d.handovers) {
      const inside: Block[] = [{ t: 'h3', text: `${STAGE[h.stage]} check by the ${h.by_role}` }];
      if (h.serial) inside.push(quiet(serialWords(h)!));
      for (const [i, it] of h.items.entries()) {
        inside.push(p(`${it.label}: ${h.results[i]?.ok === false ? 'Not fine' : 'Fine'}${h.results[i]?.note ? `, ${h.results[i]!.note}` : ''}`));
        for (const ph of h.photos.filter((x) => x.item === i)) inside.push(image(await mediaUrl(c, ph.key), `${it.label}, ${STAGE[h.stage]} photo`));
      }
      handovers.push(card(inside));
    }
    return { title: `Charge on ${d.number}: ${d.kind_label ?? CLAIM_KIND[d.kind] ?? d.kind}`, blocks: [
      link(`Rental ${d.number}`, `/staff/requests/${d.request_id}`),
      { t: 'stats', items: [{ label: 'Asked', value: money(d.amount_cents, d.currency) }, { label: `Deposit hold (${d.hold === 'authorized' ? 'in place' : 'none'})`, value: money(d.deposit_cents ?? 0, d.currency) }, { label: 'State', value: CLAIM_STATE[d.status] ?? d.status }] },
      h2('The lister says'), p(d.description), h2('The renter says'), p(d.renter_note ?? 'No answer yet.'),
      ...(d.decision_note ? [h2('Decision'), p(`${d.decision_note}${d.approved_cents ? ` (${money(d.approved_cents, d.currency)})` : ''}`)] : []),
      h2(`Evidence (${d.evidence.length})`), ...(d.status === 'open' && d.missing.length ? [note('bad', `Still needed before this charge can be approved: ${d.missing.map((x) => EV_NEED[x] ?? x).join('; ')}.`)] : []), ...evidence,
      ...((d.status === 'open' || d.status === 'approved') && team ? [photo('Add photos to the evidence', 'evidence', { label: 'Photo from the app', kind: 'upload' }, { group: `evidence:${idOf(c)}`, max: 20 }), form('evidence', 'evidence', 'Add the evidence', [select('kind', 'What it shows', [['upload', 'A photo or document'], ['return_photo', 'Stands in for the return check photo'], ['pickup_photo', 'Stands in for the pickup check photo'], ['document', 'The ticket, invoice or report']]), text('label', 'What is in the file (a few words)'), { id: 'file', kind: 'file', label: 'A photo or a PDF', accept: '*/*', maxBytes: 10 * 1024 * 1024, required: true }], { behind: `evidence:${idOf(c)}` })] : []),
      button('Download the dispute kit (PDF)', 'kit', {}, { quiet: true }),
      ...(d.extra_error ? [note('bad', `The card on file was not charged: ${d.extra_error}`)] : []),
      h2('Pickup and return'), ...(handovers.length ? handovers : [quiet('Neither side finished a check on this rental.')]),
      ...(decide ? [h2('Decide'), form('approve', 'approve', 'Approve', [text('amount', `Amount to approve (${d.currency.toUpperCase()})`, (d.amount_cents / 100).toFixed(2), req), text('note', 'Reason both sides read', '', req)]),
        form('decline', 'decline', 'Decline', [text('note', 'Reason both sides read', '', req)])] : []),
      ...(d.status === 'approved' ? [note('accent', `Approved. Collecting the charge is done on the website${(d.approved_cents ?? 0) > d.finance_limit_cents ? ' (above the Finance limit: an Admin collects it)' : ''}.`)] : [])
    ] };
  },
  acts: {
    approve: (c) => staffDoIn('claim_decide', { id: idOf(c), approve: 'true', amount: c.body.amount, note: c.body.note }),
    decline: (c) => staffDoIn('claim_decide', { id: idOf(c), approve: 'false', note: c.body.note }),
    kit: (c) => download(c, `/staff/claims/${idOf(c)}/kit`, fileName(`dispute-kit-${idOf(c).slice(0, 8)}`, 'pdf'), 'application/pdf'),
    pdf: async (c) => {
      const d = await asStaff<Claim | null>('staff_read', 'claim', { id: idOf(c) });
      const e = d?.evidence.find((x) => x.key === c.body.key);
      if (!e?.key) return gone();
      return download(c, `/staff/file?${new URLSearchParams({ kind: 'media', key: e.key })}`, fileName(e.label || 'evidence', 'pdf'), 'application/pdf');
    },
    // the website's own upload route, with the picked file's bytes: same size cap, type check and database permission
    evidence: upload(addEvidence, (c) => ({ claim: idOf(c), as: 'staff', label: String(c.body.label ?? ''), kind: String(c.body.kind ?? '') }), 'Added to the evidence.')
  }
});

// ---- checklists
interface CL { id: string; name: string; category_id: string | null; items: Array<{ label: string; photo: boolean }> }
page({
  route: '/staff/checklists',
  get: async (c) => {
    const d = await asStaff<{ team: CL[]; listers: number; categories: Array<{ id: string; name: string }> }>('staff_read', 'checklists');
    const edit = may(c, 'admin', 'trust_safety'), one = d.team.find((x) => x.id === q(c, 'edit'));
    const cat = (id: string | null) => d.categories.find((x) => x.id === id)?.name ?? 'Every category (general)';
    const fieldsOf = (x?: CL) => [text('name', 'Name', x?.name, req), long('items', 'Items, one per line; end a line with (photo) to ask for a photo', x?.items.map((i) => `${i.label}${i.photo ? ' (photo)' : ''}`).join('\n'), req)];
    if (one && edit) return { title: one.name, blocks: [quiet(cat(one.category_id)), form(`edit-${one.id}`, 'checklist_save', 'Save', fieldsOf(one), { id: one.id }),
      ...(one.category_id ? [button('Remove', 'checklist_save', { id: one.id, remove: 'true' }, { confirm: 'Remove this checklist?', danger: true })] : []), link('All checklists', '/staff/checklists')] };
    return { title: 'Checklists', blocks: [quiet(`Used at every pickup and return. Listers have made ${d.listers} of their own.`),
      ...d.team.map((x) => card([{ t: 'h3', text: x.name }, quiet(cat(x.category_id)), { t: 'bullets', items: x.items.map((i) => `${i.label}${i.photo && !/photo/i.test(i.label) ? ' (photo)' : ''}`) }, edit ? link('Edit', `/staff/checklists?edit=${x.id}`) : null])),
      ...(edit ? [h2('Add a checklist'), form('add', 'checklist_save', 'Add', [select('category_id', 'Category', [['', 'Every category'], ...d.categories.map((x): [string, string] => [x.id, x.name])]), ...fieldsOf()])] : [])] };
  },
  acts: dos('checklist_save')
});

// ---- live chat: the website inbox's own actions (kit chat), the database decides what the person may do
const WORDS: Record<string, string> = { ai: 'Assistant', waiting: 'Waiting for a person', human: 'With a person', closed: 'Closed' };
const chat = async (c: Ctx, action: string, extra: Record<string, unknown>) => {
  const r = (await staffAction(staffDb, c.staff!.id, { action, ...extra })) as Record<string, unknown>;
  return r.ok === false ? refuse('refused', String(r.error ?? 'That did not work.'), 422) : r;
};
page({
  route: '/staff/chat',
  get: async (c) => {
    const id = q(c, 'id', 40);
    if (UUID.test(id)) {
      const t = (await chat(c, 'thread', { id })) as unknown as { number: string; status: string; name: string | null; email: string | null; phone: string | null; page: string | null; reason: string | null; tastes?: Array<{ name: string; liked: boolean }>; email_stopped?: boolean; visitor_online: boolean; messages: Array<{ id: number; sender: string; body: string; staff: string | null; staff_only: boolean }> };
      return { title: t.name ?? t.number, live: 8, blocks: [
        quiet(`${WORDS[t.status] ?? t.status} · ${[t.email, t.phone, t.page].filter(Boolean).join(' · ') || 'No contact yet'}${t.visitor_online ? ' · on the site now' : ''}`),
        ...(t.reason ? [note('warn', `Handed over: ${t.reason}`)] : []),
        ...(tasteLine(t.tastes) ? [quiet(tasteLine(t.tastes))] : []),
        list(t.messages.map((m) => ({ id: String(m.id), title: m.body, detail: m.staff_only ? `Staff note${m.staff ? `, ${m.staff}` : ''}` : m.staff ?? (m.sender === 'visitor' ? 'Visitor' : 'Assistant') })), 'No messages yet.'),
        ...(t.status !== 'closed' ? [replyReach(t).ok ? quiet(replyReach(t).text) : note('warn', replyReach(t).text), form('reply', 'reply', 'Send', [long('body', 'Your reply', '', req), toggle('note', 'Staff-only note', false)], { id })] : []),
        ...(t.status !== 'human' && t.status !== 'closed' ? [button('Take this chat', 'take', { id })] : []),
        ...(t.status === 'human' ? [button('Hand back', 'release', { id }, { quiet: true })] : []),
        t.status !== 'closed' ? button('Close', 'close', { id }, { quiet: true }) : button('Reopen', 'reopen', { id }, { quiet: true })
      ] };
    }
    const status = ['open', 'waiting', 'mine', 'closed'].includes(q(c, 'status')) ? q(c, 'status') : 'open';
    const r = (await chat(c, 'inbox', { status })) as unknown as { chats?: Array<{ id: string; number: string; status: string; name: string | null; last_body: string | null; unread: number }> };
    return { title: 'Live chat', live: 8, blocks: [quiet('Visitors from ajar.rent. The assistant answers first and hands over when a person is needed.'),
      chips([['open', 'Open'], ['waiting', 'Waiting'], ['mine', 'Mine'], ['closed', 'Closed']].map(([k, l]) => [l!, to('/staff/chat', { status: k! }), k === status])),
      list((r.chats ?? []).map((x) => ({ id: x.id, title: x.name ?? x.number, detail: x.last_body ?? '', to: `/staff/chat?id=${x.id}`, badge: { text: x.unread ? `${x.unread} new` : WORDS[x.status] ?? x.status, tone: x.status === 'waiting' ? 'warn' as const : 'accent' as const } })), 'No chats here.')] };
  },
  acts: Object.fromEntries(['take', 'release', 'close', 'reopen', 'reply'].map((a) => [a, async (c: Ctx): Promise<ActResult> => {
    await chat(c, a === 'reply' && c.body.note === true ? 'note' : a, { id: c.body.id, body: String(c.body.body ?? '').slice(0, 4000) });
    return { reload: true };
  }]))
});
