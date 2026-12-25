import type { Block, ViewDoc } from '@almash/kit/native-app/view';
import { appUrl, env } from '@/lib/env';
import { money, rentalsOf } from '@/lib/format';
import { earnItems } from '@/server/earn';
import { boot, setting } from '@/server/site';
import { MENU } from '@/features/site/menu';
import { earned, paybackMonths, START_DAYS } from '@/features/seo/estimate';
import { FORM_SPOT, pageToDoc } from '@/features/mobile/page-reader';
import { appCall } from '@/server/app-context';
import { endSession } from '@/server/account';
import { staffSignOut } from '../staff-signin';
import { gone, refuse, view, type Ctx } from '../registry';
import { leadForm, sendAppLead } from './forms';
import { noteBlocks, sendShopNote, sendWanted, shopSearchForm, wantedBlocks } from './shops';
import { READER_ROUTES } from './routes';

// The site fetches its own page (no cookie, so it is the signed-out page a visitor sees) and turns it into blocks.
const PRIVATE = /^\/(account|staff|admin|investor|api|internal|sso|st|pay)(\/|$)/;
async function read(c: Ctx, path = c.path, hops = 0): Promise<ViewDoc> {
  const site = appUrl();
  const qs = c.query.toString();
  const forward: Record<string, string> = {};
  for (const k of ['cf-connecting-ip', 'x-forwarded-for']) { const v = c.req.headers.get(k); if (v) forward[k] = v; }
  const inner = env('INTERNAL_ORIGIN') ?? `http://127.0.0.1:${env('PORT') ?? '3000'}`;
  const r = await fetch(`${inner}${path}${qs && hops === 0 ? `?${qs}` : ''}`, {
    headers: { ...forward, accept: 'text/html', 'user-agent': 'AjarApp/1 reader', 'x-forwarded-host': new URL(site).host, 'x-forwarded-proto': new URL(site).protocol.slice(0, -1) },
    redirect: 'manual', signal: AbortSignal.timeout(10_000)
  });
  if (r.status >= 300 && r.status < 400 && hops < 3) {
    const to = new URL(r.headers.get('location') ?? '/', inner);
    if (PRIVATE.test(to.pathname)) return gone();
    return read(c, `${to.pathname}${to.search}`, hops + 1);
  }
  if (r.status === 404 || r.status === 410) return gone();
  if (!r.ok) return refuse('refused', 'That page did not load. Pull down to try again.', 502);
  return pageToDoc(await r.text(), site, path);
}

/** The calculator of List your items: pick a thing, say how many days, and the server does the sum the website does. */
async function earnForm(): Promise<Block[]> {
  const items = await earnItems();
  return items.length ? [{ t: 'form', id: 'earn', fields: [{ id: 'item', kind: 'select', label: 'I have a', value: items[0]!.slug, required: true, options: items.map((x) => ({ value: x.slug, label: x.name })) }, { id: 'days', kind: 'number', label: 'Days rented in a month', value: String(START_DAYS), required: true }], submit: { act: 'earn', label: 'Work it out' } }] : [];
}
const spots = async (list: Block[], member: boolean): Promise<Block[]> => (await Promise.all(list.map(async (x): Promise<Block[]> => (x.t === 'card' ? [{ ...x, blocks: await spots(x.blocks, member) }]
  : x.t !== 'custom' || x.key !== FORM_SPOT ? [x] : x.props?.form === 'earn' ? earnForm() : x.props?.form === 'wanted' ? wantedBlocks(x.props, member) : noteBlocks(x.props ?? {}))))).flat();
