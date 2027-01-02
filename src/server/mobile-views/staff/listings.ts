import { holidaysAhead } from '@/lib/holidays-ahead';
import 'server-only';
import { LISTER_STATE, sayState } from '@/features/staff/words';
import { amount, only, photo, upload } from '../account/common';
import { approveAsk, mailState, whoGets, type PromoMail, type PromoMails } from '@/features/staff/PromoMails';
import type { GreetingList } from '@almash/kit/greetings/model';
import type { Block, Field } from '@almash/kit/native-app/view';
import { asStaff } from '@/server/staff';
import { boot } from '@/server/site';
import { appUrl } from '@/lib/env';
import { photoRenderSet, renderReport } from '@/server/actions/renders';
import { POST as addPhoto } from '@/app/staff/catalog/photo/route';
import { KIND_WORDS, ruleSays, type Rule } from '@/features/market/RuleFields';
import { CONDITIONS, day, money, plural, when, perDay } from '@/lib/format';
import { formData, refuse, type Ctx } from '../registry';
import { button, card, chips, date, dos, email, form, h2, image, kv, link, list, long, may, mediaUrl, note, p, page, q, quiet, req, select, staffDoIn, text, toggle, yesNo } from './kit';

export const media = (key: string) => `${appUrl()}/media/${key}`;

// ---- listings to review
interface Row { id: string; title: string; slug: string | null; status: string; review_reason: string | null; description: string; rules: string; price_day_cents: number; category: string; category_id: string | null; place: string; condition: string; updated_at: string; lister: string; lister_id: string; lister_status: string; seo_title: string | null; seo_description: string | null; seo_manual: boolean; photos: Array<{ key: string; alt: string }> }
const WHY: Record<string, string> = { lister_approval: 'New lister: approve the profile first', listing_approval: 'Category or setting asks for a review', contact_details: 'Contact details in the text', forbidden_check: 'A word of a forbidden thing in the description (weapon, drug): read it', price_check: 'Price above the usual cap' };
page({
  route: '/staff/listings',
  get: async (c) => {
    const status = q(c, 'status', 20) || 'review';
    const rows = await asStaff<Row[]>('staff_read', 'listings', { status });
    const one = rows.find((r) => r.id === q(c, 'id', 40));
    const line = (l: Row) => `${l.category} · ${l.place} · ${CONDITIONS[l.condition] ?? ''} · ${perDay(l.price_day_cents, l.category_id)} · by ${l.lister} (${sayState(LISTER_STATE, l.lister_status).toLowerCase()}) · ${when(l.updated_at)}`;
    if (one) return { title: one.title, blocks: [quiet(line(one)), ...(one.review_reason ? [note('warn', WHY[one.review_reason] ?? one.review_reason)] : []),
      ...(await Promise.all(one.photos.map(async (ph) => image(one.status === 'published' ? media(ph.key) : await mediaUrl(c, ph.key), ph.alt || one.title)))),
      p(one.description), ...(one.rules ? [quiet(`Rules: ${one.rules}`)] : []), link('Lister account', `/staff/accounts/${one.lister_id}`), ...(one.slug && one.status === 'published' ? [link('See the listing', `/listing/${one.slug}`)] : []),
      ...(may(c, 'admin', 'support', 'trust_safety') && one.status === 'review' ? [button('Approve and publish', 'listing_decide', { id: one.id, approve: 'true' }), form('decline', 'listing_decide', 'Do not approve', [long('note', 'Why (the lister reads this)', '', req)], { id: one.id, approve: 'false' })] : []),
      h2(`Search copy${one.seo_manual ? ' (written by the team)' : ' (written from the listing)'}`), kv([['Title', one.seo_title ?? 'none yet'], ['Description', one.seo_description ?? 'none yet']]),
      ...(!may(c, 'admin', 'marketing') ? [] : [form('seo', 'listing_seo_set', 'Save search copy', [text('title', 'Title (20 to 53 characters)', one.seo_manual ? one.seo_title : ''), long('description', 'Description (70 to 160 characters)', one.seo_manual ? one.seo_description : '', { hint: 'Leave both empty to go back to the written copy.' })], { id: one.id })])] };
    return { title: 'Listings', blocks: [link('Photo renders: waiting, passed and flagged', '/staff/listings/renders'),
      chips([['review', 'To review'], ['published', 'Live'], ['photos_needed', 'Photos needed'], ['paused', 'Paused'], ['rejected', 'Not approved']].map(([k, l]) => [l!, `/staff/listings?status=${k}`, k === status])),
      list(rows.map((l) => ({ id: l.id, title: l.title, detail: line(l), to: `/staff/listings?status=${status}&id=${l.id}` })))] };
  },
  acts: dos('listing_decide', 'listing_seo_set')
});

