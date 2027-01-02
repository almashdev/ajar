import type { Block } from '@almash/kit/native-app/view';
import { api } from '@/lib/db/repo';
import { STATUS_WORDS, day, dayRange, money, plural, when } from '@/lib/format';
import { SALE_WORDS, saleActions, type SaleStatus } from '@/lib/sale';
import { saleAct } from '@/server/actions/sale';
import { calendarSet } from '@/server/actions/listing';
import { wantedStop } from '@/server/actions/wanted';
import { listYours, type WantedNear } from '@/features/wanted/near';
import { rfqAccept, rfqClose, rfqCreate, rfqReply } from '@/server/actions/market';
import { companyInvite, companyJoin, companyList, companyMember, companySave } from '@/server/actions/company';
import { amount, button, date, form, gone, id, long, me, onWebsite, refuse, run, select, text, toggle, view, only } from './common';

interface O { id: string; number: string; title: string; slug: string; qty: number; total_cents: number; subtotal_cents: number; commission_cents: number; lister_earnings_cents: number; currency: string; status: SaleStatus; final_sale: boolean; return_until: string | null; paid_at: string | null; handed_at: string | null; tracking: string | null; return_reason: string | null; place: string | null; buyer: string; lister: string; messages: Array<{ by: 'buyer' | 'seller'; body: string; at: string }> }
function order(o: O, side: 'buyer' | 'seller', days: number): Block[] {
  const acts = saleActions(o, side, days), $ = (n: number) => money(n, o.currency), p = (what: string) => ({ id: o.id, what });
  const rows: [string, string][] = [['Order', `${o.number}${o.paid_at ? `, paid ${day(o.paid_at)}` : ''}`], ...(side === 'buyer' ? [['Paid', $(o.total_cents)], ['Seller', `${o.lister}${o.place ? `, ${o.place}` : ''}`]] : [['Sale', $(o.subtotal_cents)], ['Ajar commission', $(o.commission_cents)], ['You keep', $(o.lister_earnings_cents)], ['Buyer', o.buyer]]) as [string, string][],
    ...(o.tracking ? [['Handover note', o.tracking] as [string, string]] : []), ['Returns', o.final_sale ? 'Final sale' : o.return_until ? `Until ${day(o.return_until)}` : 'Open for the return days once handed over'], ...(o.return_reason ? [['Return reason', o.return_reason] as [string, string]] : [])];
  return [{ t: 'h3', text: `${o.qty > 1 ? `${o.qty} × ` : ''}${o.title}` }, { t: 'badges', items: [{ text: SALE_WORDS[o.status] }] }, { t: 'kv', rows }, { t: 'button', label: 'See the listing', kind: 'quiet', to: `/listing/${o.slug}` },
    ...(acts.includes('handed') ? [form(`handed-${o.id}`, 'Mark handed over', 'sale', [text('text', 'Note for the buyer (optional)')], p('handed'))] : []),
    ...(acts.includes('return') ? [form(`return-${o.id}`, 'Ask to return it', 'sale', [text('text', 'Why are you sending it back?', '', true)], p('return'))] : []),
    ...(acts.includes('received') || acts.includes('cancel') ? [onWebsite('Refunding or cancelling a paid order', '/account/orders')] : []),
    ...o.messages.map((m): Block => ({ t: 'card', blocks: [{ t: 'quiet', text: `${m.by === side ? 'You' : m.by === 'buyer' ? o.buyer : o.lister}, ${when(m.at)}` }, { t: 'p', text: m.body }] })),
    ...(acts.includes('message') ? [form(`message-${o.id}-${o.messages.length}`, 'Send', 'sale', [long('text', `Message the ${side === 'buyer' ? 'seller' : 'buyer'}`, '', true, 'Phone numbers and emails are hidden.')], p('message'))] : []), { t: 'divider' }];
}
view({
  route: '/account/orders', auth: 'member',
  get: async (c) => {
    const d = await api<{ bought: O[]; sold: O[]; handover_days: number }>('sale_mine', { account_id: me(c).id });
    return { title: 'My orders', path: '/account/orders', blocks: [
      { t: 'quiet', text: `Items you bought from listers, and items you sold. Sellers hand over within ${d.handover_days} days.` },
      { t: 'h2', text: 'Bought' }, ...(d.bought.length ? d.bought.flatMap((o) => order(o, 'buyer', d.handover_days)) : [{ t: 'quiet', text: 'Nothing bought yet.' } as Block, { t: 'button', label: 'See items for sale', to: '/buy', kind: 'quiet' } as Block]),
      { t: 'h2', text: 'Sold' }, ...(d.sold.length ? d.sold.flatMap((o) => order(o, 'seller', d.handover_days)) : [{ t: 'quiet', text: 'No sales yet. Turn on selling in any of your listings.' } as Block])
    ] };
  },
  // refunding and cancelling move money: website only
  acts: { sale: async (c) => (['handed', 'return', 'message'].includes(String(c.body.what)) ? run(saleAct)(c) : refuse('refused', 'Refund or cancel an order on the website.', 403)) }
});

