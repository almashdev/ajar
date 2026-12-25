import { BlockMember } from '@/features/account/BlockMember';
import { answerWords } from '@/features/listing/answers';
import { Protection } from '@/features/listing/Protection';
import Link from 'next/link';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { product } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { lastGood } from '@/lib/last-good';
import { api } from '@/lib/db/repo';
import { CONDITIONS, STATUS_WORDS, day, dayRange, dayWord, money, plural } from '@/lib/format';
import { boot, listingRecos, media, setting, type Card } from '@/server/site';
import { CompareButton } from '@/features/market/Compare';
import { currentAccount } from '@/server/account';
import { Crumbs, JsonLd, ListingCard, Notice } from '@/features/site/parts';
import { todayToronto } from '@/features/games/rules';
import { RentBar } from '@/features/rentals/RentBar';
import { Doorway } from '@/features/site/CatIcon';
import { RentForm } from '@/features/rentals/RentForm';
import { RememberView } from '@/features/home/ForYou';
import { ShareButton } from '@/features/app-shell/ShareButton';
import { Form } from '@/features/forms/Form';
import { toggleSaved } from '@/server/actions/trust';
import { companyList } from '@/server/actions/company';
import { showCurrency } from '@/server/actions/money';
import { cookies } from 'next/headers';
import { convertCents } from '@/lib/fx';
import type { Addon, Handoff, Step } from '@/features/rentals/RentForm';
import { BuyBox, type Sale } from '@/features/market/BuyBox';
import { todayIso } from '@/lib/dates';

// One page per listing, with Product markup and an offer (the price per day). The lister is shown by first name
// only; the pickup area is a municipality, never an address.
interface Listing extends Card { currency: string; checkout_steps: Step[]; handoff: Handoff | null; sale: Sale | null; description: string; rules: string; min_days: number; available_from: string | null; updated_at: string; mine: boolean; deposit_cents: number;
  units: number; rent_mode: 'daily' | 'hourly' | 'both'; price_hour_cents: number | null; slot_minutes: number; open_hours: Record<string, [number, number]>; instant_book: boolean; terms: string; store_terms: string | null; addons: Addon[]; turnaround_days: number; price_month_cents: number | null;
  saved: boolean; team_list?: boolean | null; rating: { count: number; average: number | null; markup: boolean }; reviews: Array<{ id: string; rating: number; body: string; reply: string | null; at: string; by: string }>;
  photos: Array<{ key: string; alt: string }>; files: Array<{ id: string; key: string; label: string; type: string; bytes: number }>; shop: string | null; attributes: Array<{ label: string; value: string }>; lister: { first: string; since: string; verified: boolean; bio: string | null; business: string | null; listings: number; response_minutes?: number | null; accept_percent?: number | null }; booked: Array<{ from: string; to: string }>; related: Card[] }
