import type { Block, Field } from '@almash/kit/native-app/view';
import { api } from '@/lib/db/repo';
import { day, money, plural, when } from '@/lib/format';
import { boot } from '@/server/site';
import { MONTHS, total, type Earnings } from '@/features/listing/earnings';
import { monthName, type Statement } from '@/features/money/words';
import { statementBlocks } from '../statement';
import { gone } from '../registry';
import { KIND_WORDS, ruleSays, type Rule } from '@/features/market/RuleFields';
import { POST as uploadRoute } from '@/app/api/upload/route';
import { saveShop } from '@/server/actions/listing';
import { removeMyPhotos } from '@/server/actions/sourcing';
import { cancelPlan, saveStore } from '@/server/actions/store';
import { listerTermsSave } from '@/server/actions/addons';
import { usePlanFeatured } from '@/server/actions/plan';
import { savePromo } from '@/server/actions/sponsored';
import { catalogRequest, catalogUse, priceRuleSave } from '@/server/actions/market';
import { shipProfileSave } from '@/server/actions/shipping';
import { unitSerial } from '@/server/actions/serial';
import { checklistSave, listingChecklist } from '@/server/actions/trust';
import { amount, button, date, dollars, download, file, form, long, me, onWebsite, photo, pictures, run, select, text, toggle, upload, view, only } from './common';

view({
  route: '/account/payouts', auth: 'member',
  get: async (c) => {
    const [b, bank] = await Promise.all([api<{ tips_cents?: number; fees_owed_cents: number; pending_cents: number; available_cents: number; withdrawn_cents: number; by_hand_cents: number; auto: boolean; min_cents: number; min_days: number; rows: Array<{ id: string; number: string; title: string; end_date: string; earnings_cents: number; rental_cents: number; commission_cents: number; state: string }> }>('balance', { account_id: me(c).id }),
      api<{ holder: string; last4: string; verified: boolean } | null>('bank', { account_id: me(c).id })]);
    const STATE: Record<string, string> = { pending: 'Pending', available: 'Available', sending: 'On its way', sent: 'Paid out', held: 'On hold', failed: 'Being retried', reversed: 'Reversed', canceled: 'Cancelled' };
    return { title: 'My payouts', path: '/account/payouts', blocks: [
      { t: 'stats', items: [{ label: 'pending', value: money(b.pending_cents) }, { label: 'available', value: money(b.available_cents) }, { label: 'withdrawn', value: money(b.withdrawn_cents) }, ...(b.by_hand_cents ? [{ label: 'came in after a payout, our team sends it to you', value: money(b.by_hand_cents) }] : []), ...(b.tips_cents ? [{ label: 'in tips, all yours', value: money(b.tips_cents) }] : []), ...(b.fees_owed_cents ? [{ label: 'owed from cash rentals', value: money(b.fees_owed_cents) }] : [])] },
      { t: 'quiet', text: `Pending is money from paid rentals that are not finished yet. It becomes available when a rental closes, after the return window.${b.auto ? ' Available money is paid out by itself.' : ''}${b.min_cents ? ` The smallest withdrawal is ${money(b.min_cents)}.` : ''}${b.min_days ? ` One withdrawal every ${b.min_days} days.` : ''}` },
      { t: 'p', text: bank ? `${bank.holder}, account ending ${bank.last4}. ${bank.verified ? 'Verified.' : 'Our team is checking it.'}` : 'No bank account added. Payouts go by Interac e-Transfer to the email on your account.' },
      onWebsite('Withdrawing money or changing your bank account', '/account/payouts'),
      download('Download my statement (spreadsheet)', '/account/payouts/statement.csv', 'ajar-statement.csv'),
      { t: 'button', label: 'My earnings by month', kind: 'quiet', to: '/account/earnings' },
      { t: 'button', label: 'My monthly statements', kind: 'quiet', to: '/account/statements' },
      { t: 'list', title: 'Rentals', empty: 'No paid rentals yet.', items: b.rows.map((r) => ({ id: r.number, title: r.title, detail: `${r.number}, ended ${day(r.end_date)}, rental ${money(r.rental_cents)}, commission ${money(r.commission_cents)}, ${STATE[r.state] ?? r.state}`, trailing: money(r.earnings_cents), to: `/account/requests/${r.id}` })) }
    ] };
  },
  acts: { file }
});