view({
  route: '/account/cart', auth: 'member',
  get: async (c) => {
    const x = await api<{ ready: Array<{ id: string; title: string; start_date: string; end_date: string; total_cents: number; currency: string; lister: string }>; waiting: Array<{ id: string; title: string; start_date: string; end_date: string }> }>('cart', { account_id: me(c).id });
    return { title: 'My cart', path: '/account/cart', blocks: [
      { t: 'quiet', text: 'Rentals join your cart when the lister accepts your request.' },
      { t: 'list', title: 'Ready to pay', empty: 'Nothing to pay right now.', items: x.ready.map((l) => ({ id: l.id, title: l.title, detail: `From ${l.lister}, ${dayRange(l.start_date, l.end_date)}`, trailing: money(l.total_cents, l.currency), to: `/account/requests/${l.id}` })) },
      ...(x.ready.length ? [onWebsite('Paying', '/account/cart')] : []),
      ...(x.waiting.length ? [{ t: 'list', title: 'Waiting for the lister', items: x.waiting.map((w) => ({ id: w.id, title: w.title, detail: dayRange(w.start_date, w.end_date), to: `/account/requests/${w.id}` })) } as Block] : [])
    ] };
  }
});

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
view({
  route: '/account/calendar', auth: 'member',
  get: async (c) => {
    const x = await api<{ listings: Array<{ id: string; title: string }>; blocks: Array<{ id: string; title: string; start_date: string; end_date: string; units: number; note: string | null }>; closed: Array<{ id: string; title: string | null; kind: string; start_date: string | null; end_date: string | null; weekday: number | null; note: string | null }>; rentals: Array<{ id: string; number: string; title: string; start_date: string; end_date: string; status: string }> }>('calendar_mine', { account_id: me(c).id });
    const all: Array<[string, string]> = x.listings.map((l) => [l.id, l.title || 'Untitled draft']);
    return { title: 'My calendar', path: '/account/calendar', blocks: [
      { t: 'list', title: 'Rentals that hold days', empty: 'No rentals hold days right now.', items: x.rentals.map((r) => ({ id: r.id, title: r.title, detail: `${r.number}, ${dayRange(r.start_date, r.end_date)}, ${STATUS_WORDS[r.status] ?? r.status}`, to: `/account/requests/${r.id}` })) },
      { t: 'h2', text: 'Blocked days' }, ...(x.blocks.length ? x.blocks.flatMap((b): Block[] => [{ t: 'p', text: `${b.title}: ${dayRange(b.start_date, b.end_date)}${b.units > 1 ? `, ${b.units} items` : ''}${b.note ? `, ${b.note}` : ''}` }, button(`Unblock ${dayRange(b.start_date, b.end_date)}`, 'set', { what: 'unblock', id: b.id })]) : [{ t: 'quiet', text: 'Nothing is blocked.' } as Block]),
      ...(all.length ? [form('block', 'Block these days', 'set', [select('listing_id', 'Listing', all, '', true), date('start', 'First day', '', true), date('end', 'Last day', '', true), amount('units', 'How many to block', '1', true), text('note', 'Note for me (optional)')], { what: 'block' })] : []),
      { t: 'h2', text: 'Closed days' }, ...(x.closed.length ? x.closed.flatMap((d): Block[] => [{ t: 'p', text: `${d.title ?? 'Everything I list'}: ${d.kind === 'weekday' ? `Every ${DAYS[d.weekday ?? 0]}` : d.kind === 'range' ? dayRange(d.start_date ?? '', d.end_date ?? '') : dayRange(d.start_date ?? '', d.start_date ?? '')}${d.note ? `, ${d.note}` : ''}` }, button('Open again', 'set', { what: 'open', id: d.id })]) : [{ t: 'quiet', text: 'No closed days.' } as Block]),
      form('closed', 'Add closed days', 'set', [select('listing_id', 'For', [['', 'Everything I list'], ...all]), select('kind', 'Closed', [['weekday', 'Every week on a day'], ['date', 'One day'], ['range', 'A range of days']], 'weekday'), ...only('kind', ['weekday'], [select('weekday', 'Weekday', DAYS.map((d, i): [string, string] => [String(i), d]), '0')]), ...only('kind', ['date', 'range'], [date('start', 'Day, or first day')]), ...only('kind', ['range'], [date('end', 'Last day')]), text('note', 'Note (optional)')], { what: 'close' }),
      { t: 'quiet', text: 'Pickups and returns cannot fall on a closed day. Closed days inside a rental are not charged.' }
    ] };
  },
  acts: { set: run(calendarSet) }
});

