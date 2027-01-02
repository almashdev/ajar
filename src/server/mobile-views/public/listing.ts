import { answerWords } from '@/features/listing/answers';
import { monthLines, type Calendar } from '@/features/item/calendar';
import { cancelLines, checksOf, getItRows, itemFaq, whoLine } from '@/features/item/facts';
import type { Question } from '@/features/item/Questions';
import { askListing } from '@/server/actions/questions';
import { protectionLines } from '@/features/listing/protection-words';
import type { Block, Field, ViewDoc } from '@almash/kit/native-app/view';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { CONDITIONS, STATUS_WORDS, day, dayRange, money, perDay } from '@/lib/format';
import { blockOf } from '@/server/blocks';
import { boot, setting } from '@/server/site';
import { priceFor, sendRequest, type Quote } from '@/server/actions/request';
import { memberBlock, toggleSaved } from '@/server/actions/trust';
import type { Addon, Handoff, Step } from '@/features/rentals/RentForm';
import type { Sale } from '@/features/market/BuyBox';
import { only } from '../account/common';
import { caught, done, formData, gone, view, type Ctx } from '../registry';
import { pickedNote } from './pick-note';
import { clockWords, todayIso } from '@/lib/dates';

// One listing: everything the website page shows, and the rent request. Choosing days first opens the same screen with
// the price in full (the server's quote), then the request is sent with the website's own action. Buying and paying are
// money actions and stay out of the app.
type Near = { slug: string; title: string; category_id: string | null; price_day_cents: number; place: string };
interface Listing {
  id: string; slug: string; title: string; status: string; currency: string; category: string; category_id: string; place: string; place_id: string; condition: string; description: string; rules: string; terms: string; store_terms: string | null;
  return_by?: number | null; price_day_cents: number; price_week_cents: number | null; price_month_cents: number | null; price_hour_cents: number | null; deposit_cents: number; min_days: number; available_from: string | null; turnaround_days: number; units: number;
  rent_mode: 'daily' | 'hourly' | 'both'; instant_book: boolean; mine: boolean; saved: boolean; shop: string | null; sale: Sale | null; checkout_steps: Step[]; handoff: Handoff | null; addons: Addon[];
  rating: { count: number; average: number | null }; reviews: Array<{ rating: number; body: string; reply: string | null; at: string; by: string }>;
  photos: Array<{ key: string; alt: string }>; files: Array<{ key: string; label: string }>; attributes: Array<{ label: string; value: string }>;
  lister: { first: string; since: string; verified: boolean; bio: string | null; business: string | null; listings: number; response_minutes?: number | null; accept_percent?: number | null; rating: { count: number; average: number | null }; email_checked: boolean; phone_checked: boolean; id_checked: boolean; rentals: number }; related: Near[]; lister_items: Near[];
  included: string; calendar: Calendar; weekend: { cents: number } | null; questions: Question[]; area: { lat: number; lng: number } | null;
}
const media = (key: string) => `${appUrl()}/media/${key}`;
const near = (title: string, list: Near[]): Block[] => (list?.length ? [{ t: 'list', title, items: list.map((r) => ({ id: r.slug, title: r.title, detail: `${perDay(r.price_day_cents, r.category_id)}, ${r.place}`, to: `/listing/${r.slug}` })) }] : []);
const WHEN = ['start', 'end', 'units', 'start_time', 'hours'] as const;

function quoteBlocks(q: Quote | null, slug: string, start: string, end: string, units: number): Block[] {
  if (!q) return [];
  if ('error' in q) return [{ t: 'note', tone: 'bad', text: q.error }];
  const rows: [string, string][] = [['Rental', money(q.rental_cents ?? q.subtotal_cents, q.currency)], ...(q.addons ?? []).map((x): [string, string] => [x.name, money(x.cents, q.currency)]), ['Service fee', money(q.renter_fee_cents, q.currency)],
    ...(q.tax_cents ? [['Tax', money(q.tax_cents, q.currency)] as [string, string]] : []), ['Total', money(q.total_cents, q.currency)], ...(q.deposit_cents ? [['Deposit hold (returned)', money(q.deposit_cents, q.currency)] as [string, string]] : [])];
  const taken = q.free_units < units;
  return [{ t: 'kv', rows }, ...(taken ? [{ t: 'note', tone: 'bad', text: q.free_units > 0 ? `Only ${q.free_units} available on those days.` : 'Those days are already booked.' } as Block] : []),
    ...(q.near?.length ? [{ t: 'h3', text: 'The nearest available days' } as Block, { t: 'chips', items: q.near.map((n) => ({ label: dayRange(n.start, n.end), to: `/listing/${slug}?start=${n.start}&end=${n.end}${units > 1 ? `&units=${units}` : ''}` })) } as Block] : []),
    ...(q.like?.length ? [{ t: 'list', title: 'Available on your days', items: q.like.map((x) => ({ id: x.slug, title: x.title, detail: perDay(x.price_day_cents), to: `/listing/${x.slug}?start=${start}&end=${end}` })) } as Block] : [])];
}

