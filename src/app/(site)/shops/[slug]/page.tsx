import Link from 'next/link';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import type { Node } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { count, day, rentalsOf } from '@/lib/format';
import { drawn } from '@/server/feed';
import { reach } from '@/server/item';
import { boot, setting } from '@/server/site';
import { AreaMap } from '@/features/item/AreaMap';
import { askShopAbout } from '@/features/item/facts';
import { itemsPage, readShops, readStock } from '@/server/shops';
import { kindLabel, kindsOf, listWords, pickShops, shopIndexable, whereOf, type Shop, type ShopsRead } from '@/features/shops/match';
import { ASK } from '@/features/item/words';
import { FeedCard } from '@/features/feed/FeedCard';
import { ShopsCredit } from '@/features/shops/ShopCards';
import { countText, stockCard, withItems } from '@/features/shops/stock';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { fitDescription, fitTitle } from '@/features/seo/copy';
import { Form } from '@/features/forms/Form';
import { Turnstile } from '@/features/forms/Turnstile';
import { foundPages } from '@/server/found';
import { shopNote } from '@/server/actions/wanted';

// One rental shop from open data. Only what the open data holds is on the page; the shop is told nothing by it. A shop
// that is hidden, asked to be removed or belongs to another site of ours is a 404.
type P = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const PER = 48;
const load = cache(async (slug: string) => { const r = await readShops(); const s = r.shops.find((x) => x.slug === slug); return s ? { r, s } : null; });
const lower = (w: string[]) => listWords(w).toLowerCase();
// two branches of a chain stand apart by their part of town
const twins = (r: ShopsRead, s: Shop) => r.shops.filter((x) => x.name.toLowerCase() === s.name.toLowerCase() && x.place_id === s.place_id).length > 1;
export async function generateMetadata({ params, searchParams }: P) {
  const d = await load((await params).slug);
  if (!d) return {};
  const { r, s } = d, where = twins(r, s) ? whereOf(s) : s.place;
  return pageMeta(SITE, { title: fitTitle(s.name.toLowerCase().includes('rent') ? `${s.name}, ${where}` : `${s.name} rentals, ${where}`), description: fitDescription(`${s.name} in ${whereOf(s)} rents ${lower(kindsOf(r, s))}.`, [s.stock ? `${s.stock} items to look through.` : '', 'Ask for an item for free on Ajar.', s.phone ? 'See the phone number.' : '', s.website ? 'See the website.' : '', 'Compare rental shops nearby.'].filter(Boolean)), path: `/shops/${s.slug}`, noindex: (!shopIndexable(r, s) && !(await foundPages.has(`/shops/${s.slug}`))) || Object.keys(await searchParams).length > 0 });
}
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'Website'; } };
export default async function ShopPage({ params, searchParams }: P) {
  const d = await load((await params).slug);
  if (!d) notFound();
  const { r, s } = d, path = `/shops/${s.slug}`, sp = await searchParams, ip = itemsPage(sp.items), want = typeof sp.category === 'string' && /^[a-z-]{2,40}$/.test(sp.category) ? sp.category : undefined;
  const [b, stock] = await Promise.all([boot(), readStock({ shop: s.slug, category: want, page: ip, per: PER })]), pages = Math.ceil(stock.total / PER), at = want ? `${path}?category=${want}` : path;
  const { site, tel, phone } = reach(s), cat = b.categories.find((c) => c.id === s.items[0]!.category_id), catName = (id: string) => b.categories.find((c) => c.id === id)?.name ?? 'Other items';
  // what the shop is known for, each its own card with its Ask page: all there is until its website was read
  const kinds = s.items.map((i) => drawn({ src: 'shop', id: i.id, title: kindLabel(r, i.tag), category_id: i.category_id, tag: i.tag, price: null, unit: null, currency: 'CAD', photo: null, photo_alt: null, photo_from: null, place: s.place, region: null, km: null, by: null, by_url: null, url: `/ask/${i.id}`, external: false, rating: null, reviews: 0 }));
  const rows = stock.rows.map((x) => drawn({ ...stockCard(x), by: null })), cats = stock.cats ?? [];
  const trail = [['Home', '/'], ['Rental shops', '/shops'], [s.place, `/in/${s.place_id}`], [s.name]] as const;
  // shops of the same kinds, the nearest first
  const mine = new Set(s.items.map((i) => i.tag));
  const near = pickShops(r, { near: s.lat !== null && s.lng !== null ? { lat: Number(s.lat), lng: Number(s.lng) } : null, place: s.lat === null ? s.place_id : undefined }).filter((x) => x.slug !== s.slug && x.items.some((i) => mine.has(i.tag))).slice(0, 8);
  const priced = stock.rows.some((x) => x.day ?? x.weekend ?? x.week ?? x.flat);
  const facts: Array<[string, React.ReactNode]> = [['Where', whereOf(s)], ['Rents', listWords(kindsOf(r, s))], ...(stock.total && !want ? [['Items here', count(stock.total)] as [string, React.ReactNode]] : []), ...(tel ? [['Phone', <a key="t" href={`tel:${tel}`}>{phone}</a>] as [string, React.ReactNode]] : []),
    ...(site ? [['Website', <a key="w" href={site} rel="nofollow noopener" target="_blank">{hostOf(site)}</a>] as [string, React.ReactNode]] : []), ...(stock.read_at ? [['Prices read on', day(stock.read_at)] as [string, React.ReactNode]] : [])];
  const node: Node = { '@type': 'LocalBusiness', '@id': `${SITE.origin}${path}#shop`, name: s.name, address: { '@type': 'PostalAddress', addressLocality: s.place, addressCountry: 'CA' }, ...(tel ? { telephone: tel } : {}), ...(s.website ? { url: s.website } : { url: `${SITE.origin}${path}` }),
    ...(s.lat !== null && s.lng !== null ? { geo: { '@type': 'GeoCoordinates', latitude: Number(s.lat), longitude: Number(s.lng) } } : {}) };
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={path} nodes={[node]} />
      <Crumbs trail={trail} />
      <div className="sp-top">
        <div><h1>{s.name}</h1>
          <p className="muted"><Link href={`/in/${s.place_id}`}>{whereOf(s)}</Link>. {listWords(kindsOf(r, s))}.</p>
          {s.joined ? <p className="small">This shop is on Ajar and answers requests here.</p> : <p className="small muted" data-testid="not-joined">{ASK.closed(s.name)}{site || tel ? ' Contact it directly, or open an item and let our team ask for you.' : ' Open an item and let our team ask for you.'}</p>}
          {s.joined ? null : <p className="small" data-testid="claim-this">Is it yours? <Link className="btn btn--ghost btn--sm ghost sm" href={`/claim?shop=${s.slug}`} rel="nofollow">Claim this business</Link></p>}</div>
        {site || tel ? <div className="sp-reach">
          {site ? <a className="btn btn--primary" href={site} rel="nofollow noopener" target="_blank">{hostOf(site)}</a> : null}
          {tel ? <a className={`btn ${site ? 'btn--ghost ghost' : 'btn--primary'}`} href={`tel:${tel}`}>Call {phone}</a> : null}</div> : null}
      </div>
      {rows.length ? <section aria-labelledby="stock-h" data-testid="shop-stock"><h2 id="stock-h" className="sr-only">What {s.name} rents</h2>
        {cats.length > 1 ? <ul className="chips" aria-label="Categories"><li><Link href={path} aria-current={want ? undefined : 'page'} prefetch={false}>All</Link></li>{cats.map((c) => <li key={c.id}><Link href={`${path}?category=${c.id}`} rel="nofollow" aria-current={want === c.id ? 'page' : undefined} prefetch={false}>{catName(c.id)} ({count(c.n)})</Link></li>)}</ul> : null}
        <p className="small muted" data-testid="stock-note">{countText(stock)}{pages > 1 ? `, page ${ip} of ${pages}` : ''}. Prices are the shop&rsquo;s own, read from its website{stock.read_at ? ` on ${day(stock.read_at)}` : ''}. The shop confirms them.</p>
        <ul className="fgrid">{rows.map((x, i) => <FeedCard key={x.id} r={x} eager={i < 4} />)}</ul>
        {pages > 1 ? <nav className="pager" aria-label="Pages of items">{ip > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={withItems(at, ip - 1)} rel="prev">Previous items</Link> : null}{ip < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={withItems(at, ip + 1)} rel="next">More items</Link> : null}</nav> : null}</section> : null}
      <section aria-labelledby="kinds-h"><h2 id="kinds-h">{rows.length ? 'Ask for something else' : `What ${s.name} rents`}</h2>
        {rows.length ? <ul className="chips" data-testid="shop-asks">{kinds.map((k) => <li key={k.id}><Link href={k.url} rel="nofollow">{k.title}</Link></li>)}</ul> : <ul className="fgrid" data-testid="shop-asks">{kinds.map((k) => <FeedCard key={k.id} r={k} />)}</ul>}</section>
      <section className="lp-sec sp-facts" aria-labelledby="facts-h"><h2 id="facts-h">About {s.name}</h2>
        <div className="sp-two"><div><table className="spec" data-testid="shop-facts"><tbody>{facts.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table>
          <p className="note" data-testid="ask-about">{askShopAbout({ price: priced })}</p></div>
          {s.lat !== null && s.lng !== null ? <AreaMap exact lat={Number(s.lat)} lng={Number(s.lng)} z={14} tiles={setting(b, 'map_tiles_url', '')} label={`Map of ${s.name} in ${whereOf(s)}`} /> : null}</div></section>
      {near.length ? <section aria-labelledby="near-h"><h2 id="near-h">Similar shops nearby</h2><ul className="chips" data-testid="shops-near">{near.map((x) => <li key={x.slug}><Link href={`/shops/${x.slug}`}>{x.name}, {x.place}</Link></li>)}</ul></section> : null}
      {cat ? <p className="row"><Link href={`/rent/${cat.id}/${s.place_id}`}>{rentalsOf(cat)} in {s.place}</Link><Link href={`/in/${s.place_id}`}>Everything in {s.place}</Link></p> : null}
      <details id="claim" className="card shop-claim" data-form="shop-note" data-start={JSON.stringify({ slug: s.slug, joined: s.joined })}><summary><h2>Is this your shop? Claim it, or report a problem</h2></summary>
        {s.joined ? null : <p>Claiming is free. You then get requests and answer them on Ajar. <Link href={`/claim?shop=${s.slug}`} rel="nofollow">Claim {s.name}</Link></p>}
        <p>If you do not want your photos or your shop here, or something is wrong, tell us:</p>
        <Form action={shopNote} submit="Send to our team" testId="shop-note" capture="shop_claim">
          <input type="hidden" name="slug" value={s.slug} />
          <div className="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
          <label className="field"><span>What can we do?</span><select name="kind" required defaultValue=""><option value="" disabled>Choose</option><option value="photos">Remove my photos, keep the shop</option><option value="remove">Remove this shop from Ajar</option><option value="fix">Something here is wrong</option></select></label>
          <div className="grid2"><label className="field"><span>Your name</span><input type="text" name="name" autoComplete="name" minLength={2} maxLength={80} required /></label>
            <label className="field"><span>Your email</span><input type="email" name="email" autoComplete="email" maxLength={200} required /><small>We answer you here and use it for nothing else.</small></label></div>
          <label className="field"><span>Anything we should know (optional)</span><textarea name="message" maxLength={2000} /></label>
          <Turnstile />
        </Form>
      </details>
      <ShopsCredit />
    </div>
  );
}
