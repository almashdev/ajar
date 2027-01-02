import type { Block } from '@almash/kit/native-app/view';
import { rowPhoto } from '../row-photos';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { day, endSentence, dayRange, money, plural, when, perDay } from '@/lib/format';
import { POST as uploadRoute } from '@/app/api/upload/route';
import { open as openLabel } from '@/app/u/[code]/route';
import { sendId } from '@/server/handover';
import { walletPref } from '@/server/actions/money';
import { redeemPoints } from '@/server/actions/promo';
import { savedAlerts, toggleSaved } from '@/server/actions/trust';
import { useGiftCard } from '@/server/actions/sponsored';
import { giftState, type GiftCards } from '@/features/listing/gift-cards';
import { answerLead, chainDo, decideOffer, finishItem } from '@/server/actions/sourcing';
import { answerRequest, offerRequest } from '@/server/actions/request';
import { earnWord, minutesWord, offerWord, STATE, stepWord, INTEREST, TO_ME, type Chain, type LeadsRead, type Step } from '@/features/leads/leads';
import { bringBusiness } from '@/server/actions/call-booking';
import { FINDER_STATE, type FinderPage } from '@/features/leads/names';
import { button, date, finish, form, gone, me, onWebsite, photo, run, select, text, upload, view, waits } from './common';

view({
  route: '/account/id', auth: 'member',
  get: async (c) => {
    const s = await api<{ ok: boolean; selfie: boolean; retention_days: number; short: { rental_ends: string } | null; rental_id: string | null; current: { keeps: 'front' | 'selfie' | null; doc_kind: string | null; expires_on: string | null; status: string; front: boolean; selfie: boolean; submitted_at: string | null; reason: string | null; valid_until: string | null } | null }>('id_mine', { account_id: me(c).id });
    const x = s.current;
    const open = !x || x.status === 'draft' || x.status === 'rejected' || (x.status === 'approved' && (!s.ok || !!s.short));
    // only the picture that was wrong is asked for again
    const saved = (side: 'front' | 'selfie') => !!x && ((x.status === 'draft' && x[side]) || (x.status === 'rejected' && x.keeps === side)), kept = x?.keeps || x?.status === 'draft' ? x : null;
    return { title: 'My ID', path: '/account/id', blocks: [
      { t: 'p', text: `Renters verify their ID once before paying a rental, so listers know who has their things. Our team checks it; the lister never sees it. We keep the images ${s.retention_days} days after the check, then delete them for good.` },
      ...(x?.status === 'approved' && s.ok ? [{ t: 'note', tone: 'ok', text: `Your ID is verified until ${day(x.valid_until)}.` } as Block] : []),
      ...(x?.status === 'approved' && s.ok && s.rental_id && !s.short ? [{ t: 'button', label: 'Go on with my rental', kind: 'primary', to: `/account/requests/${s.rental_id}` } as Block] : []),
      ...(s.short && x?.status !== 'pending' ? [{ t: 'note', tone: 'bad', text: `Your rental ends on ${day(s.short.rental_ends)}, and your ID runs out before that. Add an ID that is valid until then.` } as Block] : []),
      ...(x?.status === 'pending' ? [{ t: 'note', tone: 'accent', text: `Your ID is being checked, sent ${day(x.submitted_at)}. We email you when it is done.` } as Block] : []),
      ...(x?.status === 'rejected' ? [{ t: 'note', tone: 'bad', text: `${endSentence(x.reason ?? 'We could not verify your ID')} ${x.keeps ? `Your ${x.keeps === 'front' ? 'photo of the ID' : 'selfie'} was fine, so we need only the other picture.` : 'Add it again below.'}` } as Block] : []),
      ...(open ? [{ t: 'h2', text: x?.keeps ? 'One picture is left' : 'Add your ID' } as Block,
        photo(`Photo of your ID${saved('front') ? ' (added, take again to replace)' : ''}`, 'front', { side: 'front' }, { group: 'id', max: 1, saved: saved('front'), hold: true, by: 'side', keep: false }),
        ...(s.selfie ? [photo(`A selfie holding the same ID${saved('selfie') ? ' (added)' : ''}`, 'selfie', { side: 'selfie' }, { group: 'id', max: 1, saved: saved('selfie'), hold: true, by: 'side', keep: false, front: true })] : []),
        waits(form('id', 'Send for checking', 'send', [select('doc_kind', 'Kind of ID', [['drivers_licence', "Driver's licence"], ['passport', 'Passport'], ['id_card', 'ID card']], kept?.doc_kind ?? 'drivers_licence'), date('expires_on', 'Expiry date (as on the ID)', kept?.expires_on ?? '')]), { group: 'id', label: 'Your ID', href: '/account/id', keep: false, needs: [{ of: 'front', have: saved('front') ? 1 : 0, min: 1, words: 'a photo of your ID' },
          ...(s.selfie ? [{ of: 'selfie', have: saved('selfie') ? 1 : 0, min: 1, words: 'a selfie holding your ID' }] : [])] }),
        { t: 'quiet', text: 'Use a clear photo with all four corners. The selfie shows your face and the same ID.' } as Block] : [])
    ] };
  },
  acts: { front: upload(uploadRoute, () => ({ kind: 'id', side: 'front' }), 'Added.'), selfie: upload(uploadRoute, () => ({ kind: 'id', side: 'selfie' }), 'Added.'), send: finish('id', sendId) }
});