const STATUS: Record<string, string> = { queued: 'Waiting', rendering: 'Being made', redo: 'Trying again', done: 'Passed and shown', flagged: 'Flagged', off: 'Real photo kept' };
const REASON: Record<string, string> = { too_small: 'The render came out too small', wrong_shape: 'The render has another shape than the photo', not_an_image: 'The model sent no usable image', source_missing: 'The real photo is missing', timeout: 'The model did not answer in time', quota: 'The model allowance ran out', blocked: 'The model refused the photo', error: 'The model could not be reached', model: 'The model is not available for this key' };
page({
  route: '/staff/listings/renders', roles: ['admin', 'trust_safety'],
  get: async () => {
    const r = await renderReport();
    return { title: 'Photo renders', blocks: [quiet('Every listing photo gets one studio look. A render is tried at most three times; then it is flagged here.'),
      kv(Object.entries(STATUS).map(([k, l]): [string, string] => [l, String(r.counts[k] ?? 0)])),
      ...(r.enabled ? [] : [note('accent', 'Photo renders are done by hand with the growth team, so they wait and nothing is spent.')]),
      h2('Flagged'), ...(r.flagged.length ? r.flagged.map((f) => card([p(REASON[f.reason ?? ''] ?? f.reason ?? 'No reason given'), quiet(`${f.tries} tries, ${when(f.updated_at)}`), button('Make again', 'set', { id: f.id, action: 'again' }), button('Use the real photo', 'set', { id: f.id, action: 'off' }, { quiet: true })])) : [quiet('Nothing flagged.')])] };
  },
  acts: { set: async (c) => { await photoRenderSet(formData({ id: c.body.id, action: c.body.action })); return { message: 'Saved.', reload: true }; } }
});

