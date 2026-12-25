import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { redirect } from 'next/navigation';
import { boot, collections, featuredHome, homeSlides, media, promoLive, search, setting } from '@/server/site';
import { JsonLd, ListingCard } from '@/features/site/parts';
import { ShopSection } from '@/features/shops/ShopCards';
import { allTowns, countIn, pickShops } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { SupplySection } from '@/features/supply/SupplyCards';
import { supplyItems } from '@/server/supply';
import { ForYou } from '@/features/home/ForYou';
import { CarRow, carsFor } from '@/features/cars/CarCards';
import { count, day, money, plural } from '@/lib/format';
import { Hero } from '@/features/home/Hero';
import { HowSteps } from '@/features/home/HowSteps';
import { EarnCalc } from '@/features/home/EarnCalc';
import { CategoryTiles } from '@/features/site/CategoryTiles';
import { earnItems } from '@/server/earn';
import { biggestPlaces } from '@/lib/big-places';

export const generateMetadata = () => pageMeta(SITE, { title: 'Ajar: rent anything from people nearby', rawTitle: true, description: 'Rent tools, cameras, camping gear and party supplies from people near you in the Greater Toronto Area and Ontario, or earn by listing what you own.', path: '/' });

export default async function Home() {
  const [b, r, feat, slides, cols, promo, sr, earn, stays] = await Promise.all([boot(), search({ per: 8 }), featuredHome(), homeSlides(), collections(), promoLive(), readShops(), earnItems(), supplyItems({ per: 8 })]);
  const cars = await carsFor({}), shops = pickShops(sr, {});
  // the biggest towns outside the places where members list
  const away = allTowns(sr, []).sort((x, y) => countIn(sr, y.id) - countIn(sr, x.id)).slice(0, 12);
  // single-vendor store mode (YP-05, off unless an Admin names a shop): the home page opens that shop
  const only = setting(b, 'single_vendor_handle', '');
  if (/^[a-z0-9][a-z0-9-]{2,39}$/.test(only)) redirect(`/shop/${only}`);
  return (
    <>
      <JsonLd />
      <Hero b={b} />
      <div className="wrap">
        {promo ? <p className="note ok" data-testid="promo-live"><strong>{promo.label ?? 'Money off your rental'}: {promo.kind === 'flat' ? money(promo.value) : `${promo.value}%`} off{promo.kind === 'fee_percent' ? ' the service fee' : ''}</strong> with the code <strong>{promo.code}</strong>, until {day(promo.expires_at)}. Enter it on the rent form.</p> : null}
        {slides.length ? <section aria-label="Highlights" className="slides" data-testid="home-slides"><ul className="slide-row">{slides.slice(0, 6).map((x, i) => <li key={x.id} className="slide"><Link href={x.href}>
          {x.photo ? <img src={media(x.photo.key)} alt={x.photo.alt || x.title} width={640} height={360} loading={i ? 'lazy' : 'eager'} decoding="async" /> : null}
          <span className="slide-text"><b>{x.title}</b>{x.body ? <span>{x.body}</span> : null}</span></Link></li>)}</ul></section> : null}
        <ForYou />
        <h2>Browse by category</h2>
        <CategoryTiles categories={b.categories} />
        <p style={{ marginTop: 12 }}>Not sure it can be rented? <Link href="/catalogue">Look it up in the catalogue</Link>.</p>
        {feat.length ? <><h2>Featured rentals</h2><p className="small muted">Sponsored: listers pay to feature these.</p><ul className="cards" data-testid="featured-home">{feat.slice(0, 8).map((c) => <ListingCard key={c.id} c={c} />)}</ul></> : null}
        {cols.length ? <><h2>Collections</h2><ul className="chips">{cols.slice(0, 8).map((c) => <li key={c.slug}><Link href={`/collections/${c.slug}`}>{c.title}</Link></li>)}</ul><p><Link href="/collections">See every collection</Link></p></> : null}
        {r.rows.length ? <><h2>New on Ajar</h2><ul className="cards">{r.rows.map((c, i) => <ListingCard key={c.id} c={c} eager={i < 4} />)}</ul><p style={{ marginTop: 16 }}><Link className="btn btn--ghost ghost" href="/rent">Browse all rentals</Link></p></> : null}
        <CarRow cars={cars} title={`Cars for rent: ${cars.length} to choose from`} />
        <SupplySection r={stays} title="Stays, boats, jet skis and chauffeurs" />
        <ShopSection r={sr} title="Rental shops you can ask today" lead={<>{count(shops.length)} rental shops in {new Set(shops.map((s) => s.place_id)).size} towns rent tools, party gear, bikes, sports gear and more.</>} shops={shops} first={8} max={8} all="/shops" />
        <h2>How renting works</h2>
        <HowSteps />
        <p><Link href="/how-it-works">Read how Ajar works, step by step</Link></p>
        <section className="band" aria-labelledby="earn-h"><h2 id="earn-h">Earn from what you own</h2>
          <p>The ladder in the garage, the camera on the shelf, the folding tables in the basement. You choose the price and say yes or no to every request.</p>
          <EarnCalc items={earn} /><p className="small"><Link href="/list-your-items">How listing works</Link> · <Link href="/trust-and-safety">How we keep both sides safe</Link></p></section>
        <h2>Popular areas</h2>
        <ul className="chips">{biggestPlaces(b.places, 12).map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>Rentals in {p.name}</Link></li>)}</ul>
        {away.length ? <><h3>Rental shops across Canada</h3><ul className="chips">{away.map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>{p.name}<span className="sr-only">: {plural(countIn(sr, p.id), 'rental shop')}</span></Link></li>)}<li><Link href="/shops">Every province and town</Link></li></ul></> : null}
      </div>
    </>
  );
}