view({
  route: '/account/earnings', auth: 'member',
  get: async (c) => {
    const y = c.query.get('year') ?? '';
    const e = await api<Earnings>('earnings', { account_id: me(c).id, year: /^20\d\d$/.test(y) ? y : '' });
    const cur = [e.currency, ...new Set(e.months.map((m) => m.currency).filter((x) => x !== e.currency))];
    return { title: `My earnings in ${e.year}`, path: '/account/earnings', blocks: [
      ...(e.years.length > 1 ? e.years.filter((x) => x !== e.year).map((x): Block => ({ t: 'button', label: `See ${x}`, kind: 'quiet', to: `/account/earnings?year=${x}` })) : []),
      ...cur.flatMap((k): Block[] => [{ t: 'stats', items: [{ label: `you kept (${k})`, value: money(total(e, k, 'net_cents'), k) }, { label: 'Ajar commission', value: money(total(e, k, 'commission_cents'), k) }, { label: 'of it tips', value: money(total(e, k, 'tips_cents'), k) }] },
        { t: 'list', empty: `Nothing earned in ${e.year} yet. A rental counts in the month it closes.`, items: e.months.filter((m) => m.currency === k).map((m) => ({ id: `${k}-${m.month}`, title: MONTHS[m.month - 1]!, detail: `${plural(m.items, 'item')}, ${money(m.gross_cents, k)} less ${money(m.commission_cents, k)} commission`, trailing: money(m.net_cents, k) })) }]),
      ...(e.rows.length ? [download(`Download ${e.year} for my taxes`, `/account/earnings/earnings.csv?year=${e.year}`, `ajar-earnings-${e.year}.csv`)] : []) ] };
  },
  acts: { file }
});

// the monthly statements our team sent (0288): the lines are the ones of the website
view({
  route: '/account/statements', auth: 'member',
  get: async (c) => {
    const rows = await api<Array<{ id: string; month: string; currency: string; net_cents: number; sent_at: string }>>('statements', { account_id: me(c).id });
    return { title: 'My statements', path: '/account/statements', blocks: [{ t: 'list', empty: 'No statement yet. Our team sends one for a month in which you earned or were paid.', items: rows.map((r) => ({ id: r.id, title: monthName(r.month), detail: `Sent ${day(r.sent_at)}`, trailing: money(r.net_cents, r.currency), to: `/account/statements/${r.id}` })) }] };
  }
});
view({
  route: '/account/statements/:id', auth: 'member',
  get: async (c) => {
    const id = c.params.id ?? '', s = /^[0-9a-f-]{36}$/.test(id) ? await api<Statement | null>('statement', { account_id: me(c).id, id }) : null;
    return s ? { title: `Statement for ${monthName(s.month)}`, blocks: statementBlocks(s) } : gone();
  }
});

view({
  route: '/account/shop', auth: 'member',
  get: async (c) => {
    const [s, b] = await Promise.all([api<{ handle: string; name: string; bio: string; place_id: string | null; logo?: string | null; banner?: string | null; exists: boolean; live: boolean; approved: boolean; site_photos: boolean }>('shop_mine', { account_id: me(c).id }), boot()]);
    const picture = await pictures([s.logo, s.banner].filter((k): k is string => !!k));
    return { title: 'My shop page', path: '/account/shop', blocks: [
      { t: 'quiet', text: 'One page with your name, a short introduction, the area you rent from, every item you list and your reviews. It never shows your phone, email or address.' },
      ...(!s.approved ? [{ t: 'note', tone: 'warn', text: 'Your shop opens once your lister profile is approved.' } as Block] : []),
      ...(s.exists ? [{ t: 'note', tone: s.live ? 'ok' : 'accent', text: s.live ? `Your shop is live at ajar.rent/shop/${s.handle}.` : 'Your shop is saved. It goes live with your first live listing.' } as Block] : []),
      ...(s.exists && s.live ? [{ t: 'button', label: 'See my shop', kind: 'quiet', to: `/shop/${s.handle}` } as Block] : []),
      form('shop', s.exists ? 'Save my shop' : 'Open my shop', 'save', [text('handle', 'Shop address (lower-case letters, numbers and dashes)', s.handle, true), text('name', 'Shop name', s.name, true), long('bio', 'Introduction', s.bio),
        select('place_id', 'Area you rent from', [['', 'Where most of my items are'], ...b.places.filter((p) => p.gta || p.id === s.place_id).map((p): [string, string] => [p.id, p.name])], s.place_id)]),
      ...(s.exists ? [{ t: 'h2', text: 'Logo and banner' } as Block, ...(s.logo ? [{ t: 'image', src: picture(s.logo), alt: 'Your logo', ratio: 1, fit: 'contain' } as Block] : []), photo('Change the logo', 'logo', {}, { group: 'shop:logo', max: 1 }), ...(s.banner ? [{ t: 'image', src: picture(s.banner), alt: 'Your banner', ratio: 4 } as Block] : []), photo('Change the banner', 'banner', {}, { group: 'shop:banner', max: 1 })] : []),
      ...(s.site_photos ? [{ t: 'h2', text: 'Photos of your website' } as Block, { t: 'p', text: 'Items you have not published yet show the photos of your own website. Your own photos replace them as soon as a listing is live.' } as Block,
        { t: 'button', label: 'Remove these photos', kind: 'quiet', act: { act: 'photos', label: 'Remove these photos', confirm: 'Take the photos of your website off Ajar for good? Your listings keep their own photos.' } } as Block] : [])
    ] };
  },
  acts: { save: run(saveShop), photos: run(removeMyPhotos), logo: upload(uploadRoute, () => ({ kind: 'logo' }), 'Logo saved.'), banner: upload(uploadRoute, () => ({ kind: 'banner' }), 'Banner saved.') }
});

