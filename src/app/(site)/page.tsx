import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { redirect } from 'next/navigation';
import { boot, collections, featuredHome, homeSlides, media, promoLive, search, setting, t } from '@/server/site';
import { JsonLd, ListingCard } from '@/features/site/parts';
import { ShopSection } from '@/features/shops/ShopCards';
import { pickShops } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { ForYou } from '@/features/home/ForYou';
import { day, money } from '@/lib/format';
import { biggestPlaces } from '@/lib/big-places';

export const generateMetadata = () => pageMeta(SITE, { title: 'Ajar: rent anything from people nearby', rawTitle: true, description: 'Rent tools, cameras, camping gear and party supplies from people near you in the Greater Toronto Area and Ontario, or earn by listing what you own.', path: '/' });

export default async function Home() {
  const [b, r, feat, slides, cols, promo, sr] = await Promise.all([boot(), search({ per: 8 }), featuredHome(), homeSlides(), collections(), promoLive(), readShops()]);
  const shops = pickShops(sr, {});
  // single-vendor store mode (YP-05, off unless an Admin names a shop): the home page opens that shop
  const only = setting(b, 'single_vendor_handle', '');
  if (/^[a-z0-9][a-z0-9-]{2,39}$/.test(only)) redirect(`/shop/${only}`);
  return (
    <>
      <JsonLd />
      <section className="hero"><div className="wrap hero-grid">
        <div>
          {/* the Ajar mark draws itself once (frame, lintel, then the letter); still under reduced motion */}
          <svg className="hero-mark" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true" focusable="false">
            <path pathLength={1} d="M22 14h20v5c5 3 8 8 8 15v10c0 5-4 8-9 8H23c-5 0-9-3-9-8V34c0-7 3-12 8-15z" fill="none" stroke="var(--ink)" strokeWidth="3.5" strokeLinejoin="round" />
            <path pathLength={1} d="M21 12.5h22" stroke="var(--amber)" strokeWidth="4" strokeLinecap="round" />
            <path pathLength={1} d="M38.5 38.5a7 7 0 1 1-14 0a7 7 0 1 1 14 0M38.5 31.5v14" fill="none" stroke="var(--amber)" strokeWidth="3.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h1>{t(b, 'home.h1', 'Rent anything from people nearby')}</h1>
          <p className="lead">{t(b, 'home.lead', 'A drill for Saturday, a tent for the long weekend, a projector for movie night. Borrow it from a neighbour for a fair price, then hand it back.')}</p>
          <form className="searchbar" action="/rent" method="get" role="search" aria-label="Search rentals">
            <input type="search" name="q" placeholder="What do you need?" aria-label="What do you need?" />
            <select name="place" aria-label="Pickup area" defaultValue=""><option value="">Anywhere</option>{b.places.filter((p) => p.gta).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <button className="btn btn--primary">Search rentals</button>
          </form>
          <p className="small muted" style={{ marginTop: 12 }}>Own things that sit unused? <Link href="/list-your-items">List your items and earn</Link>.</p>
        </div>
        <div className="door-scene" role="img" aria-label="A door opening onto things to rent: a tent, a drill and a camera">
          <svg viewBox="0 0 320 400" aria-hidden="true" focusable="false">
            <rect x="40" y="20" width="240" height="360" rx="10" fill="#F3ECDD" stroke="#12322B" strokeWidth="6" />
            <g className="ds-light"><polygon points="60,40 60,360 150,360 150,40" fill="#FBEBCB" /><polygon points="150,40 150,360 60,380 60,20" fill="#E8A33D" opacity=".35" /></g>
            <polygon className="ds-leaf" points="150,40 262,58 262,378 150,360" fill="#12322B" />
            <circle className="ds-knob" cx="170" cy="210" r="8" fill="#E8A33D" />
            <path d="M150 40v320" stroke="#12322B" strokeWidth="4" className="ds-edge" />
          </svg>
          <span className="ds-item ds-item--tent" style={{ ['--i' as string]: 0 }}><svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="#12322B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 40L24 8l20 32zM24 8v32M17 40l7-12 7 12" /></svg></span>
          <span className="ds-item ds-item--drill" style={{ ['--i' as string]: 1 }}><svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="#12322B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="12" width="28" height="12" rx="3" /><path d="M34 16h8M20 24l-3 16h8l2-16M10 24v6" /></svg></span>
          <span className="ds-item ds-item--camera" style={{ ['--i' as string]: 2 }}><svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="#12322B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="14" width="38" height="26" rx="5" /><circle cx="24" cy="27" r="8" /><path d="M16 14l3-6h10l3 6" /></svg></span>
        </div>
      </div></section>
      <div className="wrap">
        {promo ? <p className="note ok" data-testid="promo-live"><strong>{promo.label ?? 'Money off your rental'}: {promo.kind === 'flat' ? money(promo.value) : `${promo.value}%`} off{promo.kind === 'fee_percent' ? ' the service fee' : ''}</strong> with the code <strong>{promo.code}</strong>, until {day(promo.expires_at)}. Enter it on the rent form.</p> : null}
        {slides.length ? <section aria-label="Highlights" className="slides" data-testid="home-slides"><ul className="slide-row">{slides.slice(0, 6).map((x, i) => <li key={x.id} className="slide"><Link href={x.href}>
          {x.photo ? <img src={media(x.photo.key)} alt={x.photo.alt || x.title} width={640} height={360} loading={i ? 'lazy' : 'eager'} decoding="async" /> : null}
          <span className="slide-text"><b>{x.title}</b>{x.body ? <span>{x.body}</span> : null}</span></Link></li>)}</ul></section> : null}
        <ForYou />
        <h2>Browse by category</h2>
        <ul className="tiles">{b.categories.map((c) => <li key={c.id}><Link className="tile" href={`/rent/${c.id}`}><b>{c.name}</b><span>{c.examples}</span></Link></li>)}</ul>
        <p style={{ marginTop: 12 }}>Not sure it can be rented? <Link href="/catalogue">Look it up in the catalogue</Link>.</p>
        {feat.length ? <><h2>Featured rentals</h2><p className="small muted">Sponsored: listers pay to feature these.</p><ul className="cards" data-testid="featured-home">{feat.slice(0, 8).map((c) => <ListingCard key={c.id} c={c} />)}</ul></> : null}
        {cols.length ? <><h2>Collections</h2><ul className="chips">{cols.slice(0, 8).map((c) => <li key={c.slug}><Link href={`/collections/${c.slug}`}>{c.title}</Link></li>)}</ul><p><Link href="/collections">See every collection</Link></p></> : null}
        {r.rows.length ? <><h2>New on Ajar</h2><ul className="cards">{r.rows.map((c, i) => <ListingCard key={c.id} c={c} eager={i < 4} />)}</ul><p style={{ marginTop: 16 }}><Link className="btn btn--ghost ghost" href="/rent">Browse all rentals</Link></p></> : null}
        <ShopSection r={sr} title="Rental shops you can ask today" lead={<>{shops.length} rental shops in {new Set(shops.map((s) => s.place_id)).size} towns rent tools, party gear, bikes, sports gear and more.</>} shops={shops} max={6} all="/shops" />
        <h2>How renting works</h2>
        <ol className="steps">
          <li><b>Find it nearby</b>Search by what you need and where you are. Every listing shows the price per day and the pickup area.</li>
          <li><b>Send a rent request</b>Pick your days and say what it is for. Sending a request is free.</li>
          <li><b>The lister answers</b>They accept, decline or ask a question. Your phone and email stay private.</li>
          <li><b>Pick up, use, return</b>You sign the rental terms and pay on Ajar. Then you and the lister agree the pickup.</li>
        </ol>
        <p><Link href="/how-it-works">Read how Ajar works, step by step</Link></p>
        <h2>Earn from what you own</h2>
        <div className="card"><p>The ladder in the garage, the camera on the shelf, the folding tables in the basement. List them in a few minutes from your phone. You choose the price and say yes or no to every request.</p>
          <p className="row"><Link className="btn btn--primary amber" href="/list-your-items">List your items</Link><Link href="/trust-and-safety">How we keep both sides safe</Link></p></div>
        <h2>Popular areas</h2>
        <ul className="chips">{biggestPlaces(b.places, 12).map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>Rentals in {p.name}</Link></li>)}</ul>
      </div>
    </>
  );
}
