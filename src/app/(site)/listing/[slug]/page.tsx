import Link from 'next/link';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/seo/meta.ts';
import { product } from '@almash/kit/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { api } from '@/lib/db/repo';
import { CONDITIONS, STATUS_WORDS, day, money } from '@/lib/format';
import { media, type Card } from '@/server/site';
import { currentAccount } from '@/server/account';
import { Crumbs, JsonLd, ListingCard, Notice } from '@/features/site/parts';
import { Form } from '@/features/forms/Form';
import { sendRequest } from '@/server/actions/request';

// One page per listing, with Product markup and an offer (the price per day). The lister is shown by first name
// only; the pickup area is a municipality, never an address.
interface Listing extends Card { description: string; rules: string; min_days: number; available_from: string | null; updated_at: string; mine: boolean; deposit_cents: number;
  photos: Array<{ key: string; alt: string }>; lister: { first: string; since: string; verified: boolean; bio: string | null; business: string | null; listings: number }; booked: Array<{ from: string; to: string }>; related: Card[] }
type P = { params: Promise<{ slug: string }>; searchParams: Promise<{ new?: string }> };
const get = async (slug: string) => api<Listing | null>('listing_get', { slug, account_id: (await currentAccount())?.id ?? null });
const blurb = (l: Listing) => `Rent ${l.title} in ${l.place} for ${money(l.price_day_cents)} a day on Ajar. ${l.description}`.replace(/\s+/g, ' ').slice(0, 157).replace(/[\s,.;:]+\S*$/, '') + '.';
const fitTitle = (l: Listing) => { const t = `${l.title}: rent in ${l.place}`; return t.length <= 53 ? t : `${l.title.slice(0, 38).trim()}: rent in ${l.place}`.slice(0, 53); };

export async function generateMetadata({ params }: P) {
  const l = await get((await params).slug);
  if (!l) return {};
  return pageMeta(SITE, { title: fitTitle(l), description: blurb(l), path: `/listing/${l.slug}`, image: l.photo ? media(l.photo.key) : undefined, imageAlt: l.photo?.alt, noindex: l.status !== 'published' });
}
export default async function ListingPage({ params, searchParams }: P) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const l = await get(slug);
  if (!l) notFound();
  const live = l.status === 'published';
  const trail = [['Home', '/'], ['Browse rentals', '/rent'], [l.category, `/rent/${l.category_id}`], [l.place, `/rent/${l.category_id}/${l.place_id}`], [l.title]] as const;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={`/listing/${l.slug}`} nodes={[live ? product(SITE, { name: l.title, path: `/listing/${l.slug}`, description: l.description.slice(0, 500), images: l.photos.map((p) => media(p.key)), sku: l.id.slice(0, 8), priceCents: l.price_day_cents, currency: 'CAD', inStock: true }) : null]} />
      <Crumbs trail={trail} />
      {sp.new ? <Notice kind="ok">Your listing is live. Share the link, and watch your email for rent requests.</Notice> : null}
      {!live ? <Notice>Only you can see this page. Status: {STATUS_WORDS[l.status] ?? l.status}.</Notice> : null}
      <div className="lp">
        <div>
          <div className="gallery">{l.photos.map((p, i) => <img key={p.key} src={media(p.key)} alt={p.alt || `${l.title}, photo ${i + 1}`} width={i ? 300 : 900} height={i ? 300 : 675} loading={i ? 'lazy' : 'eager'} />)}</div>
          <h1 style={{ marginTop: 18 }}>{l.title}</h1>
          <p className="row"><span className="badge">{l.category}</span><span className="badge">{CONDITIONS[l.condition] ?? ''}</span><span className="badge">Pickup in {l.place}</span></p>
          <h2>About this item</h2>
          <p style={{ whiteSpace: 'pre-line' }}>{l.description}</p>
          {l.rules ? <><h2>Rules from the lister</h2><p style={{ whiteSpace: 'pre-line' }}>{l.rules}</p></> : null}
          <h2>The lister</h2>
          <div className="card">
            <p><strong>{l.lister.business ?? l.lister.first}</strong> {l.lister.verified ? <span className="badge ok">Email confirmed</span> : null}</p>
            <p className="muted small">On Ajar since {day(l.lister.since)} · {l.lister.listings} {l.lister.listings === 1 ? 'listing' : 'listings'}</p>
            {l.lister.bio ? <p>{l.lister.bio}</p> : null}
            <p className="small muted">Phone numbers and emails stay private. Messages go through Ajar.</p>
          </div>
        </div>
        <aside className="sticky" aria-label="Rent this item">
          <div className="card stack">
            <p className="price" style={{ fontSize: '1.5rem' }}>{money(l.price_day_cents)} <small>a day</small></p>
            {l.price_week_cents ? <p className="muted">{money(l.price_week_cents)} a week</p> : null}
            <dl className="kv"><dt>Shortest rental</dt><dd>{l.min_days} {l.min_days === 1 ? 'day' : 'days'}</dd>
              {l.available_from && l.available_from > today ? <><dt>Available from</dt><dd>{day(l.available_from)}</dd></> : null}
              {l.deposit_cents ? <><dt>Deposit hold</dt><dd>{money(l.deposit_cents)}</dd></> : null}</dl>
            {l.booked.length ? <p className="small muted">Already booked: {l.booked.map((b) => `${day(b.from)} to ${day(b.to)}`).join('; ')}</p> : null}
            {l.mine ? <Link className="btn ghost" href={`/account/listings/${l.id}`}>Edit my listing</Link> : live ? (
              <Form action={sendRequest} submit="Send rent request" busyText="Sending" testId="request-form">
                <input type="hidden" name="slug" value={l.slug} />
                <div className="grid2">
                  <label className="field"><span>First day</span><input type="date" name="start" min={today} required /></label>
                  <label className="field"><span>Last day</span><input type="date" name="end" min={today} required /></label>
                </div>
                <label className="field"><span>Message to the lister</span><textarea name="message" maxLength={2000} placeholder="What do you need it for?" /><small>Phone numbers and emails are hidden. Nothing is charged for sending a request.</small></label>
              </Form>
            ) : null}
          </div>
        </aside>
      </div>
      {l.related.length ? <><h2>More {l.category.toLowerCase()} to rent</h2><ul className="cards">{l.related.map((c) => <ListingCard key={c.id} c={c} />)}</ul></> : null}
    </div>
  );
}