// ---- catalog
interface Item { id: string; category: string; name: string; specs: string; price_low_cents: number | null; price_high_cents: number | null; status: string; request_note: string | null; by?: string; photos: Array<{ id: string; key: string }>; listings: number }
const dollars = (c: number | null | undefined) => (c ? (c / 100).toFixed(2) : '');
const catalog = () => asStaff<{ requests: Item[]; items: Item[]; categories: Array<{ id: string; name: string }> }>('staff_read', 'catalog');
const band = (i: Item) => (i.price_low_cents ? `${money(i.price_low_cents)} to ${money(i.price_high_cents ?? i.price_low_cents)} a day` : 'no price band');
const itemFields = (i?: Item): Field[] => [text('name', 'Name', i?.name, req), long('specs', 'Details listers start from', i?.specs), text('price_low', 'Day price from', dollars(i?.price_low_cents)), text('price_high', 'Day price to', dollars(i?.price_high_cents))];
page({
  route: '/staff/catalog',
  get: async (c) => {
    const d = await catalog(), edit = may(c, 'admin', 'marketing'), one = d.items.find((i) => i.id === q(c, 'id', 40));
    if (one) return { title: one.name, blocks: [quiet(`${one.category} · ${band(one)} · ${one.listings} listed${one.status === 'retired' ? ' · taken out' : ''}`), p(one.specs),
      ...(await Promise.all(one.photos.map(async (ph): Promise<Block> => card([image(await mediaUrl(c, ph.key), `${one.name}, stock photo`), edit ? button('Remove this photo', 'catalog_photo_remove', { id: ph.id }, { confirm: 'Remove this stock photo?', danger: true }) : null])))),
      ...(edit ? [photo('Add a stock photo', 'photo', { item: one.id }, { group: `catalog:${one.id}`, max: 1 }),
        h2('Change it'), form('save', 'catalog_save', 'Save', [...itemFields(one), select('status', 'Status', [['active', 'In the catalog'], ['retired', 'Taken out']], one.status)], { id: one.id })] : [])] };
    return { title: 'Catalog', search: false, blocks: [quiet('Common items listers can list in a few taps. Listers ask for new items here; approving one adds it for everyone.'),
      h2('Requests from listers'),
      ...(d.requests.length ? d.requests.map((i) => card([{ t: 'h3', text: i.name }, quiet(`${i.category} · from ${i.by ?? 'a lister'} · ${band(i)}${i.request_note ? ` · note: ${i.request_note}` : ''}`), p(i.specs || 'No details given.'),
        edit ? form(`yes-${i.id}`, 'catalog_decide', 'Approve into the catalog', [text('name', 'Name in the catalog', i.name)], { id: i.id, approve: 'true' }) : null,
        edit ? form(`no-${i.id}`, 'catalog_decide', 'Decline', [text('note', 'Reason the lister reads', '', req)], { id: i.id, approve: 'false' }) : null])) : [quiet('No requests waiting.')]),
      list(d.items.map((i) => ({ id: i.id, title: i.name, detail: `${i.category} · ${band(i)} · ${i.listings} listed${i.status === 'retired' ? ' · taken out' : ''}`, to: `/staff/catalog?id=${i.id}` })), 'No items yet.', 'Items'),
      ...(edit ? [h2('Add an item'), form('add', 'catalog_save', 'Add to the catalog', [select('category_id', 'Category', d.categories.map((x): [string, string] => [x.id, x.name])), ...itemFields()])] : [])] };
  },
  acts: { ...dos('catalog_decide', 'catalog_save', 'catalog_photo_remove'),
    // the website's own upload route: same size cap, type check from the bytes and database permission
    photo: upload(addPhoto, (c) => ({ item: String(c.body.item ?? '') }), 'Photo added.') }
});

// ---- price rules
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
page({
  route: '/staff/pricing',
  get: async (c) => {
    const d = await asStaff<{ team: Rule[]; listers: number; categories: Array<{ id: string; name: string }>; cap: number; floor: number }>('staff_read', 'price_rules');
    const edit = may(c, 'admin', 'marketing');
    return { title: 'Price rules', blocks: [quiet(`On any day a price moves at most between ${d.floor}% and +${d.cap}%. Listers have ${d.listers} rules of their own, which come before these.`),
      ...(d.team.length ? d.team.map((r) => card([p(`${r.name} (${KIND_WORDS[r.kind]}): ${ruleSays(r)}`), edit ? button('Remove', 'price_rule_save', { id: r.id, remove: 'true' }, { confirm: 'Remove this rule?', danger: true }) : null])) : [quiet('No team rules.')]),
      ...(edit ? [h2('Add a rule'), form('add', 'save', 'Save the rule', [text('name', 'Name', '', req), select('kind', 'Kind', Object.entries(KIND_WORDS), 'season'), text('percent', 'Change in percent (a minus is a discount)', '', req), select('category_id', 'Category', [['', 'Every category'], ...d.categories.map((x): [string, string] => [x.id, x.name])]),
        ...only('kind', ['season'], [date('start_date', 'First day'), date('end_date', 'Last day')]), ...only('kind', ['weekday'], DAYS.map((w, i) => toggle(`day${i}`, w, false))), ...only('kind', ['lead'], [amount('lead_min_days', 'From this many days ahead'), amount('lead_max_days', 'To this many days ahead')])])] : [])] };
  },
  acts: { ...dos('price_rule_save'), save: (c) => staffDoIn('price_rule_save', Object.fromEntries(Object.entries(c.body).filter(([k]) => !/^day\d$/.test(k))), (fd) => DAYS.forEach((_, i) => { if (c.body[`day${i}`] === true) fd.append('weekdays', String(i)); })) }
});