/** What a page's forms become: the listing enquiry and the earnings calculator. The marketplace screens are feed.ts. */
async function get(route: string, c: Ctx): Promise<ViewDoc> {
  const d = await read(c);
  // a form of the site is drawn by the app where the page has it
  d.blocks = await spots(d.blocks, !!c.member);
  if (route === '/shops/towns') return { ...d, blocks: [await shopSearchForm(c), ...d.blocks] };
  if (route.startsWith('/list-your-items')) return { ...d, blocks: [...d.blocks, leadForm('Ask about listing', 'What would you like to list?', 'lister')] };
  // the guide is one long page on the website; in the app it is its topics, each its own screen
  if (route === '/guide') { const topics = d.blocks.filter((b) => b.t === 'list' && b.items.some((x) => x.to?.startsWith('/guide/'))); return topics.length ? { ...d, blocks: [{ t: 'quiet', text: 'List an item, rent one and manage your rentals. Open a topic.' }, ...topics] } : d; }
  return d;
}
const acts = {
  send: sendAppLead('lister', '/list-your-items'),
  wanted: sendWanted, note: sendShopNote,
  shops: async (c: Ctx) => ({ to: `/shops/towns?${new URLSearchParams(Object.entries(c.body).flatMap(([k, v]): [string, string][] => (['q', 'province', 'place', 'category'].includes(k) && v ? [[k, String(v).slice(0, 80)]] : [])))}` }),
  earn: async (c: Ctx) => {
    const n = (k: string) => Math.max(0, Number(c.body[k]) || 0);
    const it = c.body.item ? (await earnItems()).find((x) => x.slug === c.body.item) : undefined;
    const e = earned({ daysPerMonth: Math.min(31, n('days')), dayCents: it?.dayCents ?? Math.min(100_000, n('price')) * 100, commissionPercent: it?.commissionPercent ?? Math.min(100, n('commission')) });
    const back = paybackMonths(n('buy') || null, e.netCents);
    return { message: `${it ? `At an estimated ${money(it.dayCents)} a day you` : 'You'} keep ${money(e.netCents)} a month and ${money(e.yearCents)} over a year (income ${money(e.grossCents)}, Ajar commission ${money(e.feeCents)}).${back ? ` About ${back} ${back === 1 ? 'month' : 'months'} to earn back a typical new price.` : ''} An estimate, not a promise.`, reload: false };
  }
};
for (const route of READER_ROUTES) view({ route, auth: 'public', get: (c) => get(route, c), acts });

// The website's header and footer as one screen: the app's "More" tab (not a website page).
view({
  route: '/more', auth: 'public',
  get: async (c) => {
    const b = await boot();
    const line = setting(b, 'shared_line_e164', '');
    const rows = (items: Array<[string, string]>): Block => ({ t: 'list', items: items.map(([title, to]) => ({ id: to, title, to })) });
    const menu = MENU.flatMap((m) => m.children ?? [m]).map((x): [string, string] => [x.label, x.href ?? '/']);
    return {
      title: 'More', path: '/', blocks: [
        c.member || c.staff ? { t: 'button', label: 'Sign out', kind: 'quiet', act: { act: 'out', label: 'Sign out' } } : { t: 'button', label: 'Sign in or create an account', kind: 'primary', to: '/sign-in' },
        { t: 'button', label: 'Chat with us', kind: 'quiet', to: '/chat' },
        { t: 'button', label: 'Settings on this device', kind: 'quiet', to: '/device' },
        ...(menu.length ? [{ t: 'h2', text: 'Browse' } as Block, rows(menu)] : []),
        { t: 'h2', text: 'Rent' }, rows(b.categories.map((x): [string, string] => [rentalsOf(x), `/rent/${x.id}`])),
        { t: 'h2', text: 'Places' }, rows(b.places.filter((p) => p.gta).slice(0, 8).map((p): [string, string] => [`Rentals in ${p.name}`, `/in/${p.id}`])),
        { t: 'h2', text: 'Ajar' }, rows([['About Ajar', '/about'], ['How Ajar works', '/how-it-works'], ['Cancellations', '/cancellation-policy'], ['Earn by listing your items', '/list-your-items'], ['Trust and safety', '/trust-and-safety'], ['Questions and answers', '/faq'], ['Member guide', '/guide'], ['The Ajar blog', '/blog'], ['Notes on how Ajar works', '/notes'], ['Catalogue', '/catalogue'], ['Rental shops', '/shops'], ['Rental shops by town', '/shops/towns'], ['Where Ajar is open', '/where'], ['Search rentals', '/search'], ['Compare rentals', '/compare'], ['Buy from listers', '/buy'], ['Careers at Ajar', '/careers'], ['Contact the team', '/contact']]),
        { t: 'h2', text: 'Legal' }, rows([['Terms of use', '/terms'], ['Privacy policy', '/privacy'], ...(b.nav ?? []).filter((n) => n.area === 'footer').map((n): [string, string] => [n.label, n.href])]),
        ...(line ? [{ t: 'button', label: 'Call us', kind: 'quiet', to: `tel:${line}` } as Block, { t: 'button', label: 'Text us', kind: 'quiet', to: `sms:${line}` } as Block] : []),
        { t: 'button', label: 'Team sign-in', kind: 'quiet', to: '/staff-sign-in' }
      ]
    };
  },
  acts: {
    out: async () => {
      const app = appCall()!;
      if (app.staff) { await staffSignOut(app.staff); app.ended = true; } else await endSession();
      return { to: '/', message: 'Signed out.' };
    }
  }
});
