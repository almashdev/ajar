import { stop } from '@almash/kit/time';
import 'server-only';
import type { Block, MapDot } from '@almash/kit/native-app/view';
import { SOCIAL_EMPTY, SOCIAL_INTRO, STATE_WORDS, ACTION_WORDS, channelName, dayName, formatName, monthName, planSummary, postActions, type SocialPlan } from '@almash/kit/social';
import { asStaff, requireStaff } from '@/server/staff';
import { lensStaff } from '@/server/lens';
import { liveMap } from '@/server/live-map';
import { CLAIM_WORDS, claimActs, claimLine, type ClaimRow } from '@almash/kit/claim';
import { CANADA, type LiveData } from '@almash/kit/live-map';
import { learn, LEARN } from '@/features/learn/server';
import { learnQuiz, learnSeen } from '@/features/learn/actions';
import { pageToDoc } from '@/features/mobile/page-reader';
import { appUrl } from '@/lib/env';
import { dayRange, money, when } from '@/lib/format';
import { inviteRows, inviteState, whoWord, type Invites, type Passed } from '@/features/leads/staff';
import { aiAvailable } from '@almash/kit/ai';
import { env } from '@/lib/env';
import { draftWithAi } from '@/server/actions/page-refresh';
import { reasonText } from '@/features/seo/refresh';
import { itemPagesQuery, stateLine, PER, REASON, STATES, type ItemPages } from '@/features/seo/item-pages';
import type { Refresh } from '@/app/staff/page-refresh/page';
import { done, formData, gone, type Ctx } from '../registry';
import { call, phoneActs, showLine } from './rentals';
import { button, card, chips, dos, fileUrl, find, form, h2, image, kv, link, list, long, may, note, p, page, q, quiet, req, select, text, to, viaRedirect, yesNo } from './kit';

// ---- Search Console. Connecting goes through Google's own consent screen, on the website.
interface G { status: string; account_email: string | null; last_sync_at: string | null; last_error: string | null; window_start: string | null; window_end: string | null; clicks: number; impressions: number; ctr: number | null; position: number | null; sitemap_at: string | null; pages: Array<{ path: string; clicks: number; impressions: number; ctr: number | null; position: number | null }>; queries: Array<{ query: string; clicks: number; impressions: number }>; coverage: Record<string, number> }
const pct = (n: number | null) => (n === null ? '' : `${(Number(n) * 100).toFixed(1)}%`);
page({
  route: '/staff/search-console', roles: ['admin', 'marketing'],
  get: async (c) => {
    const g = await asStaff<G>('staff_read', 'search_console');
    if (g.status === 'not_connected') return { title: 'Search Console', blocks: [p('Not connected yet. Once connected, the site reads search figures once a day and submits the sitemap by itself.'), note('accent', `An Admin connects it on the website.`)] };
    return { title: 'Search Console', blocks: [quiet(`${g.account_email ? `Connected as ${g.account_email}. ` : ''}${g.last_sync_at ? `Last read ${when(g.last_sync_at)}, for ${g.window_start} to ${g.window_end}.` : 'Waiting for the first sync.'}${g.sitemap_at ? ` Sitemap submitted ${stop(when(g.sitemap_at))}` : ''}`),
      ...(g.last_error ? [note('bad', g.last_error)] : []),
      { t: 'stats', items: [{ label: 'Clicks', value: String(g.clicks) }, { label: 'Times shown', value: String(g.impressions) }, { label: 'Click rate', value: pct(g.ctr) }, { label: 'Average position', value: g.position === null ? '' : Number(g.position).toFixed(1) }] },
      h2('Pages'), { t: 'table', head: ['Page', 'Clicks', 'Shown', 'Rate', 'Position'], right: [1, 2, 3, 4], rows: g.pages.map((x) => [x.path, String(x.clicks), String(x.impressions), pct(x.ctr), x.position === null ? '' : Number(x.position).toFixed(1)]) },
      h2('Searches'), { t: 'table', head: ['Search', 'Clicks', 'Shown'], right: [1, 2], rows: g.queries.map((x) => [x.query, String(x.clicks), String(x.impressions)]) },
      h2('Index coverage'), p(Object.entries(g.coverage).map(([k, n]) => `${k}: ${n}`).join(' · ') || 'No pages inspected yet.'),
      ...(may(c, 'admin') ? [button('Disconnect Search Console', 'gsc_disconnect', {}, { confirm: 'Disconnect Search Console?', danger: true })] : [])] };
  },
  acts: dos('gsc_disconnect')
});