const KIND: Record<string, string> = { refund: 'Refund', gift: 'Credit from our team', reimbursement: 'Paid back', spent: 'Spent on a rental', returned: 'Back from a cancelled rental', adjust: 'Correction', gift_card: 'Gift card' };
view({
  route: '/account/wallet', auth: 'member',
  get: async (c) => {
    const w = await api<{ on: boolean; balance_cents: number; refund_to: string; entries: Array<{ id: string; amount_cents: number; kind: string; note: string; at: string; request_id: string | null; number: string | null }> }>('wallet', { account_id: me(c).id });
    return { title: 'My wallet', path: '/account/wallet', blocks: [
      { t: 'stats', items: [{ label: 'Credit', value: money(w.balance_cents) }] },
      { t: 'quiet', text: w.on ? 'Credit is used first when you pay for a rental, and it does not expire.' : 'Wallet credit is paused on Ajar for now. Your balance is kept.' },
      { t: 'button', label: 'Gift cards', kind: 'quiet', to: '/account/gift-cards' },
      { t: 'h2', text: 'Where refunds go' }, form('refund', 'Save', 'pref', [select('refund_to', 'Refunds go', [['card', 'Back to my card (a few business days)'], ['wallet', 'Into my wallet (at once)']], w.refund_to)]),
      { t: 'list', title: 'Every movement', empty: 'No credit yet.', items: w.entries.map((e) => ({ id: e.id, title: `${KIND[e.kind] ?? e.kind}${e.number ? `: ${e.number}` : ''}`, detail: `${day(e.at)}. ${e.note}`, trailing: `${e.amount_cents > 0 ? '+' : ''}${money(e.amount_cents)}`, ...(e.request_id ? { to: `/account/requests/${e.request_id}` } : {}) })) }
    ] };
  },
  acts: { pref: run(walletPref) }
});

view({
  route: '/account/gift-cards', auth: 'member',
  get: async (c) => {
    const g = await api<GiftCards>('gift_cards', { account_id: me(c).id });
    return { title: 'Gift cards', path: '/account/gift-cards', blocks: [
      { t: 'h2', text: 'Add a code' }, { t: 'quiet', text: `Its whole value goes into your wallet. Your wallet holds ${money(g.balance_cents)}.` },
      form('use', 'Add it to my wallet', 'use', [text('code', 'Gift card code', (c.query.get('code') ?? '').slice(0, 24), true)]),
      ...(g.on ? [onWebsite('Buying a gift card')] : []),
      { t: 'list', title: 'Cards I bought', empty: 'None yet.', items: g.bought.map((x) => ({ id: x.id, title: `${money(x.amount_cents)} for ${x.for}`, detail: `${giftState(x)}. Code ${x.code}` })) }
    ] };
  },
  acts: { use: run(useGiftCard) }
});