view({
  route: '/account/store', auth: 'member',
  get: async (c) => {
    const [m, t] = await Promise.all([api<{ approved: boolean; price_cents: number; cname_target: string; root: string; grace_days: number; shop: { handle: string; store_on: boolean; color: string; tagline: string | null; custom_domain: string | null; domain_status: string; domain_token: string | null; origin: string } | null;
      plan: { status: string; period_end: string; cancel_at_period_end: boolean; price_cents: number } | null }>('store_mine', { account_id: me(c).id }), api<{ terms: string }>('lister_terms', { account_id: me(c).id })]);
    const s = m.shop;
    const b: Block[] = [{ t: 'quiet', text: `Your own rental website with your name, logo and colour, showing only your items. Free on ${m.root}; on your own domain for ${money(m.price_cents)} a month.` },
      { t: 'h2', text: 'My rental terms for all my items' }, { t: 'quiet', text: 'Renters read them on each listing and sign them with the rental agreement before they pay. Ajar’s own terms always apply too.' }, form('terms', 'Save my terms', 'terms', [long('terms', 'Terms (optional)', t.terms)])];
    if (!m.approved) b.push({ t: 'note', tone: 'warn', text: 'Your store opens once your lister profile is approved.' });
    else if (!s) b.push({ t: 'note', tone: 'warn', text: 'Set up your shop page first: your store uses its name, logo, banner and introduction.' }, { t: 'button', label: 'My shop page', to: '/account/shop' });
    else {
      b.push({ t: 'h2', text: 'My store' }, form('store', 'Save my store', 'save', [select('store_on', 'Store', [['true', 'Open'], ['false', 'Closed']], String(s.store_on)), text('tagline', 'Tagline', s.tagline), text('color', 'Colour (like #12322B)', s.color), text('custom_domain', 'Your own domain (optional, needs the own-domain plan)', s.custom_domain)]));
      if (s.store_on) b.push({ t: 'button', label: `Open ${s.origin}`, kind: 'quiet', to: s.origin });
      if (s.custom_domain) b.push({ t: 'h3', text: `Connect ${s.custom_domain}` }, { t: 'p', text: `Status: ${s.domain_status}. Add these two DNS records where you bought the domain.` }, { t: 'code', text: `CNAME ${s.custom_domain} ${m.cname_target}`, copy: true }, { t: 'code', text: `TXT _ajar-verify.${s.custom_domain} ${s.domain_token}`, copy: true });
      b.push({ t: 'h2', text: 'Own-domain plan' });
      if (m.plan) b.push({ t: 'p', text: `${m.plan.status === 'past_due' ? 'Payment failed' : m.plan.cancel_at_period_end ? 'Cancelled' : 'On'}: ${money(m.plan.price_cents)} a month, ${m.plan.cancel_at_period_end ? 'ends' : 'renews'} ${day(m.plan.period_end)}` },
        ...(m.plan.status === 'past_due' ? [onWebsite('Paying a failed renewal', '/account/plan')] : []), button(m.plan.cancel_at_period_end ? 'Keep my plan' : 'Cancel my plan', 'plan', { product: 'store_domain', undo: String(m.plan.cancel_at_period_end) }, m.plan.cancel_at_period_end ? {} : { confirm: 'Cancel? Your store goes back to its free address at the end of the paid month.' }));
      else b.push({ t: 'quiet', text: 'You do not have the own-domain plan.' });
    }
    return { title: 'My store', path: '/account/store', blocks: b };
  },
  acts: { terms: run(listerTermsSave), save: run(saveStore), plan: run(cancelPlan) }
});

