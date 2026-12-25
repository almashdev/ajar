import type { Block, Item, ViewDoc } from '@almash/kit/native-app/view';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { STATUS_WORDS, dayRange, dayWord, money } from '@/lib/format';
import { homeForYou } from '@/server/actions/home';
import { boot, collections, featuredHome, search, type Card } from '@/server/site';
import { carsFor } from '@/features/cars/CarCards';
import { carFacts, CARS_PATH } from '@/features/cars/pick';
import { view } from '../registry';

// The app's home screen (REQ-094). Not the website's home page: a phone opens on what the person does next. What waits
// for them first (a lister's requests, a renter's offers and pickups), then search, the categories, and items near them.
// The parts are the app's own (apps/ajar-native/src/blocks): search, tiles, cards, rows.
interface Req { id: string; number: string; status: string; start_date: string; end_date: string; title: string; other_first: string }
const own = (key: string, props: Record<string, unknown>): Block => ({ t: 'custom', key, props });
/** What each state asks of the person looking at it; a state that asks nothing is not listed. */
const LISTER: Record<string, string> = { new: 'wants to rent it. Answer the request', confirmed: 'picks it up', active: 'has it', returned: 'returned it. Check it' };
const RENTER: Record<string, string> = { needs_info: 'asked you a question', offered: 'made you an offer', accepted: 'said yes. Sign and pay to book it', confirmed: 'is ready for your pickup', active: 'expects it back' };
const FIRST = ['new', 'offered', 'accepted', 'needs_info', 'returned', 'active', 'confirmed'];
function waiting(rows: Req[], words: Record<string, string>): Array<Item & { order: number }> {
  return rows.filter((r) => words[r.status]).map((r) => ({ id: r.id, title: r.title, detail: `${r.other_first} ${words[r.status]}. ${dayRange(r.start_date, r.end_date)}`, to: `/account/requests/${r.id}`,
    badge: ['new', 'offered', 'accepted', 'needs_info'].includes(r.status) ? { text: 'Your turn', tone: 'warn' as const } : { text: STATUS_WORDS[r.status] ?? r.status, tone: 'ok' as const }, order: FIRST.indexOf(r.status) }));
}
const cards = (rows: Card[]) => rows.map((c) => ({ to: c.promoted ? `/sp/${c.promoted}` : `/listing/${c.slug}`, title: c.title, ...(c.photo ? { image: `${appUrl()}/media/${c.photo.key}`, alt: c.photo.alt || c.title } : {}),
  lines: [c.sale_mode === 'sell' && c.sale_price_cents ? `${money(c.sale_price_cents, c.currency ?? 'CAD')} to buy` : `${money(c.price_day_cents, c.currency ?? 'CAD')} a ${dayWord(c.category_id)}`, c.place, ...(c.promoted || c.featured ? ['Sponsored'] : [])] }));

view({
  route: '/', auth: 'public',
  get: async (c): Promise<ViewDoc> => {
    const a = c.member, b = await boot();
    const place = b.places.find((p) => p.id === a?.place_id);
    const [near, fresh, feat, cols, rails, mine] = await Promise.all([place ? search({ place: place.id, per: 10 }) : null, search({ per: 10 }), featuredHome(), collections(), a ? homeForYou([], place?.id ?? '') : [],
      a ? api<{ listings: Array<{ status: string }>; received: Req[]; sent: Req[] }>('account_home', { account_id: a.id }) : null]);
    const todo = mine ? [...waiting(mine.received, LISTER), ...waiting(mine.sent, RENTER)].sort((x, y) => x.order - y.order) : [];
    const lister = !!mine && (mine.listings.length > 0 || a!.lister_status !== 'none');
    const blocks: Block[] = [own('search', { ...(place ? { place: { id: place.id, name: place.name } } : {}) })];
    if (todo.length) blocks.push({ t: 'list', title: 'Waiting for you', items: todo.slice(0, 4).map(({ order: _, ...x }) => x) });
    if (todo.length > 4) blocks.push({ t: 'button', label: `See all ${todo.length}`, kind: 'quiet', to: '/account' });
    if (lister && !todo.length) blocks.push({ t: 'quiet', text: 'Nothing waits for you. New requests show here first.' });
    if (lister) blocks.push({ t: 'button', label: 'List another item', kind: 'quiet', to: '/account/listings/new' });
    blocks.push(own('tiles', { title: 'Browse by category', items: b.categories.map((x) => ({ id: x.id, label: x.name, to: `/rent/${x.id}` })) }));
    const rail = (title: string, rows: Card[], to: string) => { if (rows.length) blocks.push(own('cards', { title, rail: true, more: { label: 'See all', to }, cards: cards(rows) })); };
    if (place && near) rail(`Near you in ${place.name}`, near.rows, `/in/${place.id}`);
    const seen = new Set(near?.rows.map((x) => x.id));
    for (const r of rails.slice(0, 3)) rail(r.title, r.rows.filter((x) => !seen.has(x.id)), r.more ?? '/rent');
    rail('Featured', feat.slice(0, 8), '/rent');
    const cars = await carsFor({});
    if (cars.length) blocks.push(own('cards', { title: 'Cars for rent', rail: true, more: { label: `See all ${cars.length}`, to: CARS_PATH }, cards: cars.slice(0, 10).map((x) => ({ to: x.book_url, title: x.name, ...(x.photo ? { image: x.photo, alt: x.photo_alt ?? x.name } : {}), lines: [`$${x.daily_cad.toLocaleString('en-CA')} a day`, carFacts(x), 'Booked through CarmaCars.ca'] })) }));
    rail('New on Ajar', fresh.rows.filter((x) => !seen.has(x.id)), '/rent');
    if (cols.length) blocks.push({ t: 'list', title: 'Collections', items: cols.slice(0, 5).map((x) => ({ id: x.slug, title: x.title, to: `/collections/${x.slug}` })) });
    if (!lister) blocks.push({ t: 'panel', title: 'Earn from what you own', blocks: [{ t: 'p', text: 'You choose the price and say yes or no to every request.' }, { t: 'button', label: 'List an item', kind: 'primary', to: a ? '/account/listings/new' : '/list-your-items' }] });
    if (!a) blocks.push({ t: 'button', label: 'How renting works', kind: 'quiet', to: '/how-it-works' });
    return { title: a ? `Hi ${a.first}` : 'Rent it nearby', path: '/', blocks };
  }
});