// ---- the item catalogue (0130): search, hide or show, new price, popular order, the category's percent
page({
  route: '/staff/item-pages', roles: ['admin', 'marketing'],
  get: async (c) => {
    const f = itemPagesQuery((k) => q(c, k, 120) || undefined);
    const d = await asStaff<ItemPages>('staff_read', 'item_pages', f);
    const name = (id: string) => d.categories.find((x) => x.id === id)?.name ?? id, o = d.one, here = (x: Record<string, string>) => to('/staff/item-pages', { q: f.q, category: f.category, state: f.state, reason: f.reason, ...x });
    if (o) return { title: o.name, blocks: [quiet(`${stateLine(o)} · ${name(o.category_id)}`),
      p(o.hidden_reason ? 'Visitors do not see it. Its old address sends them to the category.' : 'Visitors can open its page.'),
      ...(o.hidden_reason === 'weapon' ? [note('warn', 'Weapons and ammunition are never shown.')] : [o.hidden_reason ? button('Show it', 'item_page_set', { id: o.slug, do: 'show' }) : button('Hide it', 'item_page_set', { id: o.slug, do: 'hide' }, { quiet: true })]),
      ...(o.staff_choice ? [button('Let the rule decide', 'item_page_set', { id: o.slug, do: 'rule' }, { quiet: true })] : []),
      ...(o.hidden_reason ? [] : [link('Open its page', `/rent-a/${o.slug}`)]),
      h2('Estimated new price'), form('price', 'item_page_set', 'Save the price', [text('price', 'New price in dollars (empty for none)', o.buy_cents ? o.buy_cents / 100 : '')], { id: o.slug, do: 'price' }),
      h2('Popular'), form('popular', 'item_page_set', 'Save', [yesNo('popular', `Popular in ${name(o.category_id)}`, o.popular), text('sort', 'Order (1 comes first)', o.popular_sort ?? '')], { id: o.slug, do: 'popular' })] };
    const cat = d.categories.find((x) => x.id === f.category);
    return { title: 'Item catalogue', blocks: [quiet('The kinds of things people can look up on the site. Nothing is ever deleted.'),
      form('find', 'find', 'Find', [text('q', 'Name', f.q), select('category', 'Category', [['', 'All'], ...d.categories.map((x): [string, string] => [x.id, x.name])], f.category), select('state', 'Show', STATES.map(([k, l]): [string, string] => [k, l]), f.state)]),
      ...(f.state === 'hidden' ? [chips([['Every reason', here({ reason: '' }), !f.reason], ...Object.entries(d.reasons).map(([k, n]): [string, string, boolean] => [`${REASON[k] ?? k} (${n})`, here({ reason: k }), f.reason === k])])] : []),
      list(d.rows.map((r) => ({ id: r.slug, title: r.name, detail: `${name(r.category_id)}${r.buy_cents ? ` · ${money(r.buy_cents)} new` : ''} · ${stateLine(r)}`, to: here({ slug: r.slug }) })), 'Nothing matches. Try another word.', `${d.total.toLocaleString('en-CA')} items`),
      ...(d.page * PER < d.total ? [link('Next page', here({ page: String(d.page + 1) }))] : []), ...(d.page > 1 ? [link('Previous page', here({ page: String(d.page - 1) }))] : []),
      h2('What a day costs'), ...(cat && cat.rent_day_pct !== null ? [p(`${cat.name}: ${cat.shown} shown, ${cat.hidden} hidden.`), form('model', 'item_model_set', 'Save', [text('pct', 'Percent of the new price a day', Number(cat.rent_day_pct), req), text('min_day', 'Lowest day price in dollars', (cat.min_day_cents ?? 0) / 100, req)], { id: cat.id })]
        : [list(d.categories.filter((x) => x.rent_day_pct !== null).map((x) => ({ id: x.id, title: x.name, detail: `${x.shown} shown, ${x.hidden} hidden`, trailing: `${Number(x.rent_day_pct)}%`, to: to('/staff/item-pages', { category: x.id }) })))])] };
  },
  acts: { ...dos('item_page_set', 'item_model_set'), find: find('/staff/item-pages', ['q', 'category', 'state']) }
});