interface K { id: string; name: string; blurb: string; price_cents: number; listing_limit: number | null; commission_off_bps: number; featured_days: number }
view({
  route: '/account/plan', auth: 'member',
  get: async (c) => {
    const m = await api<{ current: K; featured_left: number; listings: number; packages: K[]; live_listings: Array<{ id: string; title: string }>; plan: { product: string; status: string; period_end: string; cancel_at_period_end: boolean; price_cents: number; granted: boolean } | null }>('plan_mine', { account_id: me(c).id });
    const p = m.plan;
    return { title: 'My plan', path: '/account/plan', blocks: [
      { t: 'p', text: `You are on ${m.current.name}: ${m.listings} of ${m.current.listing_limit ?? 'unlimited'} listings used${m.current.commission_off_bps ? `, ${m.current.commission_off_bps / 100} points off your commission` : ''}${m.current.featured_days ? `, ${m.featured_left} featured days left this month` : ''}.` },
      ...(p ? [{ t: 'p', text: p.status === 'past_due' ? 'The last renewal did not go through.' : p.granted ? `Given by the team until ${day(p.period_end)}.` : `${money(p.price_cents)} a month, ${p.cancel_at_period_end ? 'ends' : 'renews'} ${day(p.period_end)}.` } as Block,
        ...(p.granted ? [] : [button(p.cancel_at_period_end ? 'Keep my plan' : 'Cancel my plan', 'plan', { product: p.product, undo: String(p.cancel_at_period_end) }, p.cancel_at_period_end ? {} : { confirm: 'Cancel? You move to Free at the end of the paid month. Your listings all stay live.' })])] : []),
      { t: 'h2', text: 'Plans' }, ...m.packages.map((k): Block => ({ t: 'card', blocks: [{ t: 'h3', text: `${k.name}${m.current.id === k.id ? ' (your plan)' : ''}` }, { t: 'p', text: k.price_cents ? `${money(k.price_cents)} a month` : 'Free' }, { t: 'quiet', text: k.blurb },
        { t: 'bullets', items: [k.listing_limit ? `Up to ${k.listing_limit} listings` : 'No listing limit', k.commission_off_bps ? `${k.commission_off_bps / 100} points off your commission` : 'The usual commission', k.featured_days ? `${k.featured_days} featured days a month` : 'Featuring paid per package'] }] })),
      onWebsite('Buying a plan', '/account/plan'),
      ...(m.featured_left > 0 && m.live_listings.length ? [{ t: 'h2', text: 'Use your featured days' } as Block, form('feature', 'Feature it', 'feature', [select('listing_id', 'Listing', m.live_listings.map((l): [string, string] => [l.id, l.title]), '', true), text('days', 'Days', String(Math.min(7, m.featured_left)), true)])] : [])
    ] };
  },
  acts: { plan: run(cancelPlan), feature: run(usePlanFeatured) }
});