// ---- collections, home slides, suggestions
interface Col { id: string; slug: string; title: string; blurb: string; seo_title: string | null; seo_description: string | null; status: string; sort: number; slugs: string[]; live_count: number }
interface Slide { id: string; collection_id: string | null; title: string; body: string; link_path: string | null; sort: number; active: boolean; starts_on: string | null; ends_on: string | null }
page({
  route: '/staff/collections',
  get: async (c) => {
    const d = await asStaff<{ collections: Col[]; slides: Slide[]; recos: Array<{ slug: string; title: string; recos: string[] }> }>('staff_read', 'collections');
    const edit = may(c, 'admin', 'marketing'), one = d.collections.find((x) => x.id === q(c, 'id', 40)), slide = d.slides.find((x) => x.id === q(c, 'slide', 40));
    const cf = (x?: Col): Field[] => [text('title', 'Title', x?.title, req), long('blurb', 'Short intro', x?.blurb), long('listings', 'Listings, one address per line', x?.slugs.map((s) => `/listing/${s}`).join('\n')), select('status', 'Status', [['draft', 'Draft'], ['live', 'Live']], x?.status ?? 'draft'),
      text('sort', 'Order', x?.sort ?? 100), text('seo_title', 'Search title (20 to 60 characters, optional)', x?.seo_title), long('seo_description', 'Search description (70 to 160 characters, optional)', x?.seo_description)];
    const sf = (x?: Slide): Field[] => [text('title', 'Title', x?.title, req), text('body', 'Line under it', x?.body), select('collection_id', 'Collection', [['', 'None (use the page address)'], ...d.collections.map((y): [string, string] => [y.id, y.title])], x?.collection_id ?? ''), text('link_path', 'Or a page address on the site, like /rent/tools', x?.link_path),
      date('starts_on', 'From', x?.starts_on), date('ends_on', 'To', x?.ends_on), text('sort', 'Order', x?.sort ?? 100), yesNo('active', 'Showing', x ? x.active : true)];
    if (one) return { title: one.title, blocks: [quiet(`${one.status === 'live' ? 'Live' : 'Draft'} · ${plural(one.live_count, 'live listing')}`), p(one.blurb), ...(one.status === 'live' ? [link('Open the public page', `/collections/${one.slug}`)] : []),
      ...(edit ? [form('save', 'collection_save', 'Save', cf(one), { id: one.id }), button('Delete', 'collection_save', { id: one.id, remove: 'true' }, { confirm: 'Delete this collection and its slides?', danger: true })] : [])] };
    if (slide && edit) return { title: slide.title, blocks: [form('save', 'slide_save', 'Save', sf(slide), { id: slide.id }), button('Delete', 'slide_save', { id: slide.id, remove: 'true' }, { confirm: 'Delete this slide?', danger: true })] };
    return { title: 'Collections', blocks: [quiet('Hand-picked lists of listings, the home page slides and the suggestions on listing pages.'),
      list(d.collections.map((x) => ({ id: x.id, title: x.title, detail: `${x.status === 'live' ? 'Live' : 'Draft'} · ${plural(x.live_count, 'live listing')}`, to: `/staff/collections?id=${x.id}` })), 'No collections yet.'),
      ...(edit ? [h2('New collection'), form('add', 'collection_save', 'Add the collection', cf())] : []),
      list(d.slides.map((x) => ({ id: x.id, title: x.title, detail: `${x.active ? 'Showing' : 'Hidden'}${x.starts_on ? ` · from ${day(x.starts_on)}` : ''}${x.ends_on ? ` · to ${day(x.ends_on)}` : ''}`, to: edit ? `/staff/collections?slide=${x.id}` : undefined })), 'No slides.', 'Home page slides'),
      ...(edit ? [h2('New slide'), form('slide', 'slide_save', 'Add the slide', sf())] : []),
      list(d.recos.map((r) => ({ id: r.slug, title: r.title, detail: r.recos.join(', '), to: `/listing/${r.slug}` })), 'No suggestions yet.', 'Also consider'),
      ...(edit ? [form('reco', 'reco_save', 'Save the suggestions', [text('listing', 'Listing address', '', req), long('recos', 'Suggest these, one address per line (up to 8)', '', { hint: 'An empty list removes them.' })])] : [])] };
  },
  acts: dos('collection_save', 'slide_save', 'reco_save')
});