// ---- pages to refresh (platform REQ-110)
page({
  route: '/staff/page-refresh', roles: ['admin', 'marketing'],
  get: async (c) => {
    const d = await asStaff<Refresh>('staff_read', 'page_refresh', { id: q(c, 'id', 40) }), o = d.one;
    if (o) {
      const t = o.draft ?? o.now, fields = [text('title', 'Title', t.title, req), long('body', 'Text', t.body, req), text('meta_title', 'Search title (20 to 60 characters)', t.meta_title, req), long('meta_description', 'Search description (70 to 160 characters)', t.meta_description, req)];
      return { title: o.now.title, blocks: [quiet(`${reasonText(o.reason)} · changed ${when(o.changed_at)}`), link('Open the page', o.path), h2('What is true today'), kv(Object.entries(o.facts)),
        ...(aiAvailable(env) ? [button(o.draft ? 'Write a new draft' : 'Write a draft', 'ai', { id: o.id }, { quiet: true })] : [note('accent', 'No AI writer is set up on this server. Correct the text yourself.')]),
        h2(o.draft ? `Draft by ${o.draft_by === 'ai' ? 'the AI writer, not checked yet' : 'a person'}` : 'The text now'),
        form('text', 'page_refresh_do', 'Continue', [...fields, select('do', 'What to do', [['draft', 'Keep it as a draft'], ['approve', 'Approve and publish it now']], 'draft')], { id: o.id }),
        button('Take it off the list', 'page_refresh_do', { id: o.id, do: 'drop' }, { quiet: true })] };
    }
    return { title: 'Pages to refresh', blocks: [quiet('Posts and pages that slip in Google or have gone stale. Only an approval changes the site.'),
      ...(d.connected ? [] : [note('accent', 'Search Console is not connected, so nothing is added by itself yet.')]),
      list(d.queue.map((x) => ({ id: x.id, title: x.title, detail: `${x.status === 'drafted' ? 'Draft waiting for approval · ' : ''}${reasonText(x.reason)} · ${x.clicks} clicks`, to: to('/staff/page-refresh', { id: x.id }) })), 'Nothing needs a refresh right now.', 'To do'),
      h2('Every written page'), ...d.pages.map((x) => card([p(x.title), quiet(`Changed ${when(x.changed_at)}`), x.open ? quiet('Already on the list.') : button('Add to the list', 'page_refresh_do', { id: x.id, do: 'add' }, { quiet: true })]))] };
  },
  acts: { ...dos('page_refresh_do'), ai: async (c) => done(await draftWithAi(formData({ id: String(c.body.id ?? '') }))) }
});

