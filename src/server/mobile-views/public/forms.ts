import type { Block, Field, Item } from '@almash/kit/native-app/view';
import { carsFor } from '@/features/cars/CarCards';
import { carFacts, CARS_PATH } from '@/features/cars/pick';
import { linkTokenHash, isLinkToken } from '@almash/kit/src/payments/paylink.ts';
import { api, said } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { CONDITIONS, dayRange, money, perDay, plural, dayWord } from '@/lib/format';
import { boot, setting } from '@/server/site';
import { validUnsub } from '@/server/unsub';
import { withinLimit } from '@/server/account';
import { sendLead } from '@/server/actions/lead';
import { mapSearch } from '@/server/actions/search';
import { pickShops, pointOf } from '@/features/shops/match';
import { itemsPage, readShops, readStock } from '@/server/shops';
import { sendWanted, SHOPS_CREDIT, shopCards, STOCK_HEAD, stockCards, townOptions, wantedBlocks } from './shops';
import { done, formData, gone, refuse, view, type Ctx } from '../registry';

const media = (key: string) => `${appUrl()}/media/${key}`;

export const leadForm = (cta: string, ask: string): Block => ({
  t: 'form', id: 'lead', submit: { act: 'send', label: cta },
  fields: [
    { id: 'name', kind: 'text', label: 'Your name', required: true },
    { id: 'email', kind: 'email', label: 'Email' },
    { id: 'phone', kind: 'text', label: 'Mobile number', hint: 'Leave an email or a number, whichever you prefer.' },
    { id: 'message', kind: 'long', label: ask }
  ]
});
/** The website's lead action. The app has no robot check, so it has its own limits: per address and over all apps. */
export const sendAppLead = (form: string, path: string) => async (c: Ctx) => {
  if (!(await withinLimit('app-lead', 5, '1 hour')) || !(await withinLimit('app-lead-all', 100, '1 hour', 'all'))) return refuse('rate', 'Too many messages just now. Wait a while and try again.', 429);
  return done(await sendLead(formData({ name: c.body.name, email: c.body.email, phone: c.body.phone, message: c.body.message, form, path })));
};

view({
  route: '/contact', auth: 'public',
  get: async () => {
    const line = setting(await boot(), 'shared_line_e164', '');
    return { title: 'Contact the team', path: '/contact', blocks: [
      { t: 'quiet', text: 'A person on our team reads every message.' },
      ...(line ? [{ t: 'button', label: 'Call us', to: `tel:${line}` } as Block, { t: 'button', label: 'Text us', to: `sms:${line}`, kind: 'quiet' } as Block] : []),
      leadForm('Send message', 'How can we help?'),
      { t: 'rich', quiet: true, parts: [{ text: 'We use this to reply and to send Ajar news now and then. Unsubscribe with one click. See the ' }, { text: 'privacy policy', to: '/privacy' }, { text: '.' }] },
      { t: 'quiet', text: 'About a live rental, a pickup or a return? Say so in your message and it goes to our Trust and Safety team first.' }
    ] };
  },
  acts: { send: sendAppLead('contact', '/contact') }
});

// Report a listing, a person or a message (both stores ask for it in an app where people write to each other). It reaches the
// team the way the contact form does, with the page it is about, so nothing new has to be watched.
const ABOUT = /^\/(listing\/[a-z0-9-]{1,120}|account\/requests\/[0-9a-f-]{36})$/;
const REASONS = ['It looks like a scam', 'It is not allowed or not safe', 'Rude or unwanted messages', 'It is not theirs to rent', 'Something else'];
view({
  route: '/report', auth: 'public',
  get: async (c) => {
    const about = c.query.get('about') ?? '';
    if (!ABOUT.test(about)) return gone();
    return { title: 'Report a problem', path: '/report', blocks: [
      { t: 'quiet', text: 'Our team reads every report and can hide a listing or suspend an account. The other person is not told who reported it.' },
      { t: 'form', id: 'report', submit: { act: 'send', label: 'Send the report', params: { about } }, fields: [
        { id: 'reason', kind: 'select', label: 'What is wrong?', required: true, options: REASONS.map((x) => ({ value: x, label: x })) }, { id: 'message', kind: 'long', label: 'What happened? (optional)' },
        ...(c.member ? [] : [{ id: 'name', kind: 'text', label: 'Your name', required: true } as Field, { id: 'email', kind: 'email', label: 'Email', required: true } as Field])] },
      { t: 'quiet', text: 'In danger, or something was stolen? Call the police first, then tell us.' }
    ] };
  },
  acts: {
    send: async (c) => {
      const about = String(c.body.about ?? ''), reason = String(c.body.reason ?? '');
      if (!ABOUT.test(about) || !REASONS.includes(reason)) return refuse('bad_request', 'Choose what is wrong first.');
      const m = c.member, message = `Report about ${appUrl()}${about}: ${reason}. ${String(c.body.message ?? '').slice(0, 1500)}`.trim();
      const r = await sendAppLead('contact', about)({ ...c, body: { name: m?.name ?? c.body.name, email: m?.email ?? c.body.email, phone: '', message } });
      return 'message' in r ? { ...r, message: 'Thank you. Our team looks at it and writes to you if we need more.' } : r;
    }
  }
});