view({
  route: '/account/discounts', auth: 'member',
  get: async (c) => {
    const m = await api<{ referral?: { code: string; friend_cents: number; member_cents: number; min_cents: number; joined: number; credited: number } | null; rewards_on: boolean; saved_cents: number; points: { balance: number; per_dollar: number; redeem_points: number; redeem_cents: number }; codes: Array<{ code: string; label: string; expires_at: string | null; used: boolean; live: boolean }> }>('my_discounts', { account_id: me(c).id });
    const p = m.points;
    return { title: 'My discounts', path: '/account/discounts', blocks: [
      { t: 'quiet', text: `Enter a code on the rent form, under Promo code. Codes have saved you ${money(m.saved_cents)} so far.` },
      { t: 'list', title: 'My codes', empty: 'No codes yet. Codes come from games on the site and from Ajar’s emails.', items: m.codes.map((x) => ({ id: x.code, title: x.code, detail: `${x.label}${x.used ? ' (used)' : !x.live ? ' (expired)' : x.expires_at ? `, until ${day(x.expires_at)}` : ''}` })) },
      ...(m.rewards_on ? [{ t: 'h2', text: 'Reward points' } as Block, { t: 'p', text: `You have ${p.balance} points. You earn ${p.per_dollar} for each dollar of every finished rental. ${p.redeem_points} points become ${money(p.redeem_cents)} of wallet credit.` } as Block,
        p.balance >= p.redeem_points ? button(`Turn ${p.redeem_points} points into ${money(p.redeem_cents)}`, 'redeem', {}, { kind: 'primary' }) : { t: 'quiet', text: `${p.redeem_points - p.balance} more points to your next credit.` } as Block] : []),
      ...(m.referral ? [{ t: 'h2', text: 'Bring a friend' } as Block, { t: 'p', text: `Your friend gets ${money(m.referral.friend_cents)} off a first rental of ${money(m.referral.min_cents)} or more. When that rental is finished, you get ${money(m.referral.member_cents)} in your wallet.` } as Block,
        { t: 'p', text: `Your link: ${appUrl()}/create-account?ref=${m.referral.code}` } as Block, { t: 'quiet', text: `${m.referral.joined} joined with your link, ${m.referral.credited} finished a first rental.` } as Block] : [])
    ] };
  },
  acts: { redeem: run(redeemPoints) }
});

view({
  route: '/account/saved', auth: 'member',
  get: async (c) => {
    const m = await api<{ alerts: boolean; listings: Array<{ id: string; slug: string; title: string; status: string; category_id: string | null; price_day_cents: number | null; price_hour_cents: number | null }> }>('saved_mine', { account_id: me(c).id });
    // cards, not list rows, so the photos are put in here: the same one read and the same small public picture
    const pics = await api<Record<string, string>>('listing_pics', { slugs: m.listings.map((l) => l.slug) }).catch((): Record<string, string> => ({}));
    return { title: 'Saved listings', path: '/account/saved', blocks: [
      { t: 'p', text: m.alerts ? 'We email you when a saved listing drops its price or is back to rent.' : 'Want an email when a saved listing drops its price or is back to rent?' },
      button(m.alerts ? 'Turn emails off' : 'Turn emails on', 'alerts', { on: String(!m.alerts) }),
      ...(m.listings.length ? m.listings.map((l): Block => ({ t: 'card', blocks: [
        ...(pics[l.slug] ? [{ t: 'image', src: rowPhoto(appUrl(), pics[l.slug]!), alt: l.title, ratio: 1.33 } as Block] : []),
        { t: 'h3', text: l.title }, { t: 'p', text: l.status !== 'published' ? 'Not available right now' : l.price_day_cents ? perDay(l.price_day_cents, l.category_id) : `${money(l.price_hour_cents ?? 0)} an hour` },
        { t: 'button', label: 'Open', to: `/listing/${l.slug}`, kind: 'quiet' }, button('Remove', 'remove', { slug: l.slug })
      ] })) : [{ t: 'quiet', text: 'Nothing saved yet. Press Save on any listing to keep it here.' } as Block, { t: 'button', label: 'Browse rentals', to: '/rent' } as Block])
    ] };
  },
  acts: { alerts: run(savedAlerts), remove: run(toggleSaved) }
});

