import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { redirect } from 'next/navigation';
import { boot, collections, featuredHome, homeSlides, promoLive, setting, t } from '@/server/site';
import { JsonLd } from '@/features/site/parts';
import { allTowns, countIn } from '@/features/shops/match';
import { readShops } from '@/server/shops';
import { PickRow } from '@/features/pick/PickRow';
import { whereNow } from '@/server/feed';
import { ForYou } from '@/features/home/ForYou';
import { Feed } from '@/features/feed/Feed';
import { filtered, readQuery, type SP } from '@/features/feed/query';
import { day, money, plural } from '@/lib/format';
import { biggestPlaces } from '@/lib/big-places';

// The home page is the marketplace itself (owner, Dec 25): search, categories and the items, nearest first. What Admin plans for
// it (slides, a promo code) is one slim line above; how renting works and what an item can earn have their own pages.
export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }) {
  const q = readQuery(await searchParams);
  return pageMeta(SITE, { title: 'Ajar: rent anything from people nearby', rawTitle: true, description: 'Rent tools, cameras, camping gear and party supplies from people near you in the Greater Toronto Area and Ontario, or earn by listing what you own.', path: '/', noindex: !!q.q || !!q.place || filtered(q) });
}
export default async function Home({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, b, feat, slides, cols, promo, sr] = await Promise.all([searchParams, boot(), featuredHome(), homeSlides(), collections(), promoLive(), readShops()]);
  // single-vendor store mode (YP-05, off unless an Admin names a shop): the home page opens that shop
  const only = setting(b, 'single_vendor_handle', '');
  if (/^[a-z0-9][a-z0-9-]{2,39}$/.test(only)) redirect(`/shop/${only}`);
  // the biggest towns outside the places where members list
  const away = allTowns(sr, []).sort((x, y) => countIn(sr, y.id) - countIn(sr, x.id)).slice(0, 12);
  return (
    <div className="wrap wrap--feed">
      <JsonLd />
      <Feed base="/" boot={b} sr={sr} q={readQuery(sp)} h1={t(b, 'home.h1', 'Rent anything from people nearby')} paid={feat}
        pills={<><PickRow here={await whereNow(sr, b, readQuery(sp).place)} />{promo || slides.length ? <ul className="feed-strip" aria-label="Highlights" data-testid={slides.length ? 'home-slides' : undefined}>
          {promo ? <li data-testid="promo-live"><strong>{promo.label ?? 'Money off your rental'}: {promo.kind === 'flat' ? money(promo.value) : `${promo.value}%`} off{promo.kind === 'fee_percent' ? ' the service fee' : ''}</strong> with the code <strong>{promo.code}</strong>, until {day(promo.expires_at)}</li> : null}
          {slides.slice(0, 6).map((x) => <li key={x.id}><Link href={x.href}><b>{x.title}</b>{x.body ? <span> {x.body}</span> : null}</Link></li>)}</ul> : null}</>}>
        <ForYou />
        {cols.length ? <><h2>Collections</h2><ul className="chips">{cols.slice(0, 8).map((c) => <li key={c.slug}><Link href={`/collections/${c.slug}`}>{c.title}</Link></li>)}<li><Link href="/collections">Every collection</Link></li></ul></> : null}
        <h2>Popular areas</h2>
        <ul className="chips">{biggestPlaces(b.places, 12).map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>Rentals in {p.name}</Link></li>)}
          {away.map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>{p.name}<span className="sr-only">: {plural(countIn(sr, p.id), 'rental shop')}</span></Link></li>)}<li><Link href="/shops/towns">Every province and town</Link></li></ul>
      </Feed>
    </div>
  );
}