// ---- stores, sponsored, plans, promos
interface Store { account_id: string; name: string; lister: string; email: string; origin: string; custom_domain: string | null; domain_status: string; rentals: number; plan: { status: string; period_end: string; cancel: boolean; granted: boolean } | null }
const grant = (products: Array<[string, string]>): Block => form('grant', 'plan_grant', 'Give the plan', [email('email', 'Lister\'s email', '', req), select('product', 'Plan', products), date('until', 'Until', '', req)]);
page({
  route: '/staff/stores',
  get: async (c) => {
    const rows = await asStaff<Store[]>('staff_read', 'stores');
    const can = may(c, 'admin', 'trust_safety');
    return { title: 'Stores', blocks: [quiet('Listers\' own rental websites.'),
      ...(rows.length ? rows.map((s) => card([{ t: 'h3', text: s.name }, quiet(`${s.lister} · ${s.email} · ${s.rentals} rentals`), link(s.origin.replace('https://', ''), s.origin), ...(s.custom_domain ? [quiet(`${s.custom_domain} (${s.domain_status})`)] : []),
        p(s.plan ? `${s.plan.status === 'past_due' ? 'Payment failed' : s.plan.cancel ? 'Ends' : 'Renews'} ${day(s.plan.period_end)}${s.plan.granted ? ', given by Admin' : ''}` : 'Free'),
        can ? button('Close the store', 'store_set', { account_id: s.account_id, on: 'false' }, { confirm: 'Close this store? Its pages stop at once.', danger: true }) : null])) : [quiet('No store is open yet.')]),
      ...(may(c, 'admin') ? [h2('Give a plan by hand'), grant([['store_domain', 'Store on its own domain']])] : [])] };
  },
  acts: dos('store_set', 'plan_grant')
});

interface Sp { packages: Array<{ id: string; name: string; placement: string; days: number; price_cents: number; active: boolean; sort: number }>; revenue_30_cents: number; balances_cents: number;
  features: Array<{ id: string; title: string; slug: string; lister: string; placement: string; ends_at: string; granted: boolean }>;
  campaigns: Array<{ id: string; title: string; slug: string; lister: string; bid_cents: number; daily_cap_cents: number; budget_cents: number | null; spent_cents: number; status: string; balance_cents: number; impressions: number; clicks: number; bot_hits: number }> }
