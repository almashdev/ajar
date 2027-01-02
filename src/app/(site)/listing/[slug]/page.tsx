import { Picked } from '@/features/pick/Picked';
import type { SP } from '@/features/feed/query';
import { BlockMember } from '@/features/account/BlockMember';
import { Protection } from '@/features/listing/Protection';
import { AreaMap } from '@/features/item/AreaMap';
import { AvailabilityCalendar } from '@/features/item/AvailabilityCalendar';
import type { Calendar } from '@/features/item/calendar';
import { cancelLines, getItRows, itemFaq } from '@/features/item/facts';
import { Gallery } from '@/features/item/Gallery';
import { Questions, type Question } from '@/features/item/Questions';
import { WhoCard } from '@/features/item/WhoCard';
import Link from 'next/link';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { faq, product } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { lastGood } from '@/lib/last-good';
import { api } from '@/lib/db/repo';
import { CONDITIONS, STATUS_WORDS, day, dayWord, money, plural } from '@/lib/format';
import { boot, listingRecos, media, setting, type Card } from '@/server/site';
import { CompareButton } from '@/features/market/Compare';
import { currentAccount } from '@/server/account';
import { Crumbs, JsonLd, ListingCard, Notice } from '@/features/site/parts';
import { CategoryBar } from '@/features/site/CategoryBar';
import { RentBar } from '@/features/rentals/RentBar';
import { LookWatch } from '@almash/kit/leads/capture';
import { Doorway } from '@/features/site/CatIcon';
import { RentForm } from '@/features/rentals/RentForm';
import { RememberView } from '@/features/home/ForYou';
import { ShareLink } from '@/features/item/ShareLink';
import { Form } from '@/features/forms/Form';
import { toggleSaved } from '@/server/actions/trust';
import { companyList } from '@/server/actions/company';
import { showCurrency } from '@/server/actions/money';
import { cookies } from 'next/headers';
import { convertCents } from '@/lib/fx';
import type { Addon, Handoff, Step } from '@/features/rentals/RentForm';
import { BuyBox, type Sale } from '@/features/market/BuyBox';
import { clockWords, todayIso } from '@/lib/dates';

// One page per listing, with Product markup and an offer (the price per day). The lister is shown by first name
// only; the pickup area is a municipality, never an address.
interface Listing extends Card { currency: string; checkout_steps: Step[]; handoff: Handoff | null; sale: Sale | null; description: string; rules: string; min_days: number; available_from: string | null; updated_at: string; mine: boolean; deposit_cents: number;
  return_by?: number | null; units: number; rent_mode: 'daily' | 'hourly' | 'both'; price_hour_cents: number | null; slot_minutes: number; open_hours: Record<string, [number, number]>; instant_book: boolean; terms: string; store_terms: string | null; addons: Addon[]; turnaround_days: number; price_month_cents: number | null;
  saved: boolean; team_list?: boolean | null; rating: { count: number; average: number | null; markup: boolean }; reviews: Array<{ id: string; rating: number; body: string; reply: string | null; at: string; by: string }>;
  photos: Array<{ key: string; alt: string }>; files: Array<{ id: string; key: string; label: string; type: string; bytes: number }>; shop: string | null; attributes: Array<{ label: string; value: string }>; lister: { first: string; since: string; verified: boolean; bio: string | null; business: string | null; listings: number; response_minutes?: number | null; accept_percent?: number | null; rating: { count: number; average: number | null }; email_checked: boolean; phone_checked: boolean; id_checked: boolean; rentals: number; logo: string | null }; booked: Array<{ from: string; to: string }>; related: Card[];
  included: string; calendar: Calendar; weekend: { start: string; end: string; cents: number } | null; questions: Question[]; area: { lat: number; lng: number } | null; lister_items: Card[] }
type P = { params: Promise<{ slug: string }>; searchParams: Promise<SP> };
const get = async (slug: string) => {
  const account_id = (await currentAccount().catch(() => null))?.id ?? null, load = () => api<Listing | null>('listing_get', { slug, account_id });
  return account_id ? load() : lastGood(`listing:${slug}`, load);
};

