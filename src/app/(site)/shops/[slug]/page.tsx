import Link from 'next/link';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import type { Node } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { rentalsOf, toE164 } from '@/lib/format';
import { boot } from '@/server/site';
import { itemsPage, readShops, readStock } from '@/server/shops';
import { kindLabel, kindsOf, listWords, pickShops, shopIndexable, whereOf, type Shop, type ShopsRead } from '@/features/shops/match';
import { ShopCards, ShopsCredit } from '@/features/shops/ShopCards';
import { StockCard, StockNote } from '@/features/shops/StockList';
import { countText, withItems } from '@/features/shops/stock';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { fitDescription, fitTitle } from '@/features/seo/copy';
import { Form } from '@/features/forms/Form';
import { Turnstile } from '@/features/forms/Turnstile';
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
  return pageMeta(SITE, { title: fitTitle(s.name.toLowerCase().includes('rent') ? `${s.name}, ${where}` : `${s.name} rentals, ${where}`), description: fitDescription(`${s.name} in ${whereOf(s)} rents ${lower(kindsOf(r, s))}.`, [s.stock ? `${s.stock} items to look through.` : '', 'Ask for an item for free on Ajar.', s.phone ? 'See the phone number.' : '', s.website ? 'See the website.' : '', 'Compare rental shops nearby.'].filter(Boolean)), path: `/shops/${s.slug}`, noindex: !shopIndexable(r, s) || Object.keys(await searchParams).length > 0 });
}
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'Website'; } };
export default async function ShopPage({ params, searchParams }: P) {
  const d = await load((await params).slug);
  if (!d) notFound();
  const { r, s } = d, path = `/shops/${s.slug}`, sp = await searchParams, ip = itemsPage(sp.items);
  const [b, stock] = await Promise.all([boot(), readStock({ shop: s.slug, page: ip, per: PER })]), pages = Math.ceil(stock.total / PER);
  const groups = [...new Set(stock.rows.map((x) => x.category_id))].map((id) => ({ id, name: b.categories.find((c) => c.id === id)?.name ?? 'Other items', n: stock.cats?.find((c) => c.id === id)?.n ?? 0, rows: stock.rows.filter((x) => x.category_id === id) }));
  const tel = toE164(s.phone?.split(/[;,/]/)[0]);
  const cat = b.categories.find((c) => c.id === s.items[0]!.category_id);
  const trail = [['Home', '/'], ['Rental shops', '/shops'], [s.place, `/in/${s.place_id}`], [s.name]] as const;
  // shops of the same kinds, the nearest first
  const mine = new Set(s.items.map((i) => i.tag));
  const near = pickShops(r, { near: s.lat !== null && s.lng !== null ? { lat: Number(s.lat), lng: Number(s.lng) } : null, place: s.lat === null ? s.place_id : undefined })
    .filter((x) => x.slug !== s.slug && x.items.some((i) => mine.has(i.tag))).map((x) => ({ ...x, ask: x.items.find((i) => mine.has(i.tag))! })).slice(0, 8);
  const node: Node = { '@type': 'LocalBusiness', '@id': `${SITE.origin}${path}#shop`, name: s.name, address: { '@type': 'PostalAddress', addressLocality: s.place, addressCountry: 'CA' }, ...(tel ? { telephone: tel } : {}), ...(s.website ? { url: s.website } : { url: `${SITE.origin}${path}` }),
    ...(s.lat !== null && s.lng !== null ? { geo: { '@type': 'GeoCoordinates', latitude: Number(s.lat), longitude: Number(s.lng) } } : {}) };
  return (
    <div className="wrap">
      <JsonLd trail={trail} path={path} nodes={[node]} />
      <Crumbs trail={trail} />
      <h1>{s.name}</h1>
      <p className="muted">Rental shop in {whereOf(s)}. Rents {lower(kindsOf(r, s))}.</p>
      <div className="lp">
        <div>
          {s.joined ? <p className="note ok">This shop is on Ajar and answers requests here.</p> : <p className="note" data-testid="not-joined">This shop has not joined Ajar yet, so an answer is not certain. Ask anyway: our team sees every request and helps you find one.</p>}
          {stock.rows.length ? <section aria-labelledby="stock-h" data-testid="shop-stock"><h2 id="stock-h">What {s.name} rents</h2>
            <p className="small muted">{countText(stock)}{pages > 1 ? `, page ${ip} of ${pages}` : ''}</p><StockNote />
            {groups.map((g) => <div key={g.id}><h3>{g.name} ({g.n})</h3><ul className="shop-cards">{g.rows.map((x) => <StockCard key={x.id} x={x} own />)}</ul></div>)}
            {pages > 1 ? <nav className="pager" aria-label="Pages of items">{ip > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={withItems(path, ip - 1)} rel="prev">Previous items</Link> : null}{ip < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={withItems(path, ip + 1)} rel="next">More items</Link> : null}</nav> : null}</section> : null}
          <h2>{stock.rows.length ? 'Ask about something else' : 'Ask for an item'}</h2>
          <ul className="shop-asks" data-testid="shop-asks">{s.items.map((i) => <li key={i.id}><span><b>{kindLabel(r, i.tag)}</b><span className="small muted">{b.categories.find((c) => c.id === i.category_id)?.name}</span></span><Link className="btn btn--primary btn--sm sm" href={`/ask/${i.id}`} rel="nofollow" aria-label={`Ask about ${kindLabel(r, i.tag).toLowerCase()}`}>Ask</Link></li>)}</ul>
        </div>
        <aside className="card" aria-labelledby="reach-h">
          <h2 id="reach-h" style={{ marginTop: 0 }}>Reach the shop</h2>
          <dl className="kv links">
            <dt>Town</dt><dd><Link href={`/in/${s.place_id}`}>{s.place}</Link></dd>
            {s.area ? <><dt>Area</dt><dd>{s.area}</dd></> : null}
            {s.phone ? <><dt>Phone</dt><dd>{tel ? <a href={`tel:${tel}`}>{s.phone}</a> : s.phone}</dd></> : null}
            {s.website ? <><dt>Website</dt><dd><a href={s.website} rel="nofollow noopener" target="_blank" style={{ overflowWrap: 'anywhere' }}>{hostOf(s.website)}</a></dd></> : null}
          </dl>
          {!s.phone && !s.website ? <p className="small muted">Open data gives no phone or website for this shop. Ask through Ajar and our team looks into it.</p> : null}
        </aside>
      </div>
      {near.length ? <section aria-labelledby="near-h"><h2 id="near-h">Similar shops, the nearest first</h2><ShopCards r={r} shops={near} first={8} testId="shops-near" /></section> : null}
      {cat ? <p className="row"><Link href={`/rent/${cat.id}/${s.place_id}`}>{rentalsOf(cat)} in {s.place}</Link><Link href={`/shops?place=${s.place_id}`}>Every rental shop in {s.place}</Link></p> : null}
      <details className="card shop-claim" data-form="shop-note" data-start={JSON.stringify({ slug: s.slug, joined: s.joined })}><summary><h2>Is this your business? Claim it, fix it or have it removed</h2></summary>
        <p>Claiming is free. You then get requests and answer them on Ajar. If you do not want to be here, we take the shop off.</p>
        <Form action={shopNote} submit="Send to our team" testId="shop-note">
          <input type="hidden" name="slug" value={s.slug} />
          <div className="hp" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label></div>
          <label className="field"><span>What can we do?</span><select name="kind" required defaultValue=""><option value="" disabled>Choose</option>{s.joined ? null : <option value="claim">This is my business: I want to claim it</option>}<option value="remove">Remove this shop from Ajar</option><option value="fix">Something here is wrong</option></select></label>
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