const HSTATUS: Record<string, string> = { upcoming: 'Upcoming', on_rent: 'On rent', completed: 'Completed', cancelled_kept: 'Cancelled, charge kept' };
view({
  route: '/account/history', auth: 'member',
  get: async (c) => {
    const listing = /^[0-9a-f-]{36}$/.test(c.query.get('listing') ?? '') ? c.query.get('listing')! : '';
    const order_ = c.query.get('order') === 'oldest' ? 'oldest' : 'newest', page = Math.max(1, Math.min(1000, Number(c.query.get('page')) || 1));
    const h = await api<{ count: number; days: number; earnings_cents: number; listings: Array<{ id: string; title: string }>; rows: Array<{ id: string; number: string; title: string; start_date: string; end_date: string; days: number; earnings_cents: number; status: string }> }>('rental_history', { account_id: me(c).id, ...(listing ? { listing_id: listing } : {}), order: order_, page });
    const q = (o: Record<string, string>) => `/account/history?${new URLSearchParams({ ...(listing ? { listing } : {}), order: order_, ...o })}`;
    return { title: 'Rental history', path: '/account/history', blocks: [
      { t: 'stats', items: [{ label: 'rentals', value: String(h.count) }, { label: 'rental days', value: String(h.days) }, { label: 'you earn', value: money(h.earnings_cents) }] },
      form('filter', 'Show', 'filter', [select('listing', 'Listing', [['', 'All listings'], ...h.listings.map((l): [string, string] => [l.id, l.title])], listing), select('order', 'Order', [['newest', 'Newest first'], ['oldest', 'Oldest first']], order_)]),
      { t: 'list', empty: 'No rentals on your listings yet.', items: h.rows.map((r) => ({ id: r.id, title: r.title, detail: `${r.number}, ${day(r.start_date)} to ${day(r.end_date)}, ${plural(r.days, 'day')}, ${HSTATUS[r.status] ?? r.status}`, trailing: money(r.earnings_cents), to: `/account/requests/${r.id}` })) },
      { t: 'chips', items: [...(page > 1 ? [{ label: 'Previous 50', to: q({ page: String(page - 1) }) }] : []), ...(h.rows.length === 50 ? [{ label: 'Next 50', to: q({ page: String(page + 1) }) }] : [])] }
    ] };
  },
  acts: { filter: async (c) => ({ to: `/account/history?${new URLSearchParams({ listing: String(c.body.listing ?? ''), order: String(c.body.order ?? '') })}` }) }
});