const AD: Record<string, string> = { active: 'Showing', paused: 'Paused', out_of_budget: 'Out of money' };
page({
  route: '/staff/sponsored',
  get: async (c) => {
    const s = await asStaff<Sp>('staff_read', 'sponsored');
    const stop = may(c, 'admin', 'trust_safety'), one = s.packages.find((k) => k.id === q(c, 'package', 40));
    if (one && may(c, 'admin')) return { title: one.name, blocks: [form('package', 'feature_package_set', 'Save', [text('name', 'Name', one.name, req), text('days', 'Days', one.days), text('price', 'Price (CAD)', (one.price_cents / 100).toFixed(2)), yesNo('active', 'Offered', one.active)], { id: one.id, placement: one.placement, sort: String(one.sort) })] };
    return { title: 'Sponsored listings', blocks: [
      { t: 'stats', items: [{ label: 'Earned, last 30 days', value: money(s.revenue_30_cents) }, { label: 'In ad balances', value: money(s.balances_cents) }, { label: 'Featured now', value: String(s.features.length) }, { label: 'Promoted now', value: String(s.campaigns.filter((x) => x.status === 'active').length) }] },
      h2('Featured now'), ...(s.features.length ? s.features.map((f) => card([{ t: 'h3', text: f.title }, quiet(`${f.lister} · ${f.placement === 'home' ? 'Home and category' : 'Category'} · until ${day(f.ends_at)}${f.granted ? ' (free)' : ''}`), link('See the listing', `/listing/${f.slug}`), stop ? button('Stop', 'sponsored_stop', { id: f.id, what: 'feature' }, { confirm: 'Stop this featured placement?', danger: true }) : null])) : [quiet('Nothing is featured right now.')]),
      h2('Promoted listings'), ...(s.campaigns.length ? s.campaigns.map((x) => card([{ t: 'h3', text: x.title }, quiet(`${x.lister} · ${AD[x.status] ?? x.status}`), kv([['Bid', money(x.bid_cents)], ['Daily cap', money(x.daily_cap_cents)], ['Spent', `${money(x.spent_cents)}${x.budget_cents ? ` of ${money(x.budget_cents)}` : ''}`], ['Balance', money(x.balance_cents)], ['Shown, 30 days', x.impressions], ['Clicks', x.clicks], ['Bot hits', x.bot_hits]]),
        stop && x.status === 'active' ? button('Pause', 'sponsored_stop', { id: x.id, what: 'campaign' }, { confirm: 'Pause this promoted listing?', quiet: true }) : null])) : [quiet('No promoted listings yet.')]),
      ...(may(c, 'admin', 'marketing') ? [h2('Feature a listing for free'), form('feature', 'feature_grant', 'Feature it', [text('slug', 'Listing address (the part after /listing/)', '', req), select('placement', 'Where', [['category', 'Top of its category'], ['home', 'Home page and category']]), text('days', 'Days', 7)])] : []),
      ...(may(c, 'admin', 'finance') ? [note('accent', 'Ad credit is added on the website.')] : []),
      list(s.packages.map((k) => ({ id: k.id, title: k.name, detail: `${k.placement === 'home' ? 'Home and category' : 'Category'} · ${k.days} days · ${money(k.price_cents)}${k.active ? '' : ' (off)'}`, to: may(c, 'admin') ? `/staff/sponsored?package=${k.id}` : undefined })), '', 'Featured packages')] };
  },
  acts: dos('sponsored_stop', 'feature_grant', 'feature_package_set')
});

interface Plans { packages: Array<{ id: string; name: string; blurb: string; price_cents: number; listing_limit: number | null; commission_off_bps: number; featured_days: number }>; subscribers: Array<{ name: string; email: string; product: string; status: string; period_end: string; cancel: boolean; granted: boolean }>; mrr_cents: number }
const PRODUCT: Record<string, string> = { store_domain: 'Store on its own domain', lister_plus: 'Plus', lister_pro: 'Pro' };
page({
  route: '/staff/plans',
  get: async (c) => {
    const d = await asStaff<Plans>('staff_read', 'plans');
    const one = d.packages.find((k) => k.id === q(c, 'id', 40));
    if (one && may(c, 'admin')) return { title: one.name, blocks: [form('save', 'lister_package_set', 'Save', [text('name', 'Name', one.name), text('price', 'Price a month (CAD)', (one.price_cents / 100).toFixed(2)), text('listing_limit', 'Listing limit (empty: none)', one.listing_limit), text('commission_off', 'Points off the commission', one.commission_off_bps / 100), text('featured_days', 'Featured days a month', one.featured_days), text('blurb', 'What it says', one.blurb)], { id: one.id })] };
    return { title: 'Plans', blocks: [{ t: 'stats', items: [{ label: 'A month from paid plans', value: money(d.mrr_cents) }, { label: 'On a plan', value: String(d.subscribers.length) }] },
      list(d.subscribers.map((s, i) => ({ id: String(i), title: s.name, detail: `${s.email} · ${PRODUCT[s.product] ?? s.product} · ${s.status === 'past_due' ? 'Payment failed' : s.granted ? 'Given by Admin' : s.cancel ? 'Cancelled' : 'Paying'} · until ${day(s.period_end)}` })), 'Nobody is on a paid plan yet.', 'On a plan'),
      list(d.packages.map((k) => ({ id: k.id, title: k.name, detail: `${money(k.price_cents)} a month · ${k.listing_limit ?? 'no limit of'} listings · ${k.commission_off_bps / 100} points off · ${k.featured_days} featured days`, to: may(c, 'admin') ? `/staff/plans?id=${k.id}` : undefined })), '', 'Lister plans'),
      ...(may(c, 'admin') ? [h2('Give a plan by hand'), grant([['lister_plus', 'Plus'], ['lister_pro', 'Pro'], ['store_domain', 'Store on its own domain']])] : [])] };
  },
  acts: dos('lister_package_set', 'plan_grant')
});