// ---- social plan
page({
  route: '/staff/social', roles: ['admin', 'marketing'],
  get: async (c) => {
    const month = /^\d{4}-\d{2}-\d{2}$/.test(q(c, 'month')) ? q(c, 'month') : '';
    const v = await asStaff<SocialPlan>('staff_read', 'social', month ? { month } : {});
    const one = v.rows.find((r) => r.id === q(c, 'id', 40));
    if (one) {
      const acts = postActions(one.status);
      return { title: `${dayName(one.day)} at ${one.time}`, blocks: [quiet(`${channelName(one.channel)} · ${formatName(one.format)} · ${one.pillar} · ${STATE_WORDS[one.status] ?? one.status}${one.by ? ` by ${one.by}` : ''}`),
        ...(acts.includes('save') ? [form('save', 'social_decide', ACTION_WORDS.save, [long('caption', 'Caption', one.caption, req)], { id: one.id, do: 'save' })] : [p(one.caption)]),
        { t: 'code', text: one.caption, copy: true }, ...(one.path ? [quiet(`Link in the post: ${one.path.startsWith('https://') ? one.path : `${appUrl()}${one.path}`}`)] : []), ...(one.posted_url ? [link(`See the ${channelName(one.channel)} post`, one.posted_url)] : []),
        ...acts.filter((a) => a === 'approve' || a === 'regenerate' || a === 'reject').map((a) => button(ACTION_WORDS[a], 'social_decide', { id: one.id, do: a }, { quiet: a !== 'approve' })),
        ...(acts.includes('posted') ? [form('posted', 'social_decide', ACTION_WORDS.posted, [text('url', 'Link to the post (optional)')], { id: one.id, do: 'posted' })] : [])] };
    }
    const drafts = v.rows.filter((r) => r.status === 'draft');
    return { title: `Social plan: ${monthName(v.month)}`, blocks: [quiet(SOCIAL_INTRO), quiet(planSummary(v)),
      ...(v.months.length > 1 ? [chips(v.months.map((m) => [monthName(m), `/staff/social?month=${m}`, m === v.month]))] : []),
      ...(drafts.length > 1 ? [button(`Approve all ${drafts.length} drafts`, 'social_decide', { id: drafts[0]!.id, do: 'approve_all' }, { confirm: `Approve all ${drafts.length} drafts as written?` })] : []),
      list(v.rows.map((r) => ({ id: r.id, title: `${dayName(r.day)} ${r.time} · ${channelName(r.channel)}`, detail: r.caption.slice(0, 120), badge: { text: STATE_WORDS[r.status] ?? r.status }, to: to('/staff/social', { month: v.month, id: r.id }) })), SOCIAL_EMPTY)] };
  },
  acts: dos('social_decide')
});

// ---- visitors and Lens
/** Lens through the website's own staff route (Admin and Marketing; the database checks again). Replays, heat maps and
 *  watching a live visitor draw a copy of the web page, so they stay on the website. */