type P = { params: Promise<{ slug: string }>; searchParams: Promise<{ new?: string }> };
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
  const [l, fx, jar, b] = await Promise.all([get(slug), api<{ base: string; rates: Record<string, number>; day: string | null }>('fx_rates').catch(() => ({ base: 'CAD', rates: {} as Record<string, number>, day: null })), cookies(), boot()]);
  if (!l) notFound();
  const live = l.status === 'published';
  const sellOnly = l.sale?.mode === 'sell';
  // "about" prices in the visitor's chosen currency (YP-35): the charge is always in the listing's own currency
  const cur = l.currency;
  const show = jar.get('ajar_show_currency')?.value ?? cur;
  const about = (cents: number | null | undefined) => { if (!cents || show === cur) return null; const x = convertCents(cents, cur, show, fx.base, fx.rates); return x === null ? null : <small className="muted" data-testid="about-price"> (about {money(x, show)})</small>; };
  const shown = [fx.base, ...Object.keys(fx.rates)];
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [l.category, `/rent/${l.category_id}`], [l.place, `/rent/${l.category_id}/${l.place_id}`], [l.title]] as const;
  const today = todayIso();
  return (
    <div className="wrap">
      {live && !l.mine ? <RememberView id={l.id} place={l.place_id ?? null} /> : null}
      <JsonLd trail={trail} path={`/listing/${l.slug}`} nodes={[live ? product(SITE, { name: l.title, path: `/listing/${l.slug}`, description: l.description.slice(0, 500), images: l.photos.map((p) => media(p.key)), sku: l.id.slice(0, 8), priceCents: (sellOnly ? l.sale?.price_cents : l.price_day_cents ?? l.price_hour_cents) ?? undefined, currency: cur, inStock: sellOnly ? (l.sale?.left ?? 0) > 0 : true, rating: l.rating.markup && l.rating.average ? { average: Number(l.rating.average), count: l.rating.count } : undefined }) : null]} />
      <Crumbs trail={trail} />
      {sp.new ? <Notice kind="ok">Your listing is live. Watch your email for rent requests. <Link href="/account/listings/new">List another item</Link> or <Link href="/account">go to my account</Link>.</Notice> : null}
      {!live ? <Notice>Only you can see this page. Status: {STATUS_WORDS[l.status] ?? l.status}.</Notice> : null}
      <div className="lp">
        <div className="lp-top">
          <div className="gallery">{l.photos.length ? null : <span className="no-photo"><Doorway id={l.category_id} size={96} /></span>}{l.photos.map((p, i) => <img key={p.key} src={media(p.key)} alt={p.alt || `${l.title}, photo ${i + 1}`} width={i ? 300 : 900} height={i ? 300 : 675} loading={i ? 'lazy' : 'eager'} />)}</div>
          <h1 style={{ marginTop: 18 }}>{l.title}</h1>
          {live ? <div className="row"><ShareButton title={l.title} path={`/listing/${l.slug}`} /><CompareButton slug={l.slug} />{l.mine ? null : <Form action={toggleSaved} submit={l.saved ? 'Saved' : 'Save'} variant="ghost sm" className="" busyText="Saving" testId="save-listing"><input type="hidden" name="slug" value={l.slug} /></Form>}
            {l.team_list === false ? <Form action={companyList} submit="Add to my team's list" variant="ghost sm" className="" busyText="Adding" testId="team-list"><input type="hidden" name="listing_id" value={l.id} /></Form> : null}
            {l.team_list ? <Form action={companyList} submit="On my team's list" variant="ghost sm" className="" busyText="Saving"><input type="hidden" name="listing_id" value={l.id} /><input type="hidden" name="on" value="false" /></Form> : null}</div> : null}
          <p className="row"><span className="badge">{l.category}</span><span className="badge">{CONDITIONS[l.condition] ?? ''}</span><span className="badge">Pickup in {l.place}</span></p>
        </div>
        <aside className="sticky" id="rent" aria-label={sellOnly ? 'Buy this item' : 'Rent this item'}>
          {l.sale ? <BuyBox slug={l.slug} sale={l.sale} currency={cur} live={live} mine={l.mine} about={about(l.sale.price_cents)} /> : null}
          {sellOnly ? (l.mine ? <p><Link className="btn btn--ghost ghost" href={`/account/listings/${l.id}`}>Edit my listing</Link></p> : null) : <div className="card stack">
            {l.rent_mode !== 'hourly' ? <p className="price" style={{ fontSize: '1.5rem' }}>{money(l.price_day_cents, cur)} <small>a {dayWord(l.category_id)}</small>{about(l.price_day_cents)}</p> : null}
            {l.rent_mode !== 'daily' && l.price_hour_cents ? <p className="price" style={{ fontSize: l.rent_mode === 'hourly' ? '1.5rem' : '1.1rem' }}>{money(l.price_hour_cents, cur)} <small>an hour</small>{about(l.price_hour_cents)}</p> : null}
            {l.instant_book ? <p><span className="badge ok">Instant book</span></p> : null}
            {l.price_week_cents ? <p className="muted">{money(l.price_week_cents, cur)} a week</p> : null}
            {l.price_month_cents ? <p className="muted">{money(l.price_month_cents, cur)} a month</p> : null}
            <dl className="kv"><dt>{l.category_id === 'stays' ? 'Shortest stay' : 'Shortest rental'}</dt><dd>{plural(l.min_days, dayWord(l.category_id))}</dd>
              {l.available_from && l.available_from > today ? <><dt>Available from</dt><dd>{day(l.available_from)}</dd></> : null}
              {l.turnaround_days ? <><dt>Between rentals</dt><dd>{l.turnaround_days} {l.turnaround_days === 1 ? 'day' : 'days'} after each return</dd></> : null}
              {l.deposit_cents ? <><dt>Deposit hold</dt><dd>{money(l.deposit_cents, cur)}</dd></> : null}</dl>
            <Protection cents={l.deposit_cents} currency={cur} />
            {l.units > 1 ? <p className="small muted">{l.units} to rent.</p> : null}
            {l.booked.length ? <p className="small muted">Fully booked: {l.booked.slice(0, 8).map((b) => dayRange(b.from, b.to)).join(', ')}{l.booked.length > 8 ? ' and more' : ''}</p> : null}
            {l.mine ? <Link className="btn btn--ghost ghost" href={`/account/listings/${l.id}`}>Edit my listing</Link> : live ? (
              <RentForm slug={l.slug} today={today} units={l.units} mode={l.rent_mode} slot={l.slot_minutes} hours={l.open_hours} instant={l.instant_book} steps={l.checkout_steps} handoff={l.handoff} currency={l.currency} addons={l.addons} tips={setting(b, 'tips_on', true) ? setting<number[]>(b, 'tips_percents', [10, 15, 20]) : []} promo={setting(b, 'promo_on', true)} weekCents={l.price_week_cents} minDays={l.min_days} from={l.available_from} booked={l.booked} feePercent={setting<number | undefined>(b, 'renter_fee_percent', undefined)} nights={l.category_id === 'stays'} passOn={l.rent_mode !== 'hourly'} />
            ) : null}
            {cur !== fx.base || show !== cur ? <p className="small muted">Prices are charged in {cur}.{show !== cur ? ` Amounts in brackets are a guide at the rate of ${fx.day ? day(fx.day) : 'today'}.` : ''}</p> : null}
            {shown.length > 1 ? <Form action={showCurrency} submit="Show" variant="sm" className="row"><input type="hidden" name="back" value={`/listing/${l.slug}`} />
              <label className="field"><span>Show prices in</span><select name="currency" defaultValue={show}>{shown.map((c) => <option key={c} value={c}>{c}</option>)}</select></label></Form> : null}
          </div>}
        </aside>
        <div className="lp-more">
          <h2>About this item</h2>
          <p style={{ whiteSpace: 'pre-line' }}>{l.description}</p>
          {l.attributes?.length ? <dl className="kv" data-testid="attributes">{l.attributes.map((x) => <span key={x.label} style={{ display: 'contents' }}><dt>{x.label}</dt><dd>{x.value === 'yes' ? 'Yes' : x.value === 'no' ? 'No' : x.value}</dd></span>)}</dl> : null}
          {l.files?.length ? <><h2>Files from the lister</h2><ul className="files" data-testid="files">{l.files.map((f) => <li key={f.id}><a href={media(f.key)} download>{f.label}</a> <span className="small muted">({f.type === 'application/pdf' ? 'PDF' : 'image'}, {Math.max(1, Math.round(f.bytes / 1024))} KB)</span></li>)}</ul></> : null}
          {l.rules ? <><h2>Rules from the lister</h2><p style={{ whiteSpace: 'pre-line' }}>{l.rules}</p></> : null}
          {l.terms || l.store_terms ? <><h2>The lister's rental terms</h2>{l.store_terms ? <p style={{ whiteSpace: 'pre-line' }} data-testid="store-terms">{l.store_terms}</p> : null}{l.terms ? <p style={{ whiteSpace: 'pre-line' }}>{l.terms}</p> : null}<p className="small muted">You sign these with the rental agreement before you pay.</p></> : null}
          <h2>Reviews{l.rating.count ? ` (${l.rating.count})` : ''}</h2>
          {l.reviews.length ? (
            <>
              {l.rating.average ? <p><strong>{Number(l.rating.average).toFixed(1)} out of 5</strong> from {l.rating.count} {l.rating.count === 1 ? 'rental' : 'rentals'}</p> : null}
              <ul className="thread" data-testid="reviews">{l.reviews.map((r) => <li key={r.id}><small>{r.by} · {day(r.at)} · {r.rating} of 5</small><p>{r.body}</p>{r.reply ? <p className="small"><strong>The lister replied:</strong> {r.reply}</p> : null}</li>)}</ul>
            </>
          ) : <p className="muted">No reviews yet. Reviews come only from renters after a finished rental.</p>}
          <h2>The lister</h2>
          <div className="card">
            <p><strong>{l.lister.business ?? l.lister.first}</strong> {l.lister.verified ? <span className="badge ok">Email confirmed</span> : null}</p>
            <p className="muted small">On Ajar since {day(l.lister.since)} · {l.lister.listings} {l.lister.listings === 1 ? 'listing' : 'listings'}</p>
            {answerWords(l.lister).length ? <p className="row" data-testid="answers">{answerWords(l.lister).map((w) => <span key={w} className="badge">{w}</span>)}</p> : null}
            {l.lister.bio ? <p>{l.lister.bio}</p> : null}
            {l.shop ? <p><Link href={`/shop/${l.shop}`}>See every item from {l.lister.business ?? l.lister.first}</Link></p> : null}
            {l.mine ? null : <BlockMember who="this lister" by={{ listing: l.slug }} />}
            <p className="small muted">Phone numbers and emails stay private. Messages go through Ajar.</p>
          </div>
        </div>
      </div>
      {live && !l.mine ? <RentBar target="rent" {...(sellOnly ? { price: money(l.sale?.price_cents, cur), per: 'to buy', label: 'Buy it' } : l.rent_mode === 'hourly' ? { price: money(l.price_hour_cents, cur), per: 'an hour', label: 'Choose a time' } : { price: money(l.price_day_cents, cur), per: `a ${dayWord(l.category_id)}`, label: l.category_id === 'stays' ? 'Choose nights' : 'Choose days' })} /> : null}
      <Suspense fallback={null}><Recos slug={l.slug} /></Suspense>
      {l.related.length ? <><h2>More {l.category.toLowerCase()} to rent</h2><ul className="cards">{l.related.map((c) => <ListingCard key={c.id} c={c} />)}</ul></> : null}
    </div>
  );
}

// The suggestions stream in after the listing itself (a nested Suspense, never a segment loading.tsx: the listing's
// existence is settled first, so a missing listing answers a real 404).
async function Recos({ slug }: { slug: string }) {
  const recos = await listingRecos(slug);
  return recos.length ? <><h2>Also consider</h2><ul className="cards" data-testid="recos">{recos.map((c) => <ListingCard key={c.id} c={c} />)}</ul></> : null;
}