export async function generateMetadata({ params }: P) {
  const l = await get((await params).slug);
  if (!l) return {};
  return pageMeta(SITE, { title: l.seo_title ?? l.title, description: l.seo_description ?? l.description.slice(0, 155), path: `/listing/${l.slug}`, image: l.photo ? media(l.photo.key) : undefined, imageAlt: l.photo?.alt, noindex: l.status !== 'published' });
}
export default async function ListingPage({ params, searchParams }: P) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const [l, me, fx, jar, b] = await Promise.all([get(slug), currentAccount().catch(() => null), api<{ base: string; rates: Record<string, number>; day: string | null }>('fx_rates').catch(() => ({ base: 'CAD', rates: {} as Record<string, number>, day: null })), cookies(), boot()]);
  if (!l) notFound();
  const live = l.status === 'published';
  const sellOnly = l.sale?.mode === 'sell';
  // "about" prices in the visitor's chosen currency (YP-35): the charge is always in the listing's own currency
  const cur = l.currency;
  const show = jar.get('ajar_show_currency')?.value ?? cur;
  const about = (cents: number | null | undefined) => { if (!cents || show === cur) return null; const x = convertCents(cents, cur, show, fx.base, fx.rates); return x === null ? null : <small className="muted" data-testid="about-price"> (about {money(x, show)})</small>; };
  const shown = [fx.base, ...Object.keys(fx.rates)];
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [l.category, `/rent/${l.category_id}`], [l.place, `/rent/${l.category_id}/${l.place_id}`], [l.title]] as const;
  const today = todayIso(), unit = dayWord(l.category_id), rents = !sellOnly, name = l.lister.business ?? l.lister.first;
  const theirs = new Set(l.lister_items.map((x) => x.id)), similar = l.related.filter((x) => !theirs.has(x.id));
  const included = l.included.split('\n').map((x) => x.replace(/^[\s*•-]+/, '').trim()).filter(Boolean), extras = l.addons.filter((a) => a.required);
  const prices: Array<[string, string, string]> = [
    ...(l.rent_mode !== 'hourly' && l.price_day_cents ? [[`A ${unit}`, money(l.price_day_cents, cur), ''] as [string, string, string]] : []),
    ...(l.rent_mode !== 'daily' && l.price_hour_cents ? [['An hour', money(l.price_hour_cents, cur), ''] as [string, string, string]] : []),
    ...(l.weekend ? [['A weekend', money(l.weekend.cents, cur), `${plural(2, unit)}, next available ${day(l.weekend.start)}`] as [string, string, string]] : []),
    ...(l.price_week_cents ? [['A week', money(l.price_week_cents, cur), `${money(Math.round(l.price_week_cents / 7), cur)} a ${unit}`] as [string, string, string]] : []),
    ...(l.price_month_cents ? [['A month', money(l.price_month_cents, cur), `${money(Math.round(l.price_month_cents / 30), cur)} a ${unit}`] as [string, string, string]] : [])];
  const facts: Array<[string, string]> = [['Category', l.category], ['Condition', CONDITIONS[l.condition] ?? ''], ...l.attributes.map((x): [string, string] => [x.label, x.value === 'yes' ? 'Yes' : x.value === 'no' ? 'No' : x.value]), ...(rents && l.units > 1 ? [['How many', `${l.units} to rent`] as [string, string]] : [])].filter(([, v]) => v) as Array<[string, string]>;
  const asked = rents && live ? itemFaq({ title: l.title, place: l.place, nights: unit === 'night', minDays: l.min_days, deposit: l.deposit_cents ? money(l.deposit_cents, cur) : null, instant: l.instant_book, delivers: Boolean(l.handoff?.delivery), ships: Boolean(l.handoff?.shipping), hourly: l.rent_mode === 'hourly', feePercent: setting<number | undefined>(b, 'renter_fee_percent', undefined) }) : [];
  const nav = [['about', 'About', true], ['dates', 'Available days', rents && l.rent_mode !== 'hourly'], ['pickup', 'Pickup', true], ['lister', 'The lister', true], ['questions', 'Questions', true], ['reviews', 'Reviews', true]].filter(([, , on]) => on) as Array<[string, string, boolean]>;
  return (
    <div className="wrap">
      {live && !l.mine ? <><RememberView id={l.id} place={l.place_id ?? null} /><LookWatch about={`/listing/${l.slug}`} /></> : null}
      <JsonLd trail={trail} path={`/listing/${l.slug}`} nodes={[live ? product(SITE, { name: l.title, path: `/listing/${l.slug}`, description: l.description.slice(0, 500), images: l.photos.map((p) => media(p.key)), sku: l.id.slice(0, 8), priceCents: (sellOnly ? l.sale?.price_cents : l.price_day_cents ?? l.price_hour_cents) ?? undefined, currency: cur, inStock: sellOnly ? (l.sale?.left ?? 0) > 0 : true, rating: l.rating.markup && l.rating.average ? { average: Number(l.rating.average), count: l.rating.count } : undefined }) : null, asked.length ? faq(asked.map((x) => ({ question: x.q, answer: x.a }))) : null]} />
      <Crumbs trail={trail} />
      <Picked sp={sp} />
      {sp.new ? <Notice kind="ok">Your listing is live. Watch your email for rent requests. <Link href="/account/listings/new">List another item</Link> or <Link href="/account">go to my account</Link>.</Notice> : null}
      {!live ? <Notice>Only you can see this page. Status: {STATUS_WORDS[l.status] ?? l.status}.</Notice> : null}
      <div className="lp">
        <div className="lp-top">
          {l.photos.length ? <Gallery title={l.title} photos={l.photos.map((p) => ({ src: media(p.key), alt: p.alt }))} /> : <div className="gal gal--none"><Doorway id={l.category_id} size={96} /></div>}
          <h1>{l.title}</h1>
          <p className="lp-line"><span>{l.place}</span>{l.rating.average ? <a href="#reviews">{Number(l.rating.average).toFixed(1)} of 5 ({l.rating.count})</a> : null}<span>{CONDITIONS[l.condition] ?? ''}</span><a href="#lister">From {name}</a></p>
          {live ? <div className="row"><ShareLink title={l.title} path={`/listing/${l.slug}`} /><CompareButton slug={l.slug} />{l.mine ? null : <Form action={toggleSaved} submit={l.saved ? 'Saved' : 'Save'} variant="ghost sm" className="" busyText="Saving" testId="save-listing"><input type="hidden" name="slug" value={l.slug} /></Form>}
            {l.team_list === false ? <Form action={companyList} submit="Add to my team's list" variant="ghost sm" className="" busyText="Adding" testId="team-list"><input type="hidden" name="listing_id" value={l.id} /></Form> : null}
            {l.team_list ? <Form action={companyList} submit="On my team's list" variant="ghost sm" className="" busyText="Saving"><input type="hidden" name="listing_id" value={l.id} /><input type="hidden" name="on" value="false" /></Form> : null}</div> : null}
          <nav className="lp-nav" aria-label="On this page"><ul>{nav.map(([id, w]) => <li key={id}><a href={`#${id}`}>{w}</a></li>)}</ul></nav>
        </div>
        <aside className="sticky" id="rent" aria-label={sellOnly ? 'Buy this item' : 'Rent this item'}>
          {l.sale ? <BuyBox slug={l.slug} sale={l.sale} currency={cur} live={live} mine={l.mine} about={about(l.sale.price_cents)} /> : null}
          {sellOnly ? (l.mine ? <p><Link className="btn btn--ghost ghost" href={`/account/listings/${l.id}`}>Edit my listing</Link></p> : null) : <div className="card stack">
            {prices[0] ? <p className="price lp-price">{prices[0][1]} <small>{prices[0][0].toLowerCase()}</small>{about(l.rent_mode === 'hourly' ? l.price_hour_cents : l.price_day_cents)}</p> : null}
            {l.instant_book ? <p><span className="badge ok">Instant book</span></p> : null}
            {prices.length > 1 ? <table className="rates" data-testid="rates"><caption className="sr-only">All prices</caption><tbody>{prices.slice(1).map(([k, v, n]) => <tr key={k}><th scope="row">{k}</th><td>{v}{n ? <small>{n}</small> : null}</td></tr>)}</tbody></table> : null}
            <dl className="kv"><dt>{l.category_id === 'stays' ? 'Shortest stay' : 'Shortest rental'}</dt><dd>{plural(l.min_days, dayWord(l.category_id))}</dd>
              {l.available_from && l.available_from > today ? <><dt>Available from</dt><dd>{day(l.available_from)}</dd></> : null}
              {l.return_by && l.rent_mode !== 'hourly' ? <><dt>Back on the last day by</dt><dd>{clockWords(l.return_by)}</dd></> : null}
              {l.turnaround_days ? <><dt>Between rentals</dt><dd>{l.turnaround_days} {l.turnaround_days === 1 ? 'day' : 'days'} after each return</dd></> : null}
              {l.deposit_cents ? <><dt>Deposit hold</dt><dd>{money(l.deposit_cents, cur)}</dd></> : null}</dl>
            {l.mine ? <Link className="btn btn--ghost ghost" href={`/account/listings/${l.id}`}>Edit my listing</Link> : live ? (
              <RentForm slug={l.slug} today={today} units={l.units} mode={l.rent_mode} slot={l.slot_minutes} hours={l.open_hours} instant={l.instant_book} steps={l.checkout_steps} handoff={l.handoff} currency={l.currency} addons={l.addons} tips={setting(b, 'tips_on', true) ? setting<number[]>(b, 'tips_percents', [10, 15, 20]) : []} promo={setting(b, 'promo_on', true)} weekCents={l.price_week_cents} minDays={l.min_days} from={l.available_from} booked={l.calendar.booked} closed={l.calendar.closed} feePercent={setting<number | undefined>(b, 'renter_fee_percent', undefined)} nights={l.category_id === 'stays'} passOn={l.rent_mode !== 'hourly'} />
            ) : null}
            {cur !== fx.base || show !== cur ? <p className="small muted">Prices are charged in {cur}.{show !== cur ? ` Amounts in brackets are a guide at the rate of ${fx.day ? day(fx.day) : 'today'}.` : ''}</p> : null}
            {shown.length > 1 ? <Form action={showCurrency} submit="Show" variant="sm" className="row"><input type="hidden" name="back" value={`/listing/${l.slug}`} />
              <label className="field"><span>Show prices in</span><select name="currency" defaultValue={show}>{shown.map((c) => <option key={c} value={c}>{c}</option>)}</select></label></Form> : null}
          </div>}
        </aside>
        <div className="lp-more">
          <section id="about" className="lp-sec" aria-labelledby="about-h"><h2 id="about-h">About this item</h2>
            <p className="lp-text">{l.description}</p>
            {included.length || extras.length ? <><h3>What is included</h3><ul className="ticks" data-testid="included">{included.map((x) => <li key={x}>{x}</li>)}{extras.map((x) => <li key={x.id}>{x.name}</li>)}</ul></> : null}
            <h3>Details</h3><table className="spec" data-testid="attributes"><tbody>{facts.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table>
            {l.files?.length ? <><h3>Files from the lister</h3><ul className="files" data-testid="files">{l.files.map((f) => <li key={f.id}><a href={media(f.key)} download>{f.label}</a> <span className="small muted">({f.type === 'application/pdf' ? 'PDF' : 'image'}, {Math.max(1, Math.round(f.bytes / 1024))} KB)</span></li>)}</ul></> : null}
            {l.rules ? <><h3>Rules from the lister</h3><p className="lp-text">{l.rules}</p></> : null}
            {l.terms || l.store_terms ? <details className="lp-fold"><summary>The lister's rental terms</summary>{l.store_terms ? <p className="lp-text" data-testid="store-terms">{l.store_terms}</p> : null}{l.terms ? <p className="lp-text">{l.terms}</p> : null}<p className="small muted">You sign these with the rental agreement before you pay.</p></details> : null}
          </section>
          {rents && l.rent_mode !== 'hourly' ? <section id="dates" className="lp-sec" aria-labelledby="dates-h"><h2 id="dates-h">Available days</h2>
            <AvailabilityCalendar cal={l.calendar} today={today} from={l.available_from} minDays={l.min_days} unit={unit} choose={live && !l.mine} />
            {l.turnaround_days ? <p className="small muted">The lister keeps {plural(l.turnaround_days, 'day')} after each return.</p> : null}</section> : null}
          <section id="pickup" className="lp-sec" aria-labelledby="pickup-h"><h2 id="pickup-h">{l.handoff?.delivery || l.handoff?.shipping ? 'Pickup and delivery' : 'Pickup'}</h2>
            <table className="spec"><tbody>{getItRows({ place: l.place, handoff: l.handoff, currency: cur }).map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table>
            {l.area ? <AreaMap lat={Number(l.area.lat)} lng={Number(l.area.lng)} tiles={setting(b, 'map_tiles_url', '')} label={`Map of ${l.place}. The exact place is shared once a rental is booked.`} /> : null}</section>
          {rents ? <section id="protection" className="lp-sec" aria-labelledby="prot-h"><h2 id="prot-h">Deposit and cancelling</h2>
            <p>{l.deposit_cents ? <><strong>{money(l.deposit_cents, cur)} deposit hold.</strong> When you pay by card it is a hold on that card, not a charge, and goes away after the return.</> : <strong>No deposit hold.</strong>}</p>
            <Protection cents={l.deposit_cents} currency={cur} />
            <h3>If you cancel</h3><ul className="lp-list">{cancelLines(setting(b, 'cancel_full_refund_hours', 48), setting(b, 'cancel_late_refund_percent', 50)).map((x) => <li key={x}>{x}</li>)}</ul>
            <p className="small"><Link href="/cancellation-policy">Read the cancellation policy</Link></p></section> : null}
          <section id="lister" className="lp-sec" aria-labelledby="lister-h"><h2 id="lister-h">Who you rent from</h2>
            <div className="card"><WhoCard w={l.lister} shop={l.shop}>
              <p className="row">{l.mine ? null : <a className="btn btn--ghost ghost" href="#questions">Ask a question</a>}{l.shop ? <Link href={`/shop/${l.shop}`}>See every item from {name}</Link> : null}</p></WhoCard>
              <p className="small muted">Phone numbers and emails stay private. Messages go through Ajar.</p>
              {l.mine ? null : <BlockMember who="this lister" by={{ listing: l.slug }} />}</div></section>
          <Questions slug={l.slug} list={l.questions} name={name} signedIn={Boolean(me)} mine={l.mine || !live} />
          {asked.length ? <section className="lp-sec" aria-labelledby="faq-h"><h2 id="faq-h">Good to know</h2>{asked.map((x) => <details key={x.q} className="lp-fold"><summary>{x.q}</summary><p>{x.a}</p></details>)}</section> : null}
          <section id="reviews" className="lp-sec" aria-labelledby="rev-h"><h2 id="rev-h">Reviews{l.rating.count ? ` (${l.rating.count})` : ''}</h2>
          {l.reviews.length ? (
            <>
              {l.rating.average ? <p><strong>{Number(l.rating.average).toFixed(1)} out of 5</strong> from {l.rating.count} {l.rating.count === 1 ? 'rental' : 'rentals'}</p> : null}
              <ul className="thread" data-testid="reviews">{l.reviews.map((r) => <li key={r.id}><small>{r.by} · {day(r.at)} · {r.rating} of 5</small><p>{r.body}</p>{r.reply ? <p className="small"><strong>The lister replied:</strong> {r.reply}</p> : null}</li>)}</ul>
            </>
          ) : <p className="muted">No reviews yet. Reviews come only from renters after a finished rental.</p>}</section>
          {live && !l.mine ? <p className="small"><Link href={`/report?about=${encodeURIComponent(`/listing/${l.slug}`)}`} rel="nofollow">Report this listing</Link></p> : null}
        </div>
      </div>
      {live && !l.mine ? <RentBar target="rent" {...(sellOnly ? { price: money(l.sale?.price_cents, cur), per: 'to buy', label: 'Buy it' } : l.rent_mode === 'hourly' ? { price: money(l.price_hour_cents, cur), per: 'an hour', label: 'Choose a time' } : { price: money(l.price_day_cents, cur), per: `a ${dayWord(l.category_id)}`, label: l.category_id === 'stays' ? 'Choose nights' : 'Choose days' })} /> : null}
      {l.lister_items.length ? <><h2>More from {name}</h2><ul className="cards pair" data-testid="lister-items">{l.lister_items.map((c) => <ListingCard key={c.id} c={c} />)}</ul></> : null}
      <Suspense fallback={null}><Recos slug={l.slug} /></Suspense>
      {similar.length ? <><h2>Similar items</h2><ul className="cards pair">{similar.map((c) => <ListingCard key={c.id} c={c} />)}</ul></> : null}
      <CategoryBar />
    </div>
  );
}

// The suggestions stream in after the listing itself (a nested Suspense, never a segment loading.tsx: the listing's
// existence is settled first, so a missing listing answers a real 404).
async function Recos({ slug }: { slug: string }) {
  const recos = await listingRecos(slug);
  return recos.length ? <><h2>Also consider</h2><ul className="cards pair" data-testid="recos">{recos.map((c) => <ListingCard key={c.id} c={c} />)}</ul></> : null;
}
