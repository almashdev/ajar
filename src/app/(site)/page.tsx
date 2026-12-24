import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { redirect } from 'next/navigation';
import { boot, collections, featuredHome, homeSlides, media, search, setting } from '@/server/site';
import { JsonLd, ListingCard } from '@/features/site/parts';
import { ForYou } from '@/features/home/ForYou';
import { Hero } from '@/features/home/Hero';
import { HowSteps } from '@/features/home/HowSteps';
import { EarnCalc } from '@/features/home/EarnCalc';
import { CategoryTiles } from '@/features/site/CategoryTiles';
import { earnItems } from '@/server/earn';
import { biggestPlaces } from '@/lib/big-places';

export const generateMetadata = () => pageMeta(SITE, { title: 'Ajar: rent anything from people nearby', rawTitle: true, description: 'Rent tools, cameras, camping gear and party supplies from people near you in the Greater Toronto Area, or earn by listing what you own.', path: '/' });

export default async function Home() {
  const [b, r, feat, slides, cols, earn] = await Promise.all([boot(), search({ per: 8 }), featuredHome(), homeSlides(), collections(), earnItems()]);
  // single-vendor store mode (YP-05, off unless an Admin names a shop): the home page opens that shop
  const only = setting(b, 'single_vendor_handle', '');
  if (/^[a-z0-9][a-z0-9-]{2,39}$/.test(only)) redirect(`/shop/${only}`);
  return (
    <>
      <JsonLd />
      <Hero b={b} />
      <div className="wrap">
        {slides.length ? <section aria-label="Highlights" className="slides" data-testid="home-slides"><ul className="slide-row">{slides.slice(0, 6).map((x, i) => <li key={x.id} className="slide"><Link href={x.href}>
          {x.photo ? <img src={media(x.photo.key)} alt={x.photo.alt || x.title} width={640} height={360} loading={i ? 'lazy' : 'eager'} decoding="async" /> : null}
          <span className="slide-text"><b>{x.title}</b>{x.body ? <span>{x.body}</span> : null}</span></Link></li>)}</ul></section> : null}
        <ForYou />
        <h2>Browse by category</h2>
        <CategoryTiles categories={b.categories} />
        {feat.length ? <><h2>Featured rentals</h2><p className="small muted">Sponsored: listers pay to feature these.</p><ul className="cards" data-testid="featured-home">{feat.slice(0, 8).map((c) => <ListingCard key={c.id} c={c} />)}</ul></> : null}
        {cols.length ? <><h2>Collections</h2><ul className="chips">{cols.slice(0, 8).map((c) => <li key={c.slug}><Link href={`/collections/${c.slug}`}>{c.title}</Link></li>)}</ul><p><Link href="/collections">See every collection</Link></p></> : null}
        {r.rows.length ? <><h2>New on Ajar</h2><ul className="cards">{r.rows.map((c, i) => <ListingCard key={c.id} c={c} eager={i < 4} />)}</ul><p style={{ marginTop: 16 }}><Link className="btn btn--ghost ghost" href="/rent">Browse all rentals</Link></p></> : null}
        <h2>How renting works</h2>
        <HowSteps />
        <p><Link href="/how-it-works">Read how Ajar works, step by step</Link></p>
        <section className="band" aria-labelledby="earn-h"><h2 id="earn-h">Earn from what you own</h2>
          <p>The ladder in the garage, the camera on the shelf, the folding tables in the basement. You choose the price and say yes or no to every request.</p>
          <EarnCalc items={earn} /><p className="small"><Link href="/list-your-items">How listing works</Link> · <Link href="/trust-and-safety">How we keep both sides safe</Link></p></section>
        <h2>Popular areas</h2>
        <ul className="chips">{biggestPlaces(b.places, 12).map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>Rentals in {p.name}</Link></li>)}</ul>
      </div>
    </>
  );
}