interface Camp { id: string; listing_id: string; title: string; bid_cents: number; daily_cap_cents: number; budget_cents: number | null; spent_cents: number; status: string; today_cents: number; impressions: number; clicks: number; spend_30_cents: number; days: Array<{ day: string; impressions: number; clicks: number; spend_cents: number }> }
view({
  route: '/account/promote', auth: 'member',
  get: async (c) => {
    const m = await api<{ on: boolean; balance_cents: number; min_cpc_cents: number; max_cpc_cents: number; min_daily_cents: number; listings: Array<{ id: string; title: string }>; features: Array<{ id: string; title: string; placement: string; starts_at: string; ends_at: string; status: string }>; campaigns: Camp[]; ledger: Array<{ at: string; kind: string; amount_cents: number; note: string | null }> }>('sponsored_mine', { account_id: me(c).id });
    const STATUS: Record<string, string> = { active: 'Showing', paused: 'Paused', out_of_budget: 'Stopped: out of money', ended: 'Ended', waiting: 'Starts soon', cancelled: 'Stopped by Ajar' };
    const KIND: Record<string, string> = { topup: 'Top-up', featured: 'Featured placement', grant: 'Credit from Ajar', refund: 'Correction', click: 'Clicks' };
    const free = m.listings.filter((l) => !m.campaigns.some((x) => x.listing_id === l.id));
    const fields = (x?: Camp): Field[] => [amount('bid', `Bid per click (CAD, ${money(m.min_cpc_cents)} to ${money(m.max_cpc_cents)})`, x ? dollars(x.bid_cents) : dollars(Math.max(m.min_cpc_cents, 50)), true), amount('daily_cap', 'Daily cap (CAD)', x ? dollars(x.daily_cap_cents) : dollars(Math.max(500, m.min_daily_cents)), true), amount('budget', 'Total budget (CAD, optional)', x?.budget_cents ? dollars(x.budget_cents) : '')];
    const b: Block[] = [{ t: 'quiet', text: 'Paid places are always marked Sponsored to renters, and you only pay for what you choose.' }, ...(m.on ? [] : [{ t: 'note', tone: 'warn', text: 'Sponsored listings are switched off right now.' } as Block]),
      { t: 'stats', items: [{ label: 'ad balance to spend', value: money(m.balance_cents) }] }, onWebsite('Topping up the balance or buying a featured place', '/account/promote'),
      { t: 'list', title: 'Featured placements', empty: 'None yet.', items: m.features.map((f) => ({ id: f.id, title: f.title, detail: `${f.placement === 'home' ? 'Home page and category' : 'Top of its category'}, ${day(f.starts_at)} to ${day(f.ends_at)}, ${STATUS[f.status] ?? f.status}` })) },
      { t: 'h2', text: 'Promoted listings, pay per click' }, ...(m.campaigns.length || free.length ? [] : [{ t: 'quiet', text: 'You can promote a listing once it is live.' } as Block])];
    for (const x of m.campaigns) {
      b.push({ t: 'h3', text: x.title }, { t: 'badges', items: [{ text: STATUS[x.status] ?? x.status }] }, { t: 'stats', items: [{ label: 'times shown', value: String(x.impressions) }, { label: 'clicks', value: String(x.clicks) }, { label: 'spent, 30 days', value: money(x.spend_30_cents) }] },
        { t: 'quiet', text: `Today ${money(x.today_cents)} of ${money(x.daily_cap_cents)}. All time ${money(x.spent_cents)}${x.budget_cents ? ` of ${money(x.budget_cents)}` : ''}.` },
        ...(x.days.length ? [{ t: 'table', head: ['Day', 'Shown', 'Clicks', 'Spent'], rows: x.days.map((d) => [day(d.day), String(d.impressions), String(d.clicks), money(d.spend_cents)]) } as Block] : []),
        form(`camp-${x.id}`, 'Save changes', 'promo', fields(x), { listing_id: x.listing_id }),
        x.status === 'active' ? button('Pause', 'promo', { what: 'pause', id: x.id }) : button('Show it again', 'promo', { what: 'resume', id: x.id }), button('End this promotion', 'promo', { what: 'end', id: x.id }, { confirm: 'End this promotion? Your balance stays yours.' }));
    }
    if (free.length) b.push({ t: 'h3', text: 'Promote a listing' }, form('promo-new', 'Promote it', 'promo', [select('listing_id', 'Listing', free.map((l): [string, string] => [l.id, l.title]), '', true), ...fields()]));
    if (m.ledger.length) b.push({ t: 'list', title: 'Balance history', items: m.ledger.map((g, i) => ({ id: String(i), title: `${KIND[g.kind] ?? g.kind}${g.note ? `: ${g.note}` : ''}`, detail: when(g.at), trailing: money(g.amount_cents) })) });
    return { title: 'Promote my listings', path: '/account/promote', blocks: b };
  },
  acts: { promo: run(savePromo) }
});