interface Mine { id: string; kind: 'quote' | 'wanted'; stop_key: string; budget_cents: number | null; place: string | null; matches: Array<{ title: string; slug: string }>; number: string; title: string; quantity: number; start_date: string; end_date: string; status: string; expires_at: string; category: string; invited: number; request_id: string | null; replies: Array<{ id: string; price_cents: number; note: string; status: string; listing: { slug: string; title: string }; lister: string }> }
interface Inbox { id: string; number: string; title: string; details: string; quantity: number; start_date: string; end_date: string; delivery: boolean; status: string; category: string; place: string | null; mine: { price_cents: number; note: string; status: string; listing_id: string } | null }
const Q: Record<string, string> = { open: 'Open', accepted: 'Accepted', closed: 'Closed', expired: 'Closed after 7 days', sent: 'Sent', declined: 'Not chosen' };
view({
  route: '/account/quotes', auth: 'member',
  get: async (c) => {
    const [m, ib] = await Promise.all([api<{ quotes: Mine[]; categories: Array<{ id: string; name: string }>; places: Array<{ id: string; name: string }> }>('rfq_mine', { account_id: me(c).id }), api<{ quotes: Inbox[]; listings: Array<{ id: string; title: string; units: number }> }>('rfq_inbox', { account_id: me(c).id })]);
    const b: Block[] = [{ t: 'quiet', text: 'Need several items, long days or something unusual? Ask once and listers with that kind of item send you a price for the whole rental. Accept one and it becomes a rental at that price.' },
      { t: 'h2', text: 'Ask for quotes' }, form('rfq', 'Send to listers', 'create', [text('title', 'What you need, in a few words', '', true), select('category_id', 'Category', m.categories.map((x): [string, string] => [x.id, x.name]), '', true), select('place_id', 'Pickup area (optional)', [['', 'Anywhere in the GTA'], ...m.places.map((x): [string, string] => [x.id, x.name])]), date('start', 'First day', '', true), date('end', 'Last day'), text('quantity', 'How many', '1'), long('details', 'Details: what for, must-haves (20 characters or more)', '', true), toggle('delivery', 'I would like it delivered', false)]),
      { t: 'h2', text: 'My quote requests' }];
    for (const q of m.quotes.filter((x) => x.kind === 'quote')) {
      b.push({ t: 'h3', text: q.title }, { t: 'quiet', text: `${q.number}, ${Q[q.status] ?? q.status}, ${q.category}, ${q.quantity}, ${dayRange(q.start_date, q.end_date)}, sent to ${q.invited}${q.status === 'open' ? `, open until ${day(q.expires_at)}` : ''}` });
      if (q.request_id) b.push({ t: 'button', label: 'Open the rental', kind: 'quiet', to: `/account/requests/${q.request_id}` });
      if (!q.replies.length) b.push({ t: 'quiet', text: 'No quotes yet. They arrive here and by email.' });
      for (const r of q.replies) b.push({ t: 'card', blocks: [{ t: 'p', text: `${r.lister}: ${money(r.price_cents)}` }, { t: 'quiet', text: `${r.listing.title}. ${r.note ?? ''}` }, { t: 'button', label: 'See the item', kind: 'quiet', to: `/listing/${r.listing.slug}` },
        q.status === 'open' && r.status === 'sent' ? button('Accept', 'accept', { id: q.id, reply_id: r.id }, { confirm: `Accept ${money(r.price_cents)} from ${r.lister}? It becomes a rental for you to sign and pay.`, kind: 'primary' }) : { t: 'quiet', text: Q[r.status] ?? r.status }] });
      if (q.status === 'open') b.push(button('Close this request', 'close', { id: q.id }, { confirm: 'Close it? Listers can no longer quote.' }));
    }
    if (!m.quotes.some((x) => x.kind === 'quote')) b.push({ t: 'quiet', text: 'No quote requests yet.' });
    const wanted = m.quotes.filter((x) => x.kind === 'wanted');
    if (wanted.length) b.push({ t: 'h2', text: 'What I am looking for' });
    for (const q of wanted) b.push({ t: 'h3', text: q.title }, { t: 'quiet', text: `${q.number}, ${q.status === 'open' ? 'watching' : q.status === 'expired' ? 'days passed' : 'stopped'}, ${q.place ?? 'anywhere'}, ${dayRange(q.start_date, q.end_date)}${q.budget_cents ? `, up to ${money(q.budget_cents)} a day` : ''}` },
      ...(q.matches.length ? [{ t: 'chips', items: q.matches.map((x) => ({ label: x.title, to: `/listing/${x.slug}` })) } as Block] : []),
      ...q.replies.map((r): Block => ({ t: 'card', blocks: [{ t: 'p', text: `${r.lister}: ${money(r.price_cents)}` }, { t: 'quiet', text: `${r.listing.title}. ${r.note ?? ''}` }, ...(q.status === 'open' && r.status === 'sent' ? [button('Accept', 'accept', { id: q.id, reply_id: r.id }, { confirm: `Accept ${money(r.price_cents)} from ${r.lister}? It becomes a rental for you to sign and pay.`, kind: 'primary' as const })] : [])] })),
      ...(q.status === 'open' ? [button('Stop looking', 'stop', { key: q.stop_key, do: 'stop' })] : []));
    if (ib.quotes.length || ib.listings.length) {
      b.push({ t: 'h2', text: 'Requests sent to me' });
      if (!ib.quotes.length) b.push({ t: 'quiet', text: 'No requests yet.' });
      for (const q of ib.quotes) {
        b.push({ t: 'h3', text: q.title }, { t: 'quiet', text: `${q.number}, ${Q[q.status] ?? q.status}, ${q.category}${q.place ? `, ${q.place}` : ''}, ${q.quantity}, ${dayRange(q.start_date, q.end_date)}${q.delivery ? ', delivery asked' : ''}` }, { t: 'p', text: q.details });
        if (q.status === 'open' && (!q.mine || q.mine.status === 'sent')) b.push(form(`quote-${q.id}`, q.mine ? 'Change my quote' : 'Send my quote', 'reply', [select('listing_id', 'Listing', ib.listings.map((l): [string, string] => [l.id, `${l.title} (${l.units} to rent)`]), q.mine?.listing_id ?? '', true), text('price', 'Price for the whole rental, all items', q.mine ? (q.mine.price_cents / 100).toFixed(2) : '', true), long('note', 'Note to the renter (optional)', q.mine?.note ?? '')], { id: q.id }));
        else if (q.mine) b.push({ t: 'p', text: `My quote: ${money(q.mine.price_cents)}, ${Q[q.mine.status] ?? q.mine.status}` });
      }
    }
    return { title: 'Quotes', path: '/account/quotes', blocks: b };
  },
  acts: { create: run(rfqCreate), accept: run(rfqAccept), close: run(rfqClose), reply: run(rfqReply), stop: run(wantedStop) }
});