// Search: the same query as the website's map search. Its pins stay on the website: a map in the app needs a Google Maps key.
view({
  route: '/search', auth: 'public',
  get: async (c) => {
    const b = await boot();
    const q = { q: c.query.get('q') ?? '', category: c.query.get('category') ?? '', near: c.query.get('near') ?? '' };
    const r = await mapSearch({ ...q, sort: q.near ? 'distance' : 'newest' });
    if ('error' in r) return refuse('rate', r.error, 429);
    const select = (id: string, label: string, value: string, all: string, options: Array<{ id: string; name: string }>): Field => ({ id, kind: 'select', label, value, options: [{ value: '', label: all }, ...options.map((o) => ({ value: o.id, label: o.name }))] });
    const sr = await readShops(), near = pointOf(sr, q.near || undefined);
    const shops = pickShops(sr, { q: q.q || undefined, category: q.category || undefined, near }).filter((x) => !near || (x.km !== null && x.km <= 40));
    const cars = await carsFor({ q: q.q, category: q.category, gta: !q.near || !!b.places.find((p) => p.id === q.near)?.gta });
    const ip = itemsPage(c.query.get('items') ?? ''), stock = await readStock({ near, category: q.category || undefined, q: q.q || undefined, page: ip, per: 12 });
    const more = `/search?${new URLSearchParams([...Object.entries(q).filter(([, v]) => v), ['items', String(ip + 1)]])}`;
    return { title: 'Search rentals', path: '/search', blocks: [
      { t: 'form', id: 'search', submit: { act: 'find', label: 'Show' }, fields: [{ id: 'q', kind: 'text', label: 'Search', value: q.q }, select('category', 'Category', q.category, 'All categories', b.categories), { id: 'near', kind: 'select', label: 'Near', value: q.near, options: [{ value: '', label: 'Anywhere' }, ...townOptions(sr, b.places)] }] },
      ...r.rows.map((x): Block => ({ t: 'card', to: `/listing/${x.slug}`, blocks: [...(x.photo ? [{ t: 'image', src: media(x.photo.key), alt: x.photo.alt || x.title, ratio: 1.33 } as Block] : []), { t: 'h3', text: x.title }, { t: 'p', text: perDay(x.price_day_cents, x.category_id) }, { t: 'quiet', text: x.km === null ? x.place : `${x.place}, ${x.km} km` }] })),
      ...(cars.length ? [{ t: 'h2', text: `Cars for rent (${cars.length})` } as Block, ...cars.slice(0, 6).map((x): Block => ({ t: 'card', to: x.book_url, blocks: [...(x.photo ? [{ t: 'image', src: x.photo, alt: x.photo_alt ?? x.name, ratio: 1.33 } as Block] : []), { t: 'h3', text: x.name }, { t: 'p', text: `$${x.daily_cad.toLocaleString('en-CA')} a day` }, { t: 'quiet', text: `${carFacts(x)}. Booked through CarmaCars.ca` }] })), ...(cars.length > 6 ? [{ t: 'button', label: `See all ${cars.length} cars`, kind: 'quiet', to: `${CARS_PATH}${q.q ? `?q=${encodeURIComponent(q.q)}` : ''}` } as Block] : [])] : []),
      ...(r.rows.length || cars.length ? [] : [{ t: 'quiet', text: stock.rows.length ? 'No member has listed this yet. Rental shops have it.' : shops.length ? 'No member has listed this yet. These rental shops may have it.' : 'Nothing here yet. Try fewer words, or tell us what you need.' } as Block]),
      ...(stock.rows.length ? [...STOCK_HEAD, ...stockCards(stock), ...(stock.total > ip * 12 ? [{ t: 'button', label: 'More items', kind: 'quiet', to: more } as Block] : [])] : []),
      ...(shops.length ? [{ t: 'h2', text: `Rental shops (${shops.length})` } as Block, ...shopCards(sr, shops.slice(0, 12)), ...(shops.length > 12 ? [{ t: 'button', label: 'See all rental shops', kind: 'quiet', to: '/shops' } as Block] : []), SHOPS_CREDIT] : []),
      ...(r.rows.length ? [] : await wantedBlocks({ title: q.q, category: q.category, place: q.near }, !!c.member))
    ] };
  },
  acts: { wanted: sendWanted, find: async (c) => ({ to: `/search?${new URLSearchParams(Object.entries(c.body).flatMap(([k, v]): [string, string][] => (['q', 'category', 'near'].includes(k) && v ? [[k, String(v).slice(0, 80)]] : [])))}` }) }
});