view({
  route: '/account/pricing', auth: 'member',
  get: async (c) => {
    const m = await api<{ mine: Rule[]; team: Rule[]; listings: Array<{ id: string; title: string }>; categories: Array<{ id: string; name: string }>; cap: number; floor: number }>('price_rules_mine', { account_id: me(c).id });
    return { title: 'My pricing', path: '/account/pricing', blocks: [
      { t: 'quiet', text: `Charge more on busy dates and weekends, or less for early bookings and quiet weeks. On any day the change stays between ${m.floor}% and +${m.cap}%.` },
      { t: 'h2', text: 'My rules' }, ...(m.mine.length ? m.mine.flatMap((r): Block[] => [{ t: 'p', text: `${r.name} (${KIND_WORDS[r.kind]}): ${ruleSays(r)}` }, button(`Remove ${r.name}`, 'rule', { id: r.id, remove: 'true' }, { confirm: 'Remove this rule?' })]) : [{ t: 'quiet', text: 'No rules yet.' } as Block]),
      { t: 'h3', text: 'Add a rule' }, form('rule', 'Save the rule', 'rule', [text('name', 'Name', '', true), select('kind', 'Kind', Object.entries(KIND_WORDS), 'season', true), text('percent', 'Change in percent (a minus is a discount)', '', true),
        select('listing_id', 'Listing', [['', 'All my listings (or a category below)'], ...m.listings.map((l): [string, string] => [l.id, l.title])]), select('category_id', 'Category', [['', 'Every category'], ...m.categories.map((x): [string, string] => [x.id, x.name])]),
        ...only('kind', ['season'], [date('start_date', 'First day'), date('end_date', 'Last day')]), ...only('kind', ['weekday'], ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => toggle(`wd_${i}`, d, false))),
        ...only('kind', ['lead'], [amount('lead_min_days', 'From this many days ahead'), amount('lead_max_days', 'To this many days ahead')])]),
      ...(m.team.length ? [{ t: 'h2', text: 'Ajar rules for your categories' } as Block, { t: 'bullets', items: m.team.map((r) => `${r.name}: ${ruleSays(r)}`) } as Block] : [])
    ] };
  },
  // the web form repeats the field "weekdays" for each ticked day
  acts: { rule: run(priceRuleSave, (fd, c) => { for (let i = 0; i < 7; i++) if (c.body[`wd_${i}`] === true) fd.append('weekdays', String(i)); }) }
});

interface P { id: string; name: string; kind: 'flat' | 'weight' | 'carrier'; flat_cents: number | null; weight_table: Array<{ up_to_kg: number; cents: number }>; carrier: string | null; base_cents: number | null; per_kg_cents: number | null; lead_days: number; regions: string[]; both_ways: boolean; listings: number }
const shipFields = (p?: P): Field[] => [text('name', 'Name', p?.name, true), select('kind', 'Priced', [['flat', 'One flat fee'], ['weight', 'By weight (table)'], ['carrier', 'Carrier rate (base plus per kilo)']], p?.kind ?? 'flat'), amount('lead_days', 'Days to arrive', p?.lead_days ?? 2),
  ...only('kind', ['flat'], [amount('flat', 'Flat fee', dollars(p?.flat_cents))]), ...only('kind', ['carrier'], [text('carrier', 'Carrier name', p?.carrier), amount('base', 'Carrier base fee', dollars(p?.base_cents)), amount('per_kg', 'Per kilo', dollars(p?.per_kg_cents))]),
  ...only('kind', ['weight'], [1, 2, 3, 4, 5].flatMap((i) => { const w = p?.weight_table[i - 1]; return [amount(`w${i}`, `Weight row ${i}: up to kg`, w?.up_to_kg), amount(`p${i}`, `Weight row ${i}: fee`, dollars(w?.cents))]; })),
  text('regions', 'Ships to provinces (blank: all of Canada)', p?.regions.join(', ')), toggle('both_ways', 'The fee covers the return parcel too', p?.both_ways ?? true)];