view({
  route: '/account/wanted', auth: 'member',
  get: async (c) => {
    const w = await api<WantedNear>('wanted_near', { account_id: me(c).id });
    return { title: 'Wanted near you', path: '/account/wanted', blocks: [
      { t: 'quiet', text: `${w.place ? `What people within ${w.km} km of ${w.place} want to rent.` : 'What people want to rent. Add your town on your profile to see the ones near you.'} List yours and we tell them the same day.` },
      ...w.rows.map((q): Block => ({ t: 'card', blocks: [{ t: 'h3', text: `${q.title}${q.quantity > 1 ? ` (${q.quantity})` : ''}` }, { t: 'quiet', text: `${q.place ?? 'Anywhere'}${q.km ? `, about ${q.km} km away` : ''}` }, { t: 'p', text: `${dayRange(q.start_date, q.end_date)}${q.budget_cents ? `, up to ${money(q.budget_cents)} a day` : ''}` }, ...(q.details ? [{ t: 'quiet', text: q.details } as Block] : []),
        ...(q.invited ? [{ t: 'button', label: 'Send a price', kind: 'quiet', to: '/account/quotes' } as Block] : []), { t: 'button', label: 'List yours', kind: 'primary', to: listYours(q) }] })),
      ...(w.rows.length ? [] : [{ t: 'quiet', text: 'Nobody near you is looking for something right now.' } as Block, { t: 'button', label: 'List an item anyway', to: '/account/listings/new' } as Block])
    ] };
  }
});