async function requestBlocks(l: Listing, c: Ctx): Promise<Block[]> {
  const v = Object.fromEntries(WHEN.map((k) => [k, c.query.get(k) ?? ''])) as Record<(typeof WHEN)[number], string>;
  const hourly = l.rent_mode === 'hourly' || (l.rent_mode === 'both' && c.query.get('by') === 'hour');
  const chosen = v.start && (hourly ? v.start_time && v.hours : v.end);
  const out: Block[] = [{ t: 'h2', text: 'Choose your days', id: 'request' }];
  if (l.rent_mode === 'both') out.push({ t: 'chips', items: [{ label: 'By the day', to: `/listing/${l.slug}`, on: !hourly }, { label: 'By the hour', to: `/listing/${l.slug}?by=hour`, on: hourly }] });
  // the days the website's calendar offers, for the app's
  const today = todayIso(), days = { booked: l.calendar.booked, closed: l.calendar.closed, min: l.available_from && l.available_from > today ? l.available_from : today, max: l.calendar.until };
  const dates: Array<Field & { days?: typeof days }> = hourly
    ? [{ id: 'start', kind: 'date', label: 'Day', value: v.start, required: true }, { id: 'start_time', kind: 'text', label: 'Start time (24 hour, like 14:30)', value: v.start_time, required: true }, { id: 'hours', kind: 'number', label: 'Hours', value: v.hours, required: true }]
    : [{ id: 'start', kind: 'date', label: 'First day', value: v.start, required: true, days }, { id: 'end', kind: 'date', label: 'Last day', value: v.end, required: true, days }];
  if (l.units > 1) dates.push({ id: 'units', kind: 'number', label: `How many (of ${l.units})`, value: v.units || '1' });
  out.push({ t: 'form', id: 'when', fields: dates, submit: { act: 'price', label: 'See the price', ...(hourly ? { params: { by: 'hour' } } : {}) } });
  if (!chosen) return out;
  const q = await priceFor({ slug: l.slug, start: v.start, end: hourly ? v.start : v.end, units: v.units || '1', hours: hourly ? v.hours : '' });
  out.push(...quoteBlocks(q, l.slug, v.start, v.end, Number(v.units) || 1));
  if (!q || 'error' in q) return out;
  if (!c.member) return [...out, { t: 'button', label: 'Sign in to send your request', kind: 'primary', to: `/sign-in?next=${encodeURIComponent(`/listing/${l.slug}?${c.query}`)}` }];
  const b = await boot();
  const tips = setting(b, 'tips_on', true) ? setting<number[]>(b, 'tips_percents', [10, 15, 20]) : [];
  const fields: Field[] = [];
  if (l.instant_book) fields.push({ id: 'how', kind: 'select', label: 'How do you want to book?', value: 'instant', options: [{ value: 'instant', label: 'Book instantly' }, { value: 'request', label: 'Request to book' }] });
  for (const a of l.addons ?? []) fields.push({ id: `addon_${a.id}`, kind: 'number', label: `${a.name}: how many${a.required ? ' (included)' : ` (0 to ${a.max_qty})`}`, value: a.required ? '1' : '0', ...(a.note ? { hint: a.note } : {}) });
  if (l.handoff && (l.handoff.delivery || l.handoff.shipping)) {
    fields.push({ id: 'handoff', kind: 'select', label: 'How do you want it?', value: 'pickup', options: [{ value: 'pickup', label: 'I will pick it up (free)' }, ...(l.handoff.delivery ? [{ value: 'delivery', label: 'Deliver it to me' }] : []), ...(l.handoff.shipping ? [{ value: 'shipping', label: 'Ship it to me' }] : [])] },
      ...only('handoff', ['delivery', 'shipping'], [{ id: 'handoff_address', kind: 'text', label: 'Street address and city' }, { id: 'handoff_postal', kind: 'text', label: 'Postal code' }]));
  }
  if (tips.length) fields.push({ id: 'tip_choice', kind: 'select', label: 'Tip for the lister (optional)', value: 'none', options: [{ value: 'none', label: 'No tip' }, ...tips.map((t) => ({ value: String(t), label: `${t}%` })), { value: 'custom', label: 'Other amount' }] }, ...only('tip_choice', ['custom'], [{ id: 'tip_amount', kind: 'number', label: 'Tip amount' }]));
  if (setting(b, 'promo_on', true)) fields.push({ id: 'promo', kind: 'text', label: 'Promo code (optional)' });
  for (const s of l.checkout_steps ?? []) {
    const id = `step_${s.id}`, label = s.required ? s.label : `${s.label} (optional)`;
    fields.push(s.kind === 'agree' ? { id, kind: 'switch', label } : s.kind === 'choice' ? { id, kind: 'select', label, required: s.required, options: s.choices.map((x) => ({ value: x, label: x })) } : { id, kind: s.kind === 'notes' ? 'long' : 'text', label, required: s.required, ...(s.help ? { hint: s.help } : {}) });
  }
  fields.push({ id: 'message', kind: 'long', label: 'Message to the lister', hint: 'What do you need it for? Phone numbers and emails are hidden.' });
  out.push(caught({ t: 'form', id: 'request', fields, submit: { act: 'send', label: l.instant_book ? 'Send' : 'Send rent request', params: { ...v, end: hourly ? '' : v.end, hours: hourly ? v.hours : '', start_time: hourly ? v.start_time : '' } } }, 'rent_request', true), { t: 'quiet', text: 'Nothing is charged for sending a request.' });
  return out;
}