view({
  route: '/account/shipping', auth: 'member',
  get: async (c) => {
    const { rows, currency } = await api<{ rows: P[]; currency: string }>('ship_profiles', { account_id: me(c).id });
    const open = c.query.get('edit');
    const says = (p: P) => (p.kind === 'flat' ? `${money(p.flat_cents ?? 0, currency)} a parcel` : p.kind === 'carrier' ? `${p.carrier ? `${p.carrier}: ` : ''}${money(p.base_cents ?? 0, currency)} plus ${money(p.per_kg_cents ?? 0, currency)} a kilo` : p.weight_table.map((r) => `up to ${r.up_to_kg} kg ${money(r.cents, currency)}`).join(', '));
    return { title: 'My shipping', path: '/account/shipping', blocks: [
      { t: 'quiet', text: 'Make a profile for each way you ship, then choose it on a listing with the packed weight. The whole fee is yours.' },
      { t: 'h2', text: 'My profiles' }, ...(rows.length ? rows.flatMap((p): Block[] => [{ t: 'p', text: `${p.name}: ${says(p)}, ${plural(p.lead_days, 'day')}${p.regions.length ? `, to ${p.regions.join(', ')}` : ''} (${plural(p.listings, 'listing')})` },
        ...(open === p.id ? [form(`ship-${p.id}`, 'Save', 'save', shipFields(p), { id: p.id })] : [{ t: 'button', label: `Edit ${p.name}`, kind: 'quiet', to: `/account/shipping?edit=${p.id}` } as Block]),
        button(`Remove ${p.name}`, 'save', { id: p.id, action: 'delete' }, { confirm: 'Remove this profile? Listings using it stop offering shipping.' })]) : [{ t: 'quiet', text: 'No profiles yet.' } as Block]),
      { t: 'h2', text: 'Add a profile' }, form(`ship-new-${rows.length}`, 'Save the profile', 'save', shipFields())
    ] };
  },
  acts: { save: run(shipProfileSave) }
});

interface CL { id: string; name: string; category_id: string | null; items: Array<{ label: string; photo: boolean }> }
view({
  route: '/account/checklists', auth: 'member',
  get: async (c) => {
    const m = await api<{ mine: CL[]; team: CL[]; listings: Array<{ id: string; title: string; checklist_id: string | null; uses: string }>; categories: Array<{ id: string; name: string }> }>('checklist_mine', { account_id: me(c).id });
    const cat = (x: string | null) => m.categories.find((y) => y.id === x)?.name ?? 'Every category';
    const open = c.query.get('edit');
    const editor = (x?: CL): Field[] => [text('name', 'Name', x?.name, true), select('category_id', 'Category', [['', 'Every category'], ...m.categories.map((y): [string, string] => [y.id, y.name])], x?.category_id), long('items', 'Items, one per line. End a line with (photo) to ask for a photo.', x ? x.items.map((i) => `${i.label}${i.photo ? ' (photo)' : ''}`).join('\n') : '', true)];
    return { title: 'My checklists', path: '/account/checklists', blocks: [
      { t: 'quiet', text: 'Both of you tick these at pickup and return. A listing uses its own choice, else yours for its category, else ours.' },
      ...(m.listings.length ? [{ t: 'h2', text: 'Which checklist each listing uses' } as Block] : []), ...m.listings.map((l) => form(`use-${l.id}`, 'Save', 'use', [select('checklist_id', `${l.title || 'Untitled draft'} (now: ${l.uses})`, [['', 'Pick by category'], ...[...m.mine, ...m.team].map((x): [string, string] => [x.id, `${x.name} (${cat(x.category_id)})`])], l.checklist_id)], { listing_id: l.id })),
      { t: 'h2', text: 'My own checklists' }, ...m.mine.flatMap((x): Block[] => [{ t: 'p', text: `${x.name} (${cat(x.category_id)})` }, ...(open === x.id ? [form(`edit-${x.id}`, 'Save', 'save', editor(x), { id: x.id })] : [{ t: 'button', label: `Edit ${x.name}`, kind: 'quiet', to: `/account/checklists?edit=${x.id}` } as Block]), button(`Remove ${x.name}`, 'save', { id: x.id, remove: 'true' }, { confirm: 'Remove this checklist?' })]),
      { t: 'h3', text: 'Make a checklist' }, form(`new-${m.mine.length}`, 'Save the checklist', 'save', editor()),
      { t: 'h2', text: 'Ours' }, { t: 'bullets', items: m.team.map((x) => `${x.name} (${cat(x.category_id)}): ${x.items.map((i) => i.label).join(', ')}`) }
    ] };
  },
  acts: { use: run(listingChecklist), save: run(checklistSave) }
});