export async function lensBlocks(): Promise<Block[]> {
  const read = async <T,>(what: string) => { const r = await lensStaff.GET(new Request(`${appUrl()}/api/staff/lens?what=${what}&days=7&limit=30`)); return r.ok ? ((await r.json()) as T) : null; };
  const [o, rec] = await Promise.all([
    read<{ sessions: number; totals: { views: number; rage: number; dead: number; avg_depth: number; recorded: number }; pages: Array<{ path: string; device: string; views: number; rage: number; dead: number; avg_depth: number }>; channels: Array<{ channel: string; group: string; sessions: number }> }>('lens_overview'),
    read<{ rows: Array<{ view: number; at: string; path: string; device: string; seconds: number; depth: number; rage: number; dead: number; channel: string }> }>('lens_recordings')]);
  if (!o) return [];
  return [h2('Lens, last 7 days'), kv([['Visits', o.sessions], ['Page views', o.totals.views], ['Rage clicks', o.totals.rage], ['Dead clicks', o.totals.dead], ['Average depth', `${o.totals.avg_depth}%`], ['Recorded', o.totals.recorded]]),
    list(o.pages.map((x) => ({ id: `${x.path}-${x.device}`, title: x.path, detail: `${x.device} · ${x.views} views · ${x.rage} rage, ${x.dead} dead · depth ${x.avg_depth}%` })), 'No trouble spots.', 'Where people get stuck'),
    list(o.channels.map((x) => ({ id: `${x.channel}-${x.group}`, title: x.channel, detail: x.group, trailing: String(x.sessions) })), 'No visits.', 'Where they came from'),
    list((rec?.rows ?? []).map((x) => ({ id: String(x.view), title: x.path, detail: `${when(x.at)} · ${x.device} · ${x.seconds} s · depth ${x.depth}% · ${x.rage} rage, ${x.dead} dead · ${x.channel}` })), 'No recordings.', 'Recent visits'),
    note('accent', 'Replays, heat maps and watching a live visitor are on the website.')];
}
/** What the website calls a pin's two kinds. */
const PIN_WORDS = { lead: 'Lead', order: 'Rental or sale' };
/** The Live map: the street map where the app has it, and one dot a country where it does not. */
function mapBlocks(d: LiveData | null): Block[] {
  if (!d) return [note('warn', 'The map could not be read now. Pull down to try again.')];
  const by = new Map<string, MapDot & { n: number }>();
  for (const x of d.pins) if (x.kind === 'visitor' && x.country && x.lat !== null && x.lng !== null) {
    const o = by.get(x.country) ?? { code: x.country, name: new Intl.DisplayNames(['en'], { type: 'region' }).of(x.country) ?? x.country, x: 0, y: 0, r: 0, live: 0, day: 0, hot: 0, n: 0 };
    o.x += (x.lng + 180) * 2; o.y += (90 - x.lat) * 2; o.n++; o.live += x.live ? 1 : 0; o.day += Date.parse(x.at ?? '') > Date.now() - 86_400_000 ? 1 : 0;
    by.set(x.country, o);
  }
  const dots: MapDot[] = [...by.values()].map(({ n, ...o }) => ({ ...o, x: Math.round(o.x / n), y: Math.round(o.y / n), r: Math.min(20, 5 + Math.round(Math.sqrt(n) * 2)) }));
  return [{ t: 'stats', items: [{ label: 'On the site now', value: String(d.live_now) }, { label: 'Today', value: String(d.today) }, { label: 'Last 7 days', value: String(d.days.reduce((n, x) => n + x.n, 0)) }] },
    { t: 'map', w: 720, h: 360, alt: `${d.live_now} on the site now, ${d.today} today`, dots, live: { site: appUrl(), home: [...CANADA], area: 'Canada', data: d, ask: '/live-map', ...{ words: PIN_WORDS } } }];
}
page({
  route: '/staff/visitors',
  get: async (c) => {
    const [d, rows] = await Promise.all([liveMap.first(), asStaff<Array<{ visitor: string; pages: number; last_at: string; last_path: string; came_from: string | null; kinds: string[]; score: number; level: string }>>('staff_read', 'visitors')]);
    return { title: 'Visitors', live: 30, blocks: [...mapBlocks(d), quiet('A visitor is a code that changes every day, never an address.'),
      list(rows.map((v) => ({ id: v.visitor, title: `${v.visitor} · ${v.last_path}`, detail: `${v.pages} pages · ${when(v.last_at)} · ${v.came_from ? new URL(v.came_from).host : 'Direct'} · ${v.kinds.filter((k) => k !== 'page_view').join(', ') || 'Browsing'}`, badge: { text: `${v.level === 'hot' ? 'Hot' : v.level === 'warm' ? 'Warm' : 'Browsing'} ${v.score}`, tone: v.level === 'hot' ? 'warn' as const : v.level === 'warm' ? 'ok' as const : 'accent' as const } })), 'No visits recorded in the last day.', 'Last 24 hours, by interest'),
      ...(may(c, 'admin', 'marketing') ? await lensBlocks() : [])] };
  }
});

// ---- call helper, rental businesses
page({
  route: '/staff/scripts',
  get: async () => {
    const rows = await asStaff<Array<{ kind: 'situation' | 'faq'; code: string; title: string; body: { steps?: string[]; a?: string } }>>('staff_read', 'scripts');
    return { title: 'Call helper', blocks: [note('accent', 'Answer with your own name only. The line is shared, so wait to hear what the call is about. Trust and Safety takes live rentals; Support takes requests, accounts, listings and payment questions.'),
      h2('Situations'), ...rows.filter((r) => r.kind === 'situation').map((r) => card([{ t: 'h3', text: r.title }, { t: 'bullets', items: r.body.steps ?? [] }])),
      h2('Quick answers'), { t: 'faq', items: rows.filter((r) => r.kind === 'faq').map((r) => ({ q: r.title, a: r.body.a ?? '' })) }] };
  }
});