interface Compared { slug: string; category_id: string | null; title: string; price_day_cents: number; price_week_cents: number | null; price_hour_cents: number | null; deposit_cents: number; min_days: number; condition: string; place: string; instant_book: boolean; rating: { count: number; average: number | null }; attributes: Record<string, string> }
// Compare up to four listings. The app keeps the chosen list (apps/ajar-native/src/screens/Compare.tsx) and asks ?ids=.
view({
  route: '/compare', auth: 'public',
  get: async (c) => {
    const ids = (c.query.get('ids') ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 4);
    let rows: Compared[] = [], err = '';
    if (ids.length) { try { rows = await api<Compared[]>('compare', { slugs: ids }); } catch (e) { err = said(e); } }
    if (!rows.length) return { title: 'Compare rentals', path: '/compare', blocks: [...(err ? [{ t: 'note', tone: 'bad', text: err } as Block] : []), { t: 'p', text: 'Press Compare on up to four listings, then open this screen to see them side by side.' }, { t: 'button', label: 'Browse rentals', to: '/rent' }] };
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r.attributes)))];
    const stays = rows.every((r) => r.category_id === 'stays');
    const yes = (v: string | undefined) => (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v ?? '');
    const line = (label: string, f: (r: Compared) => string) => [label, ...rows.map(f)];
    const items: Item[] = rows.map((r) => ({ id: r.slug, title: r.title, to: `/listing/${r.slug}` }));
    return { title: 'Compare rentals', path: '/compare', blocks: [
      { t: 'table', head: ['', ...rows.map((r) => r.title)], rows: [
        line(stays ? 'Per night' : 'Per day', (r) => (r.category_id === 'stays' && !stays ? perDay(r.price_day_cents, r.category_id) : money(r.price_day_cents))), line('Per week', (r) => (r.price_week_cents ? money(r.price_week_cents) : '')), line('Per hour', (r) => (r.price_hour_cents ? money(r.price_hour_cents) : '')),
        line('Deposit hold', (r) => (r.deposit_cents ? money(r.deposit_cents) : 'None')), line('Shortest rental', (r) => plural(r.min_days, dayWord(r.category_id))), line('Condition', (r) => CONDITIONS[r.condition] ?? ''),
        line('Pickup area', (r) => r.place), line('Instant book', (r) => (r.instant_book ? 'Yes' : 'No')), line('Reviews', (r) => (r.rating.count ? `${Number(r.rating.average).toFixed(1)} of 5 (${r.rating.count})` : 'None yet')),
        ...keys.map((k) => line(k, (r) => yes(r.attributes[k])))] },
      { t: 'list', title: 'Open a listing', items },
      { t: 'chips', items: rows.map((r) => ({ label: `Remove ${r.title}`, to: `/compare?remove=${r.slug}` })) }
    ] };
  }
});

// Money stays out of the app: the payment link's facts can be read, never signed or paid here. The emailed /pay links
// open in the phone's browser (they are left out of the app's links).
view({
  route: '/pay/:token', auth: 'public',
  get: async (c) => {
    const token = c.params.token ?? '';
    if (!isLinkToken(token)) return gone();
    const v = await api<{ number: string; title: string; slug: string; start_date: string; end_date: string; total_cents: number; currency: string } | null>('pay_view', { token_sha256: await linkTokenHash(token) });
    return { title: 'Pay for your rental', blocks: [
      ...(v ? [{ t: 'kv', rows: [['Item', v.title], ['Days', dayRange(v.start_date, v.end_date)], ['Total', money(v.total_cents, v.currency)], ['Request', v.number]] } as Block, { t: 'button', label: 'See the listing', kind: 'quiet', to: `/listing/${v.slug}` } as Block] : []),
      { t: 'note', tone: 'accent', text: 'The app does not take payments. To sign the terms and pay, open the payment link from your email in your phone’s browser.' }
    ] };
  }
});

view({
  route: '/unsubscribe', auth: 'public',
  get: async (c) => {
    const e = c.query.get('e'), ok = validUnsub(e, c.query.get('t'));
    if (ok) await api('unsubscribe', { email: e });
    return { title: ok ? 'You are unsubscribed' : 'This link is not valid', blocks: [
      ok ? { t: 'note', tone: 'ok', text: `We will not send Ajar news or offers to ${e}. Emails about your account or a rental still arrive.` } : { t: 'note', tone: 'bad', text: 'Open the unsubscribe link from the email again, or change this in your account.' },
      { t: 'button', label: 'Back to Ajar', kind: 'quiet', to: '/' }
    ] };
  }
});