interface Item { id: string; category: string; name: string; specs: string; price_low_cents: number | null; price_high_cents: number | null; status: string; decision_note: string | null; photos: Array<{ key: string }>; listings: number }
view({
  route: '/account/catalog', auth: 'member',
  get: async (c) => {
    const q = (c.query.get('q') ?? '').slice(0, 80), category = (c.query.get('category') ?? '').slice(0, 40);
    const x = await api<{ items: Item[]; mine: Item[]; categories: Array<{ id: string; name: string }> }>('catalog_browse', { account_id: me(c).id, q, category_id: category });
    const STATUS: Record<string, string> = { requested: 'Waiting for our team', active: 'In the catalog', declined: 'Declined', retired: 'Taken out' };
    const picture = await pictures(x.items.flatMap((i) => i.photos.slice(0, 1).map((p) => p.key)));
    const cats = x.categories.map((y): [string, string] => [y.id, y.name]);
    return { title: 'List from the catalog', path: '/account/catalog', blocks: [
      { t: 'p', text: 'Pick a common item and your listing starts with its name, details, a typical price and stock photos.' },
      form('search', 'Search', 'search', [text('q', 'Drill, tent, projector', q), select('category', 'Category', [['', 'Every category'], ...cats], category)]),
      ...(x.items.length ? x.items.map((i): Block => ({ t: 'card', blocks: [...(i.photos[0] ? [{ t: 'image', src: picture(i.photos[0].key), alt: `${i.name}, stock photo`, ratio: 1.33 } as Block] : []), { t: 'h3', text: i.name },
        { t: 'quiet', text: `${i.category}, ${i.price_low_cents ? `${money(i.price_low_cents)}${i.price_high_cents && i.price_high_cents !== i.price_low_cents ? ` to ${money(i.price_high_cents)}` : ''} a day` : 'price is yours to set'}${i.listings ? `, ${i.listings} listed` : ''}` }, { t: 'p', text: i.specs }, button('List mine from this', 'use', { item_id: i.id })] })) : [{ t: 'quiet', text: 'Nothing matches. Ask us to add it below.' } as Block]),
      { t: 'h2', text: 'Ask for a new catalog item' }, ...(me(c).lister_status === 'approved' ? [form(`request-${x.mine.length}`, 'Send the request', 'request', [text('name', 'Item name', '', true), select('category_id', 'Category', cats, '', true), long('specs', 'Details renters should know'), text('price_low', 'Typical day price from'), text('price_high', 'to'), text('note', 'Note for our team (optional)')])] : [{ t: 'quiet', text: 'Requests open once your lister profile is approved.' } as Block]),
      ...(x.mine.length ? [{ t: 'list', title: 'My requests', items: x.mine.map((i) => ({ id: i.id, title: i.name, detail: `${STATUS[i.status] ?? i.status}${i.decision_note ? ` (${i.decision_note})` : ''}` })) } as Block] : [])
    ] };
  },
  acts: { search: async (c) => ({ to: `/account/catalog?${new URLSearchParams({ q: String(c.body.q ?? ''), category: String(c.body.category ?? '') })}` }), use: run(catalogUse), request: run(catalogRequest) }
});

view({
  route: '/account/labels', auth: 'member',
  get: async (c) => {
    const units = await api<Array<{ listing_id: string; title: string; n: number; code: string; units: number; serial: string | null }>>('units_mine', { account_id: me(c).id });
    return { title: 'Item labels', path: '/account/labels', blocks: [
      { t: 'p', text: 'Each unit of each item has its own code. Stick the label on the item: at pickup and return, scan it to open that rental’s check.' },
      download('Print all labels (PDF)', '/account/labels/labels.pdf', 'item-labels.pdf'), { t: 'button', label: 'Scan a label', kind: 'quiet', to: '/account/scan' },
      ...(units.length ? units.flatMap((u): Block[] => [{ t: 'p', text: `${u.title || 'Untitled draft'}, unit ${u.n} of ${u.units}: ${u.code}${u.serial ? `, serial number ${u.serial}` : ''}` }, ...(u.n === 1 ? [download(`Print labels for ${u.title || 'this item'}`, `/account/labels/labels.pdf?listing=${u.listing_id}`, 'item-labels.pdf')] : [])]) : [{ t: 'quiet', text: 'List an item first; its code appears here.' } as Block]),
      ...(units.length ? [{ t: 'h2', text: 'Serial numbers' } as Block, { t: 'quiet', text: 'Keep the serial number or IMEI of an item with it, as it is printed. Only you see it here. At a pickup or a return, the number read there is compared with it. Leave it empty to take it off.' } as Block,
        form('serial', 'Save the number', 'serial', [select('code', 'Item', units.map((u): [string, string] => [u.code, `${u.title || 'Untitled draft'}${u.units > 1 ? `, unit ${u.n}` : ''}`]), units[0]!.code, true), text('serial', 'Serial number or IMEI')])] : [])
    ] };
  },
  acts: { file, serial: run(unitSerial) }
});