page({
  route: '/staff/sourcing',
  get: async (c) => {
    const claims = may(c, 'admin', 'support', 'marketing'), d = await asStaff<{ claims: ClaimRow[]; notes: Array<{ id: string; kind: string; name: string; email: string; message: string; status: string; created_at: string; business: string; place: string; phone: string | null; claimed: boolean }>; settings: Record<string, unknown>; totals: { businesses: number; hidden: number; claimed: number; items: number; stock: number; read: number; photo_items: number; photos: number; photo_shops: number; photos_off: number; held: number; queued: number; opted_out: number; chasing: number }; invites: Invites; requests: Passed; regions: Array<{ place: string; last_run_at: string; outcome: string | null; businesses: number }>;
      businesses: Array<{ id: string; name: string; place: string; items: string | null; has_email: boolean; mail: string | null; claimed_at: string | null; opted_out_at: string | null; imported_at: string }>; chase: Array<{ chain_id: string; hop: number; status: string; title: string; created_at: string; due_at: string; request_id: string | null }> }>('staff_read', 'sourcing');
    const t = d.totals, on = (v: unknown) => v === true || v === 'true';
    return { title: 'Rental businesses', blocks: [quiet(`Import from open maps: ${on(d.settings.sourcing_on) ? 'on' : 'off'}. Free account emails: ${on(d.settings.sourced_claim_email_on) ? 'sending' : 'held, nothing is sent'}. An Admin changes both in Settings.`),
      kv([['Businesses', `${t.businesses} (${t.claimed} claimed, ${t.opted_out} removed)`], ['Hidden', t.hidden], ['Kinds of item', t.items], ['Real items from their websites', `${t.stock} (${t.read} shops read)`], ['Photos from their websites', `${t.photos} on ${t.photo_items} items of ${t.photo_shops} shops (${t.photos_off} shops said no)`]]),
      h2('Requests'), kv([['Requests followed', d.requests.asked], ['Passed on', d.requests.passed_on], ['Answered with a yes', d.requests.answered], ['Waiting now', d.requests.waiting]]),
      h2('Shops to phone for a renter'), quiet(d.requests.calls.length ? 'Phone the nearest shop, then press what it said: the renter is told at once.' : 'Nobody to phone.'),
      ...d.requests.finish.map((f) => card([p(`Finish this booking: ${f.title}, ${dayRange(f.start_date, f.end_date)}`), p(`${f.renter} ${f.renter_phone ?? ''} ${f.renter_email}`), p(`${f.business} ${f.business_phone ?? ''}`), quiet(f.needs), ...(f.renter_phone ? [call(c, 'ask', f.chain_id, '', 'Call the renter'), ...showLine(f.renter_phone, 'ask', f.chain_id)] : [])])),
      ...d.requests.calls.map((x) => card([p(`${x.title}, ${dayRange(x.start_date, x.end_date)}`), quiet(`${x.renter} asked ${stop(when(x.created_at))} ${x.needs}`), quiet([x.renter_phone, x.renter_email].filter(Boolean).join(', ')), ...(x.renter_phone ? [call(c, 'ask', x.chain_id, '', 'Call the renter'), ...showLine(x.renter_phone, 'ask', x.chain_id)] : []),
        ...x.shops.flatMap((s) => [p(`${whoWord(s)} ${s.phone ?? ''}`), button('It said yes', 'lead_call', { chain_id: x.chain_id, item_id: s.item_id, answer: 'yes' }, { confirm: `Tell ${x.renter_first} that ${s.name} said yes?` }), button('It said no', 'lead_call', { chain_id: x.chain_id, item_id: s.item_id, answer: 'no' }, { quiet: true })])])),
      h2('Invitations'), quiet(inviteState(d.invites)), kv([['Ready', d.invites.ready], ['Held', d.invites.held], ['No email on record', d.invites.no_email], ...inviteRows(d.invites)]),
      h2('Claims'), quiet(d.claims.length ? 'To check a claim, find the phone number on the website of the shop, call it, and ask. Never use a number the person gives you.' : 'No claim yet. "Claim this business" on a shop page starts one.'),
      ...(await Promise.all(d.claims.map(async (x) => card([p(`${x.business}: ${CLAIM_WORDS[x.status]}`), quiet(`${claimLine(x)}. ${when(x.created_at)}`), ...(x.website ? [link('Its website', x.website)] : []), ...(claims ? await Promise.all(x.docs.map(async (f, i) => link(x.docs.length === 1 ? 'Open the document' : `Open document ${x.docs.length - i}, ${when(f.at)}`, await fileUrl(c, `/staff/file?kind=claim&id=${f.id}`)))) : []),
        ...(claims ? claimActs(x, may(c, 'admin')).map((a) => form(`claim-${a.do}-${x.id}`, 'shop_claim_do', a.label, [text('note', a.note, '', req)], { id: x.id, do: a.do }, a.confirm)) : [])])))),
      h2('Notes about shops'), quiet(d.notes.length ? 'Check who is asking before you act: call the shop on the phone number of its own website. Only the claim link is sent by email, to the address in the note.' : 'No note yet. "Is this your business?" on a shop page sends one here.'),
      ...d.notes.map((n) => card([p(`${n.business}: ${n.kind === 'claim' ? 'says it is their business' : n.kind === 'photos' ? 'asks us to remove the photos' : n.kind === 'remove' ? 'asks us to remove it' : 'says something is wrong'}`), quiet(`${n.name}, ${n.email} · ${n.place}${n.phone ? ` · shop phone ${n.phone}` : ''} · ${when(n.created_at)} · ${n.status}`), n.message ? quiet(n.message) : null,
        ...(n.status === 'open' || (n.status === 'linked' && !n.claimed) ? [n.kind === 'claim' && !n.claimed && claims ? form(`note-link-${n.id}`, 'shop_note_do', n.status === 'linked' ? 'Send a new claim link' : 'Send the claim link', [text('note', 'Who answered, at which number?', '', req)], { id: n.id, do: 'link' }, `Send ${n.email} the link to ${n.business}?`) : null, button('Take the photos off', 'shop_note_do', { id: n.id, do: 'photos' }, { quiet: true, confirm: `Take the photos of ${n.business} off Ajar for good? The shop stays.` }), button('Take the shop off', 'shop_note_do', { id: n.id, do: 'remove' }, { danger: true, confirm: `Take ${n.business} off Ajar? The imports will not bring it back.` }), button('Close the note', 'shop_note_do', { id: n.id, do: 'done' }, { quiet: true })] : [])])),
      list(d.chase.map((x) => ({ id: `${x.chain_id}-${x.hop}`, title: x.title, detail: `Asked ${when(x.created_at)} · step ${x.hop + 1} · ${x.status}${x.status === 'waiting' ? ` · next ${when(x.due_at)}` : ''}`, to: x.request_id ? `/staff/requests/${x.request_id}` : undefined })), 'No request is waiting.', 'Every step'),
      list(d.regions.map((r) => ({ id: r.place, title: r.place, detail: `${when(r.last_run_at)} · ${r.outcome ?? ''}`, trailing: String(r.businesses) })), 'No area imported yet.', 'Imported areas'),
      list(d.businesses.map((b) => ({ id: b.id, title: b.name, detail: `${b.place} · ${b.items ?? ''} · email ${b.has_email ? b.mail ?? 'held' : 'none'} · ${b.opted_out_at ? 'Removed' : b.claimed_at ? 'Claimed' : 'Unclaimed'} · ${when(b.imported_at)}` })), 'No business yet.', 'Businesses')] };
  },
  acts: { ...dos('shop_note_do', 'shop_claim_do', 'lead_call'), ...phoneActs }
});

