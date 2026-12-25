import type { Block } from '@almash/kit/native-app/view';
import { api } from '@/lib/db/repo';
import { boot } from '@/server/site';
import { readShops } from '@/server/shops';
import { withinLimit } from '@/server/account';
import { shopNote, wantedCreate, wantedStop } from '@/server/actions/wanted';
import { allTowns, countIn, provinceOf, provincesOf, townGroups, type ShopsRead } from '@/features/shops/match';
import { caught, done, formData, gone, refuse, run, view, type Ctx } from '../registry';

// Rental shops and wanted requests in the app: the same reads and actions as the website. The app has no robot check, so
// its forms have their own limits, per address and over all apps.
const s = (v: unknown) => (typeof v === 'string' ? v : '');
const limited = async () => { if (!(await withinLimit('app-lead', 5, '1 hour')) || !(await withinLimit('app-lead-all', 100, '1 hour', 'all'))) refuse('rate', 'Too many messages just now. Wait a while and try again.', 429); };

export async function wantedBlocks(start: Record<string, unknown>, member: boolean): Promise<Block[]> {
  if (!member) return [{ t: 'h2', text: 'Tell us what you need' }, { t: 'quiet', text: 'Sign in, and we email you when a match is listed near you.' }, { t: 'button', label: 'Sign in or create an account', kind: 'primary', to: '/sign-in' }];
  const b = await boot();
  return [{ t: 'h2', text: 'Tell us what you need' }, { t: 'quiet', text: 'We email you when a match is listed near you, and show your request to people who may have one. They never see your name or email.' },
    caught({ t: 'form', id: 'wanted', submit: { act: 'wanted', label: 'Tell me when one is listed', params: { ...(s(start.category) ? { category_id: s(start.category) } : {}), ...(s(start.item) ? { item_slug: s(start.item) } : {}) } }, fields: [
      { id: 'title', kind: 'text', label: 'What do you need?', value: s(start.title), required: true },
      { id: 'place_id', kind: 'select', label: 'Where?', value: s(start.place), options: [{ value: '', label: 'Anywhere' }, ...b.places.map((p) => ({ value: p.id, label: p.name }))] },
      { id: 'start', kind: 'date', label: 'First day', required: true }, { id: 'end', kind: 'date', label: 'Last day' },
      { id: 'budget', kind: 'text', label: 'Most you want to pay a day (optional)' } ] }, 'wanted', true)];
}
export const sendWanted = async (c: Ctx) => { await limited(); return { ...done(await wantedCreate(formData(c.body))), reload: false }; };

export const noteBlocks = (start: Record<string, unknown>): Block[] => [{ t: 'h2', text: 'Is this your business?' }, ...(start.joined ? [] : [{ t: 'quiet', text: 'Claiming is free. You then get requests and answer them on Ajar.' }, { t: 'button', label: 'Claim this business', to: `/claim?shop=${s(start.slug)}` }] as Block[]), { t: 'quiet', text: 'If you do not want your photos or your shop here, or something is wrong, tell us.' },
  caught({ t: 'form', id: 'shop-note', submit: { act: 'note', label: 'Send to our team', params: { slug: s(start.slug) } }, fields: [
    { id: 'kind', kind: 'select', label: 'What can we do?', required: true, options: [{ value: 'photos', label: 'Remove my photos, keep the shop' }, { value: 'remove', label: 'Remove this shop from Ajar' }, { value: 'fix', label: 'Something here is wrong' }] },
    { id: 'name', kind: 'text', label: 'Your name', required: true }, { id: 'email', kind: 'email', label: 'Your email', required: true, hint: 'We answer you here and use it for nothing else.' }, { id: 'message', kind: 'long', label: 'Anything we should know (optional)' }] }, 'shop_claim')];
export const sendShopNote = async (c: Ctx) => { await limited(); return { ...done(await shopNote(formData(c.body))), reload: false }; };

/** The towns for a select: Ontario first, then each province by name. */
export const townOptions = (r: ShopsRead, places: Array<{ id: string; name: string; gta: boolean }>) => townGroups(allTowns(r, places)).flatMap((g) => g.towns.map((p) => ({ value: p.id, label: p.shopsOnly ? `${p.name}, ${p.region}` : p.name })));
export async function shopSearchForm(c: Ctx): Promise<Block> {
  const [b, r] = await Promise.all([boot(), readShops()]);
  const cats = new Set(r.shops.flatMap((x) => x.items.map((i) => i.category_id)));
  // as on the website: the province first, then a town of it
  const towns = allTowns(r, b.places).filter((t) => countIn(r, t.id)), provinces = provincesOf(r, towns), place = towns.find((t) => t.id === c.query.get('place'))?.id;
  const province = provinces.find((p) => p.code === (c.query.get('province') || (place && provinceOf(r, place))));
  return { t: 'form', id: 'shops', submit: { act: 'shops', label: 'Show' }, fields: [{ id: 'q', kind: 'text', label: 'Item or shop name', value: c.query.get('q') ?? '' },
    { id: 'province', kind: 'select', label: 'Province', value: province?.code ?? '', options: [{ value: '', label: 'All of Canada' }, ...provinces.map((p) => ({ value: p.code, label: `${p.name} (${p.shops})` }))] },
    ...(province ? [{ id: 'place', kind: 'select' as const, label: 'Town', value: place ?? '', options: [{ value: '', label: `All of ${province.name}` }, ...towns.filter((t) => provinceOf(r, t.id) === province.code).sort((a, z) => a.name.localeCompare(z.name)).map((t) => ({ value: t.id, label: `${t.name} (${countIn(r, t.id)})` }))] }] : []),
    { id: 'category', kind: 'select', label: 'What it rents', value: c.query.get('category') ?? '', options: [{ value: '', label: 'Everything' }, ...b.categories.filter((x) => cats.has(x.id)).map((x) => ({ value: x.id, label: x.name }))] }] };
}
export const SHOPS_CREDIT: Block = { t: 'quiet', text: 'Real shops, from open data (OpenStreetMap contributors; Overture Maps Foundation; Foursquare Labs, Inc.). Most have not joined Ajar yet, so an answer is not certain.' };

view({
  route: '/wanted/stop/:key', auth: 'public',
  get: async (c) => {
    const key = c.params.key ?? '';
    const q = /^[0-9a-f-]{36}$/.test(key) ? await api<{ title: string; number: string; status: string; can_start: boolean } | null>('wanted_stop', { key }) : null;
    if (!q) return gone();
    const open = q.status === 'open';
    return { title: open ? 'Stop this request?' : 'This request is closed', blocks: [{ t: 'p', text: `${q.number}: ${q.title}` },
      ...(open || q.can_start ? [{ t: 'button', label: open ? 'Stop the emails' : 'Start again', kind: open ? 'primary' : 'quiet', act: { act: 'stop', label: open ? 'Stop the emails' : 'Start again', params: { key, do: open ? 'stop' : 'start' } } } as Block] : []),
      { t: 'button', label: 'Rental shops you can ask', kind: 'quiet', to: '/shops' }] };
  },
  acts: { stop: run(wantedStop) }
});