const stepLine = (x: Step) => `${x.title}: ${stepWord(x)}${x.note ? `. “${x.note}”` : ''}`;
/** One request of the renter with each step, the question about a dearer item, a shop's offer, and the ways to stop. */
const chainCard = (x: Chain): Block => ({ t: 'card', blocks: [
  { t: 'h3', text: x.title }, { t: 'quiet', text: `${when(x.created_at)}, ${dayRange(x.start_date, x.end_date)}` }, { t: 'p', text: STATE[x.state] }, { t: 'bullets', items: x.steps.map(stepLine) },
  ...x.steps.flatMap((s): Block[] => [
    ...(s.item_id && s.status === 'talking' ? [{ t: 'p', text: `Their offer: ${offerWord(s)}` } as Block, button('Accept', 'decide', { id: s.id, accept: 'true' }), button('No, show me another', 'decide', { id: s.id, accept: 'false' })] : []),
    ...(s.request_id && ['answered', 'talking'].includes(s.status) ? [{ t: 'button', label: 'Open the rental', kind: 'quiet', to: `/account/requests/${s.request_id}` } as Block] : [])]),
  ...(x.price ? [{ t: 'p', text: `The next nearest is ${x.price.title} at ${perDay(x.price.cents, x.price.category_id, x.price.currency)}. Your first choice was ${money(x.price.was_cents, x.price.currency)}. Request it?` } as Block,
    button('Yes, request it', 'chain', { chain_id: x.chain_id, do: 'price_yes' }), button('No, stop here', 'chain', { chain_id: x.chain_id, do: 'price_no' })] : []),
  ...(x.open && x.passing && !x.stopped && x.state !== 'ended' ? [button('This item only', 'chain', { chain_id: x.chain_id, do: 'stop' })] : []),
  ...(x.open ? [button('Cancel my request', 'chain', { chain_id: x.chain_id, do: 'cancel' }, { confirm: 'Cancel this request?' })] : [])
] });
// a member an Admin made a lead finder (0292)
view({
  route: '/account/finder', auth: 'member',
  get: async (c) => {
    const d = await api<FinderPage | null>('finder_mine', { account_id: me(c).id });
    if (!d) return gone();
    return { title: 'Leads you bring', path: '/account/finder', blocks: [
      ...(d.active ? [{ t: 'quiet', text: `Bring us a business that wants to rent out its items. When it lists with us, you get ${money(d.fee_cents)}. A person on our team contacts them and prepares your fee.` } as Block,
        form('bring', 'Send', 'bring', [text('business', 'Name of the business', '', true), text('phone', 'Their phone number', '', true), { id: 'note', kind: 'long', label: 'What do they rent out? (optional)' }, { id: 'agreed', kind: 'switch', label: 'I asked them, and they agreed that Ajar calls them', value: false }])] : [{ t: 'quiet', text: 'You cannot bring new businesses now. Your list stays here.' } as Block]),
      { t: 'list', title: 'What you brought', empty: 'Nothing yet.', items: d.rows.map((r) => ({ id: r.id, title: r.business, detail: `${day(r.created_at)}. ${FINDER_STATE[r.state]}${r.state === 'none' ? '' : `. Fee: ${money(r.fee_cents)}`}${r.why ? `. ${r.why}` : ''}` })) }
    ] };
  },
  acts: { bring: run(bringBusiness) }
});
view({
  route: '/account/leads', auth: 'member',
  get: async (c) => {
    const [l, finder] = await Promise.all([api<LeadsRead>('leads_mine', { account_id: me(c).id }), api<object | null>('finder_mine', { account_id: me(c).id })]), s = l.summary, lister = l.to_me.length > 0 || l.finish.length > 0 || !!l.business;
    return { title: 'Leads', path: '/account/leads', blocks: [
      ...(finder ? [{ t: 'button', label: 'Leads you bring', kind: 'quiet', to: '/account/finder' } as Block] : []),
      ...(l.business ? [{ t: 'quiet', text: `${l.business.name}: ${plural(l.business.items, 'kind')} of item on Ajar.` } as Block] : []),
      ...(lister ? [{ t: 'stats', items: [{ label: 'Waiting for you', value: String(s.waiting) }, { label: 'They could earn you', value: s.waiting && s.could_earn_cents ? earnWord(s.could_earn_cents, s.about, s.currency)! : 'Nothing yet' }, { label: 'You said yes to', value: String(s.answered) }, { label: 'Your usual answer time', value: minutesWord(s.minutes) }] } as Block,
        { t: 'button', label: 'Choose your alerts', kind: 'quiet', to: '/account/notifications' } as Block] : []),
      { t: 'h2', text: 'Requests for your items' },
      ...(l.to_me.length ? l.to_me.map((x): Block => { const e = earnWord(x.earn_cents, x.about, s.currency), ask = x.kind === 'ask'; return { t: 'card', blocks: [
        { t: 'h3', text: x.title }, { t: 'quiet', text: `${when(x.created_at)}, ${TO_ME[x.status] ?? x.status}` }, { t: 'p', text: `${x.renter_first}, ${dayRange(x.start_date, x.end_date)}${e ? `, ${x.about ? 'similar items earn ' : 'you earn '}${e}` : ''}${x.message ? `: ${x.message}` : ''}` },
        ...(x.request_id ? [{ t: 'button', label: 'Open the rental', kind: 'quiet', to: `/account/requests/${x.request_id}` } as Block] : []),
        ...(x.can_answer ? [button('Yes', ask ? 'answer' : 'request', { id: x.id, action: ask ? 'yes' : 'accept' }), button('Not available', ask ? 'answer' : 'request', { id: x.id, action: ask ? 'no' : 'decline' }),
          form(`lead-${x.id}`, 'Send my offer', ask ? 'answer' : 'offer', [text('price', 'Your price for all the days ($)'), date('start', 'First day', x.start_date), date('end', 'Last day', x.end_date), text('note', 'Note to the renter (optional)', '', false, 'Phone numbers and emails are hidden.')], { id: x.id, ...(ask ? { action: 'offer' } : {}) })] : [])
      ] }; }) : [{ t: 'quiet', text: 'No requests yet. They appear here as soon as a renter asks.' } as Block]),
      ...(l.interest.length ? [{ t: 'h2', text: 'Interest in your items' } as Block, { t: 'quiet', text: 'No request yet. We do not say who it was.' } as Block,
        ...l.interest.slice(0, 20).map((x): Block => ({ t: 'card', blocks: [{ t: 'h3', text: x.item }, { t: 'quiet', text: `${when(x.at)}, ${INTEREST[x.stage]}` }] }))] : []),
      ...(l.finish.length ? [{ t: 'h2', text: 'Items to finish' } as Block, { t: 'quiet', text: 'With a price and photos, renters can book an item right away.' } as Block, ...l.finish.slice(0, 20).map((f): Block => ({ t: 'card', blocks: [
        { t: 'h3', text: f.title }, ...(f.needs.length ? [{ t: 'quiet', text: `Still needs: ${f.needs.map((n) => n.replace(/ \(.*\)$/, '').toLowerCase()).join(', ')}` } as Block] : []),
        f.listing_id ? { t: 'button', label: 'Finish it', kind: 'quiet', to: `/account/listings/${f.listing_id}` } : button('Add price and photos', 'finish', { item_id: f.item_id ?? '' })] }))] : []),
      { t: 'h2', text: 'What you asked for' },
      ...(l.from_me.length ? l.from_me.map(chainCard) : [{ t: 'quiet', text: 'Nothing yet.' } as Block, { t: 'button', label: 'Browse rentals', to: '/rent' } as Block])
    ] };
  },
  acts: { answer: run(answerLead), request: run(answerRequest), offer: run(offerRequest), decide: run(decideOffer), chain: run(chainDo), finish: run(finishItem) }
});