// ---- guide and academy (kit learn, every staff member for themselves)
page({
  route: '/staff/guide',
  get: async (c) => {
    const guides = await learn.guides(c.staff!.id);
    const g = guides.find((x) => x.portal === q(c, 'portal', 40)) ?? (guides.length === 1 ? guides[0] : undefined);
    if (!g) return { title: 'Guide', blocks: [list(guides.map((x) => ({ id: x.portal, title: x.title, detail: x.blurb, to: `/staff/guide?portal=${x.portal}` })), 'No guide yet.')] };
    const s = g.sections.find((x) => x.slug === q(c, 'section'));
    if (s) return { title: s.title, blocks: pageToDoc(`<main>${s.html}</main>`, appUrl(), c.path).blocks };
    return { title: g.title, blocks: [quiet(g.blurb), list(g.sections.map((x) => ({ id: x.slug, title: x.title, detail: x.blurb, to: to('/staff/guide', { portal: g.portal, section: x.slug }) }))), ...(guides.length > 1 ? [link('All guides', '/staff/guide?portal=none')] : [])] };
  }
});

page({
  route: '/staff/academy',
  get: async (c) => {
    const h = await learn.home(c.staff!.id);
    return { title: 'Academy', blocks: [quiet(`Pass mark ${h.pass_bps / 100}%.${h.gate ? ' The rest of the portal opens when your path is passed.' : ''}`),
      ...h.paths.map((x) => list(x.sections.map((s) => ({ id: `${x.code}-${s.slug}`, title: s.title, detail: `${s.lessons} lessons, ${s.questions} questions · ${s.blurb}`, to: `/staff/academy/${s.slug}`, badge: { text: s.best_bps === null ? s.status.replace(/_/g, ' ') : `${s.status.replace(/_/g, ' ')} ${s.best_bps / 100}%`, tone: s.status === 'passed' ? 'ok' as const : 'accent' as const } })), 'Nothing in this path yet.', `${x.title}${x.mine ? ' (yours)' : ''}`)),
      ...(may(c, 'admin') ? [link('Academy setup', LEARN.setup)] : [])] };
  }
});