interface Co { name: string; legal_name: string | null; tax_number: string | null; address: string | null; billing_email: string; net_days: number; credit_limit_cents: number; open_cents: number; status: string }
const CSTATUS: Record<string, string> = { pending: 'Waiting for approval', approved: 'Approved: rent on invoice', on_hold: 'On hold until an overdue invoice is paid', closed: 'Closed' };
const ROLE: Record<string, string> = { owner: 'Owner', booker: 'Booker', viewer: 'Viewer' };
const profile = (c?: Co) => [text('name', 'Company name', c?.name, true), text('legal_name', 'Legal name (on invoices)', c?.legal_name), text('tax_number', 'GST/HST or tax number', c?.tax_number), { id: 'billing_email', kind: 'email' as const, label: 'Email for invoices', value: c?.billing_email ?? '' }, text('address', 'Billing address', c?.address)];
view({
  route: '/account/company', auth: 'member',
  get: async (c) => {
    const d = await api<{ on: boolean; company: Co | null; role?: string; net_days?: number; members?: Array<{ account_id: string; name: string; email: string; role: string }>; invites: Array<{ id?: string; email?: string; role: string; company?: string; expires_at?: string }>;
      shared?: Array<{ id: string; slug: string; title: string; note: string | null }>; to_invoice?: Array<{ id: string; number: string; title: string; total_cents: number; currency: string; booked_by: string }>; invoices?: Array<{ id: string; number: string; due_on: string; total_cents: number; currency: string; status: string; overdue: boolean }> }>('company_get', { account_id: me(c).id });
    const co = d.company, b: Block[] = [];
    if (!co) {
      b.push({ t: 'p', text: `Rent for your company on one monthly invoice: everything your team books in a month comes on one invoice on the 1st, due in ${d.net_days ?? 30} days.` });
      if (d.invites.length) b.push({ t: 'note', tone: 'accent', text: `You have an invite from ${d.invites.map((i) => i.company).join(', ')}. Open the link in the invite email to join.` });
      b.push(...(d.on ? [{ t: 'h2', text: 'Start a business account' } as Block, form('company', 'Send for approval', 'save', profile()), { t: 'quiet', text: 'We check the company and set its credit limit, usually within a business day. You become its owner.' } as Block] : [{ t: 'quiet', text: 'Business accounts are switched off for now.' } as Block]));
    } else {
      b.push({ t: 'kv', rows: [['Company', `${co.name}${co.legal_name ? ` (${co.legal_name})` : ''}`], ['State', CSTATUS[co.status] ?? co.status], ['Your role', ROLE[d.role ?? ''] ?? d.role ?? ''], ...(co.tax_number ? [['Tax number', co.tax_number] as [string, string]] : []), ...(co.status === 'approved' || co.status === 'on_hold' ? [['Terms', `Net ${co.net_days} days, credit limit ${money(co.credit_limit_cents)}, ${money(co.open_cents)} unpaid now`] as [string, string]] : [])] });
      if (d.role === 'owner') b.push({ t: 'h3', text: 'Company profile' }, form('company', 'Save', 'save', profile(co)));
      b.push({ t: 'h2', text: 'Team' });
      for (const m of d.members ?? []) b.push({ t: 'p', text: `${m.name}, ${m.email}, ${ROLE[m.role]}` }, ...(d.role === 'owner' && m.account_id !== me(c).id ? [form(`role-${m.account_id}`, 'Change role', 'member', [select('action', `Role of ${m.name}`, [['owner', 'Owner'], ['booker', 'Booker'], ['viewer', 'Viewer'], ['remove', 'Remove from the team']], m.role)], { member_id: m.account_id })] : []));
      if (d.role === 'owner') {
        b.push({ t: 'h3', text: 'Invite someone' }, form('invite', 'Send the invite', 'invite', [{ id: 'email', kind: 'email', label: 'Their email', required: true }, select('role', 'Role', [['booker', 'Booker'], ['viewer', 'Viewer'], ['owner', 'Owner']], 'booker')]));
        for (const i of d.invites) b.push({ t: 'quiet', text: `${i.email} (${ROLE[i.role]}), until ${day(i.expires_at)}` }, button(`Cancel the invite to ${i.email}`, 'member', { action: 'cancel_invite', invite_id: i.id ?? '' }));
      }
      b.push({ t: 'h2', text: 'Our shared list' });
      for (const l of d.shared ?? []) b.push({ t: 'button', label: l.title, kind: 'quiet', to: `/listing/${l.slug}` }, ...(l.note ? [{ t: 'quiet', text: l.note } as Block] : []), ...(d.role !== 'viewer' ? [button(`Take off ${l.title}`, 'list', { listing_id: l.id, on: 'false' })] : []));
      if (!d.shared?.length) b.push({ t: 'quiet', text: 'Nothing shared yet.' });
      b.push({ t: 'list', title: 'On the next invoice', empty: 'Nothing booked on invoice since the last one.', items: (d.to_invoice ?? []).map((q) => ({ id: q.id, title: q.title, detail: `${q.number}, booked by ${q.booked_by}`, trailing: money(q.total_cents, q.currency) })) },
        { t: 'list', title: 'Invoices', empty: 'No invoices yet.', items: (d.invoices ?? []).map((i) => ({ id: i.id, title: i.number, detail: `Due ${day(i.due_on)}, ${i.status === 'paid' ? 'paid' : i.status === 'void' ? 'cancelled' : i.overdue ? 'overdue' : 'open'}`, trailing: money(i.total_cents, i.currency), to: `/account/company/invoices/${i.id}` })) },
        button('Leave this business account', 'member', { action: 'remove' }, { confirm: 'Leave the business account? You can no longer rent on its invoice.' }));
    }
    return { title: 'My business account', path: '/account/company', blocks: b };
  },
  acts: { save: run(companySave), invite: run(companyInvite), member: run(companyMember), list: run(companyList) }
});
view({
  route: '/account/company/join', auth: 'member',
  get: async (c) => {
    const t = /^[A-Za-z0-9_-]{16,200}$/.test(c.query.get('t') ?? '') ? c.query.get('t')! : '';
    return { title: 'Join a business account', blocks: t ? [{ t: 'p', text: 'Join the team to rent on the company’s monthly invoice and share listings with your colleagues.' }, button('Join the team', 'join', { t }, { kind: 'primary' })] : [{ t: 'quiet', text: 'This link is not complete. Open the link in the invite email again.' }] };
  },
  acts: { join: run(companyJoin) }
});
view({
  route: '/account/company/invoices/:id', auth: 'member',
  get: async (c) => {
    const v = await api<{ number: string; issued_at: string; due_on: string; total_cents: number; tax_cents: number; currency: string; status: string; paid_at: string | null; company: { name: string; legal_name: string | null; tax_number: string | null; address: string | null; net_days: number }; lines: Array<{ number: string; title: string; start_date: string; end_date: string; booked_by: string; rental_cents: number; fees_cents: number; tax_cents: number; total_cents: number }> } | null>('company_invoice', { account_id: me(c).id, id: id(c) });
    if (!v) return gone();
    const $ = (n: number) => money(n, v.currency);
    return { title: `Invoice ${v.number}`, blocks: [
      { t: 'kv', rows: [['Billed to', `${v.company.legal_name ?? v.company.name}${v.company.address ? `, ${v.company.address}` : ''}`], ...(v.company.tax_number ? [['Tax number', v.company.tax_number] as [string, string]] : []), ['Issued', day(v.issued_at)], ['Due', day(v.due_on)], ['Tax', $(v.tax_cents)], ['Total', $(v.total_cents)], ['State', v.status === 'paid' ? `Paid ${day(v.paid_at)}` : v.status === 'void' ? 'Cancelled' : 'Open']] },
      ...v.lines.map((l): Block => ({ t: 'card', blocks: [{ t: 'p', text: `${l.title} (${l.number})` }, { t: 'quiet', text: `${dayRange(l.start_date, l.end_date)}, booked by ${l.booked_by}` }, { t: 'kv', rows: [['Rental', $(l.rental_cents)], ['Fees', $(l.fees_cents)], ['Tax', $(l.tax_cents)], ['Total', $(l.total_cents)]] }] })),
      { t: 'button', label: 'Back to my business account', kind: 'quiet', to: '/account/company' }
    ] };
  }
});