view({
  route: '/listing/:slug', auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const l = await api<Listing | null>('listing_get', { slug: c.params.slug, account_id: c.member?.id ?? null });
    if (!l) return gone();
    const [b, blk] = await Promise.all([boot(), c.member && !l.mine ? blockOf(c.member.id, { listing: l.slug }) : null]);
    const live = l.status === 'published', cur = l.currency, sellOnly = l.sale?.mode === 'sell';
    const price: [string, string][] = sellOnly ? [] : [
      ...(l.rent_mode !== 'hourly' ? [['A day', money(l.price_day_cents, cur)] as [string, string]] : []), ...(l.rent_mode !== 'daily' && l.price_hour_cents ? [['An hour', money(l.price_hour_cents, cur)] as [string, string]] : []),
      ...(l.weekend ? [['A weekend', money(l.weekend.cents, cur)] as [string, string]] : []),
      ...(l.price_week_cents ? [['A week', money(l.price_week_cents, cur)] as [string, string]] : []), ...(l.price_month_cents ? [['A month', money(l.price_month_cents, cur)] as [string, string]] : []),
      ['Shortest rental', `${l.min_days} ${l.min_days === 1 ? 'day' : 'days'}`], ...(l.deposit_cents ? [['Deposit hold', money(l.deposit_cents, cur)] as [string, string]] : []),
      ...(l.available_from && l.available_from > todayIso() ? [['Available from', day(l.available_from)] as [string, string]] : []),
      ...(l.return_by && l.rent_mode !== 'hourly' ? [['Back on the last day by', clockWords(l.return_by)] as [string, string]] : []),
      ...(l.turnaround_days ? [['Between rentals', `${l.turnaround_days} ${l.turnaround_days === 1 ? 'day' : 'days'} after each return`] as [string, string]] : [])
    ];
    const included = [...l.included.split('\n').map((x) => x.replace(/^[\s*•-]+/, '').trim()).filter(Boolean), ...l.addons.filter((a) => a.required).map((a) => a.name)], name = l.lister.business ?? l.lister.first;
    const prose = (title: string, s: string | null | undefined): Block[] => (s ? [{ t: 'h2', text: title }, { t: 'p', text: s }] : []);
    const blocks: Block[] = [
      ...pickedNote(c.query),
      ...(!live ? [{ t: 'note', tone: 'warn', text: `Only you can see this page. Status: ${STATUS_WORDS[l.status] ?? l.status}.` } as Block] : []),
      ...(l.photos.length ? [] : [{ t: 'quiet', text: 'No photos yet.' } as Block]),
      ...l.photos.map((p, i): Block => ({ t: 'image', src: media(p.key), alt: p.alt || `${l.title}, photo ${i + 1}`, ratio: 1.33 })),
      { t: 'badges', items: [{ text: l.category }, { text: CONDITIONS[l.condition] ?? '' }, { text: `Pickup in ${l.place}` }, ...(l.instant_book ? [{ text: 'Instant book', tone: 'ok' as const }] : [])] },
      ...(price.length ? [{ t: 'kv', rows: price } as Block] : []),
      ...(l.sale ? [{ t: 'note', tone: 'accent', text: `${money(l.sale.price_cents, cur)} to buy${l.sale.left === 0 ? ', sold out' : ''}. The app does not take payments.` } as Block] : []),
      ...(!sellOnly && l.rent_mode === 'hourly' ? [{ t: 'quiet', text: 'This item is rented by the hour. Choose a day and a time to see if it is available.' } as Block] : []),
      ...(sellOnly || l.rent_mode === 'hourly' ? [] : [{ t: 'h2', text: 'Available days' } as Block, { t: 'kv', rows: monthLines(l.calendar, todayIso(), l.available_from) } as Block]),
      ...(live ? [{ t: 'custom', key: 'actions', props: { items: [...(l.mine ? [] : [{ label: l.saved ? 'Saved' : 'Save', icon: 'heart', on: l.saved, act: { act: 'save', label: 'Save' } }]), { label: 'Compare', icon: 'compare', to: `/compare?add=${l.slug}` }, { label: 'Share', icon: 'share', share: `${appUrl()}/listing/${l.slug}` }] } } as Block] : []),
      ...(l.mine ? [{ t: 'button', label: 'Edit my listing', to: `/account/listings/${l.id}` } as Block] : []),
      ...(live && !l.mine && !sellOnly ? await requestBlocks(l, c) : []),
      ...prose('About this item', l.description),
      ...(included.length ? [{ t: 'h2', text: 'What is included' } as Block, { t: 'bullets', items: included, style: 'checks' } as Block] : []),
      ...(l.attributes?.length ? [{ t: 'kv', rows: l.attributes.map((x): [string, string] => [x.label, x.value === 'yes' ? 'Yes' : x.value === 'no' ? 'No' : x.value]) } as Block] : []),
      ...(l.files?.length ? [{ t: 'h2', text: 'Files from the lister' } as Block, ...l.files.map((f): Block => ({ t: 'button', label: f.label, kind: 'quiet', to: media(f.key) }))] : []),
      { t: 'h2', text: l.handoff?.delivery || l.handoff?.shipping ? 'Pickup and delivery' : 'Pickup' }, { t: 'kv', rows: getItRows({ place: l.place, handoff: l.handoff, currency: cur }) },
      ...(l.area ? [{ t: 'places', center: { lat: Number(l.area.lat), lng: Number(l.area.lng) }, zoomKm: 12, markers: [{ lat: Number(l.area.lat), lng: Number(l.area.lng), title: `Around ${l.place}`, main: true }], credit: 'OpenStreetMap contributors' } as Block] : []),
      ...(sellOnly ? [] : [{ t: 'h2', text: 'If you cancel' } as Block, { t: 'bullets', items: cancelLines(setting(b, 'cancel_full_refund_hours', 48), setting(b, 'cancel_late_refund_percent', 50)) } as Block]),
      ...(live && !sellOnly ? [{ t: 'h2', text: 'If something gets damaged' } as Block, { t: 'bullets', items: protectionLines({ deposit: l.deposit_cents ? money(l.deposit_cents, cur) : null, returnHours: setting(b, 'return_window_hours', 48), answerDays: setting(b, 'claim_answer_days', 3), holdDays: setting(b, 'deposit_hold_days', 30) }) } as Block] : []),
      ...prose('Rules from the lister', l.rules),
      ...prose('The lister’s rental terms', [l.store_terms, l.terms].filter(Boolean).join('\n\n')),
      { t: 'h2', text: `Reviews${l.rating.count ? ` (${l.rating.count})` : ''}` },
      ...(l.reviews.length ? [...(l.rating.average ? [{ t: 'p', text: `${Number(l.rating.average).toFixed(1)} out of 5 from ${l.rating.count} ${l.rating.count === 1 ? 'rental' : 'rentals'}` } as Block] : []), ...l.reviews.map((r): Block => ({ t: 'card', blocks: [{ t: 'quiet', text: `${r.by}, ${day(r.at)}, ${r.rating} of 5` }, { t: 'p', text: r.body }, ...(r.reply ? [{ t: 'quiet', text: `The lister replied: ${r.reply}` } as Block] : [])] }))] : [{ t: 'quiet', text: 'No reviews yet. Reviews come only from renters after a finished rental.' } as Block]),
      { t: 'h2', text: 'Who you rent from' },
      { t: 'card', blocks: [{ t: 'h3', text: name }, { t: 'quiet', text: whoLine(l.lister) }, ...(l.lister.rating.count && l.lister.rating.average ? [{ t: 'p', text: `${Number(l.lister.rating.average).toFixed(1)} of 5 from ${l.lister.rating.count} ${l.lister.rating.count === 1 ? 'review' : 'reviews'}` } as Block] : []), ...(checksOf(l.lister).length ? [{ t: 'badges', items: checksOf(l.lister).map((x) => ({ text: x, tone: 'ok' as const })) } as Block] : []), ...(answerWords(l.lister).length ? [{ t: 'badges', items: answerWords(l.lister).map((x) => ({ text: x })) } as Block] : []), ...(l.lister.bio ? [{ t: 'p', text: l.lister.bio } as Block] : []), ...(l.shop ? [{ t: 'button', label: `See every item from ${l.lister.business ?? l.lister.first}`, kind: 'quiet', to: `/shop/${l.shop}` } as Block] : []), { t: 'quiet', text: 'Phone numbers and emails stay private. Messages go through Ajar.' }] },
      { t: 'h2', text: `Questions to ${name}`, id: 'questions' },
      ...(l.questions.length ? l.questions.map((q): Block => ({ t: 'card', blocks: [{ t: 'h3', text: q.body }, q.answer ? { t: 'p', text: q.answer } : { t: 'quiet', text: 'You asked this. We email you the answer.' }] })) : [{ t: 'quiet', text: l.mine ? 'No questions yet.' : `No questions yet. ${name} answers here, for everyone to read.` } as Block]),
      ...(live && !l.mine ? [c.member ? { t: 'form', id: 'question', submit: { act: 'question', label: 'Ask' }, fields: [{ id: 'body', kind: 'long', label: 'Your question', required: true, hint: 'Everyone can read it, without your name.' }] } as Block : { t: 'button', label: 'Sign in to ask a question', kind: 'quiet', to: `/sign-in?next=${encodeURIComponent(`/listing/${l.slug}`)}` } as Block] : []),
      ...(live && !sellOnly ? [{ t: 'h2', text: 'Good to know' } as Block, { t: 'faq', items: itemFaq({ title: l.title, place: l.place, nights: l.category_id === 'stays', minDays: l.min_days, deposit: l.deposit_cents ? money(l.deposit_cents, cur) : null, instant: l.instant_book, delivers: Boolean(l.handoff?.delivery), ships: Boolean(l.handoff?.shipping), hourly: l.rent_mode === 'hourly', feePercent: setting<number | undefined>(b, 'renter_fee_percent', undefined) }) } as Block] : []),
      ...(live && !l.mine ? [{ t: 'button', label: 'Report this listing', kind: 'quiet', to: `/report?about=${encodeURIComponent(`/listing/${l.slug}`)}` } as Block, ...(c.member ? [blk ? { t: 'button', label: 'Unblock this lister', kind: 'quiet', act: { act: 'block', label: 'Unblock this lister', params: { undo: blk.id } } } as Block : { t: 'button', label: 'Block this lister', kind: 'quiet', act: { act: 'block', label: 'Block this lister', confirm: 'You stop getting requests and messages from each other. They are not told. Undo it any time under My privacy.' } } as Block] : [])] : []),
      ...near(`More from ${name}`, l.lister_items), ...near('Similar items', l.related.filter((r) => !l.lister_items.some((x) => x.slug === r.slug)))
    ];
    return { title: l.title, path: `/listing/${l.slug}`, blocks };
  },
  acts: {
    price: async (c) => ({ to: `/listing/${c.params.slug}?${new URLSearchParams([...WHEN, 'by'].flatMap((k): [string, string][] => (c.body[k] ? [[k, String(c.body[k]).slice(0, 40)]] : [])))}` }),
    send: async (c) => done(await sendRequest(formData({ ...c.body, slug: c.params.slug }))),
    block: async (c) => done(await memberBlock(formData({ listing: c.params.slug, undo: String(c.body.undo ?? '') }))),
    question: async (c) => done(await askListing(formData({ slug: c.params.slug, body: String(c.body.body ?? '') }))),
    save: async (c) => done(await toggleSaved(formData({ slug: c.params.slug })))
  }
});