const slug = (c: Ctx) => (/^[a-z0-9][a-z0-9-]{1,60}$/.test(c.params.slug ?? '') ? c.params.slug! : gone());
page({
  route: '/staff/academy/:slug',
  get: async (c) => {
    await requireStaff(LEARN.academy);
    const s = await learn.section(c.staff!.id, slug(c));
    const blocks: Block[] = [quiet(s.blurb)];
    for (const l of s.lessons) {
      blocks.push(h2(l.title));
      for (const scene of l.scenes) {
        blocks.push(p(scene.caption));
        if (scene.points?.length) blocks.push({ t: 'bullets', items: scene.points });
        if (scene.image) blocks.push(image(`${appUrl()}${scene.image.src}`, scene.image.alt));
        const v = scene.visual;
        if (v) blocks.push({ t: 'h3', text: v.heading }, v.kind === 'flow' ? { t: 'steps', items: v.steps.map((x) => ({ title: x.label })) } : v.kind === 'dodont' ? { t: 'table', head: ['Do', 'Do not'], rows: v.pairs.map((x) => [x.do, x.dont]) } : v.kind === 'icons' ? { t: 'bullets', items: v.items.map((x) => x.text) } : image(`${appUrl()}${v.src}`, v.alt),
          ...(v.kind === 'pic' && v.pins?.length ? [{ t: 'bullets', items: v.pins.map((x) => `${x.n}. ${x.label}`) } as Block] : []));
      }
      blocks.push(l.seen ? { t: 'badges', items: [{ text: 'Read', tone: 'ok' }] } : button('Mark as read', 'seen', { lesson: l.id }, { quiet: true }));
    }
    if (s.last) blocks.push(note(s.last.passed ? 'ok' : 'warn', `Last try: ${s.last.correct} of ${s.last.total} (${s.last.score_bps / 100}%). ${s.last.passed ? 'Passed.' : `The pass mark is ${s.pass_bps / 100}%.`}`), ...s.last.results.filter((r) => !r.right && r.explain).map((r) => quiet(`${s.questions.find((x) => x.id === r.id)?.prompt ?? ''} ${r.explain}`)));
    if (s.questions.length) blocks.push(h2('Quiz'), form('quiz', 'quiz', 'Send my answers', s.questions.map((x, i) => select(`q${i}`, `${i + 1}. ${x.prompt}`, [['', 'Choose'], ...x.options.map((o, j): [string, string] => [String(j), o])], '', req)), { total: s.questions.length }));
    return { title: s.title, blocks };
  },
  acts: {
    seen: (c) => viaRedirect(() => learnSeen(formData({ slug: slug(c), lesson: c.body.lesson }))),
    quiz: (c) => viaRedirect(() => learnQuiz(formData({ ...c.body, slug: slug(c) })))
  }
});