type Promo = { code: string; kind: 'percent' | 'flat' | 'fee_percent'; value: number; active: boolean; expires_at: string | null; starts_at: string | null; min_days: number | null; min_units: number | null; min_subtotal_cents: number | null; category_id: string | null; max_uses: number | null; max_off_cents: number | null; uses: number; announce: boolean; first_rental: boolean; discount_cents: number };
page({
  route: '/staff/promos',
  get: async (c) => {
    const greetings = q(c, 'view') === 'greetings', writes = may(c, 'admin', 'marketing'), mails = writes && q(c, 'view') === 'mails';
    const tabs = chips([['Codes', '/staff/promos', !greetings && !mails], ['Holiday greetings', '/staff/promos?view=greetings', greetings], ...(writes ? [['Email everybody', '/staff/promos?view=mails', mails] as [string, string, boolean]] : [])]);
    if (mails) {
      const d = await asStaff<PromoMails>('staff_read', 'promo_mails'), fields = (m?: PromoMail) => [text('subject', 'Subject', m?.subject, req), long('body', 'Message', m?.body, req), date('send_on', 'Day', m?.send_on, req), select('code', 'Promo code (optional)', [['', 'None'], ...[...new Set([...(m?.code ? [m.code] : []), ...d.codes])].map((x): [string, string] => [x, x])], m?.code ?? ''), text('link', 'The button opens (a page of this site)', m?.link ?? '/rent')];
      return { title: 'Promo codes', blocks: [tabs, p(whoGets(d)), ...(d.address ? [] : [note('bad', 'Nothing can be approved yet: our mailing address is not in Settings.')]),
        ...d.rows.map((m) => card([{ t: 'h3', text: m.subject }, quiet(`${mailState(m)} · ${day(m.send_on)} · ${m.author ?? 'somebody who left'}`), m.note ? note('warn', m.note) : null, p(m.body), quiet(`${m.code ? `Promo code ${m.code}. ` : ''}The button opens ${m.link}.`),
          m.status === 'draft' ? button('Ask for approval', 'promo_mail_do', { do: 'ask', id: m.id }) : null, m.status === 'waiting' && !m.may_approve ? quiet('A colleague from Marketing or an Admin approves it.') : null,
          m.may_approve ? button(`Approve for ${plural(d.people, 'person', 'people')}`, 'promo_mail_do', { do: 'approve', id: m.id }, { confirm: approveAsk(m, d.people) }) : null, m.may_approve ? form(`back-${m.id}`, 'promo_mail_do', 'Send it back', [text('note', 'What to change', '', req)], { do: 'decline', id: m.id }) : null,
          m.status === 'draft' ? form(`change-${m.id}`, 'promo_mail_do', 'Save the change', fields(m), { do: 'save', id: m.id }) : null,
          ['draft', 'waiting', 'approved', 'sending'].includes(m.status) ? button(m.status === 'draft' ? 'Throw it away' : 'Stop it', 'promo_mail_do', { do: 'stop', id: m.id }, { confirm: 'Stop this email? Nobody else gets it.', danger: true }) : null])),
        h2('Write an email'), form('write', 'promo_mail_do', 'Save the draft', fields(), { do: 'save' })] };
    }
    if (greetings) {
      const g = await asStaff<GreetingList & { address: boolean }>('staff_read', 'greetings'), s = g.settings;
      return { title: 'Promo codes', blocks: [tabs, ...(g.address ? [] : [note('bad', 'Nothing is sent yet: our mailing address is not in Settings.')]),
        p(`${s.enabled ? 'On' : 'Off'}. The gift: ${s.discount_bps / 100}% off, up to ${money(s.max_discount_cents)}, for ${s.valid_days} days, and ${s.points} points.`), ...(may(c, 'admin') ? [note('accent', 'Change the words, the days and the gift on the website.')] : []),
        list(g.rows.map((x) => ({ id: x.code, title: x.name, detail: `${x.next_on ? day(x.next_on) : 'No date'} · ${!x.enabled ? 'Off' : x.last ? `last: ${x.last.queued} of ${x.last.people} people` : 'not sent yet'}` })))] };
    }
    const [r, b] = await Promise.all([asStaff<{ rows: Promo[]; game: { issued: number; used: number } }>('staff_read', 'promos'), boot()]);
    const edit = may(c, 'admin', 'marketing');
    const what = (x: Promo) => (x.kind === 'flat' ? `${money(x.value)} off` : x.kind === 'percent' ? `${x.value}% off` : `${x.value}% off the service fee`);
    const rules = (x: Promo) => [x.max_off_cents ? `up to ${money(x.max_off_cents)}` : '', x.min_days ? `${x.min_days}+ days` : '', x.min_units ? `${x.min_units}+ items` : '', x.min_subtotal_cents ? `${money(x.min_subtotal_cents)}+` : '', x.category_id ?? '', x.first_rental ? 'first rental' : '', x.starts_at ? `from ${day(x.starts_at)}` : '', x.expires_at ? `until ${day(x.expires_at)}` : '', x.announce ? 'on the home page' : ''].filter(Boolean).join(', ') || 'No rules';
    return { title: 'Promo codes', blocks: [tabs, quiet(`Ajar pays the discount; listers always get their full share. Game prizes: ${r.game.issued} sent, ${r.game.used} used.`),
      ...(r.rows.length ? r.rows.map((x) => card([{ t: 'h3', text: `${x.code}${x.active ? '' : ' (stopped)'}` }, p(what(x)), quiet(`${rules(x)} · used ${x.uses}${x.max_uses ? ` of ${x.max_uses}` : ''} · ${money(x.discount_cents)} given away`), edit && x.active ? button('Stop', 'promo_save', { code: x.code, action: 'stop' }, { confirm: `Stop ${x.code}?`, danger: true }) : null])) : [quiet('No codes yet.')]),
      ...(edit ? [h2('Make a code'), form('make', 'promo_save', 'Make the code', [text('code', 'Code', '', { required: true, hint: 'SPRING15' }), select('kind', 'Gives', [['percent', 'Percent off the rental'], ['flat', 'Amount off'], ['fee_percent', 'Percent off the service fee']]), { ...text('value', 'Percent or amount', '', req), kind: 'number' } as Field, text('label', 'Label renters see (optional)'),
        date('starts', 'Starts (optional)'), date('expires', 'Ends (optional)'), text('min_days', 'Rentals of at least (days)'), text('min_units', 'At least this many items'), text('min_subtotal', 'Rental price of at least'), select('category', 'Category (optional)', [['', 'Any'], ...b.categories.map((x): [string, string] => [x.id, x.name])]), text('max_uses', 'Uses in all (optional)'), toggle('first_rental', 'First rental only', false), toggle('announce', 'Show it on the home page while it runs (needs a last day)', false)]),
        h2('Holidays ahead'), quiet('Plan a code now: it starts and stops by itself.'),
        ...holidaysAhead(new Date()).filter((h) => !r.rows.some((x) => x.code === h.code)).map((h) => form(`holiday-${h.code}`, 'promo_save', `Plan ${h.code}`, [{ ...text('value', `${h.name}, ${day(h.date)}: percent off`, '10', req), kind: 'number' } as Field, date('starts', 'First day', h.from), date('expires', 'Last day', h.to)], { code: h.code, kind: 'percent', label: `${h.name} rentals`, max_uses: '100', announce: true }))] : [])] };
  },
  acts: dos('promo_save', 'promo_mail_do')
});