view({
  route: '/account/scan', auth: 'member',
  get: async (c) => ({ title: 'Scan a label', path: '/account/scan', blocks: [
    { t: 'p', text: 'Point your phone’s camera at the code on the item: it opens the check-in or the check-out in the app. Or type the code here.' },
    ...(c.query.get('e') ? [{ t: 'note', tone: 'bad', text: c.query.get('e')!.slice(0, 200) } as Block] : []),
    form('code', 'Open', 'open', [text('code', 'Code on the label', '', true)])
  ] }),
  acts: { open: async (c) => ({ to: `/u/${encodeURIComponent(String(c.body.code ?? '').trim().toUpperCase().slice(0, 8))}` }) }
});
// A label's address (/u/<code>): the website's route decides which check it opens; the app shows the way there.
view({
  route: '/u/:code', auth: 'member',
  get: async (c) => {
    const res = await openLabel(c.req, c.params.code ?? '');
    const at = new URL(res.headers.get('location') ?? '/account/scan', 'http://app.invalid');
    const problem = at.searchParams.get('e');
    return { title: 'Item label', blocks: problem ? [{ t: 'note', tone: 'bad', text: problem }, { t: 'button', label: 'Scan another', to: '/account/scan' }]
      : [{ t: 'button', label: 'Open the check', kind: 'primary', to: `${at.pathname}${at.search}` }] };
  }
});
