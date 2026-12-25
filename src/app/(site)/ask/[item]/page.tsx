import Link from 'next/link';
import { notFound } from 'next/navigation';
import { SitePhotos } from '@/features/item/SitePhotos';
import { ASK, awayText, exampleNote, HOW_JOINED, HOW_TEAM, priceRows, rates, readOn, sentWords } from '@/features/item/words';
import { FeedCard } from '@/features/feed/FeedCard';
import type { FeedRow } from '@/features/feed/types';
import { AreaMap } from '@/features/item/AreaMap';
import { AskDates } from '@/features/item/AskDates';
import { askShopAbout } from '@/features/item/facts';
import { RentBar } from '@/features/rentals/RentBar';
import { ShareLink } from '@/features/item/ShareLink';
import { day } from '@/lib/format';
import { Form } from '@/features/forms/Form';
import { DropDraft, KeepDraft } from '@/features/forms/KeepDraft';
import { comingWeekend, whereOf } from '@/features/shops/match';
import { Crumbs } from '@/features/site/parts';
import { todayIso } from '@/lib/dates';
import { currentAccount } from '@/server/account';
import { askItem } from '@/server/actions/sourcing';
import { whereNow } from '@/server/feed';
import { aroundItem, kmTo, readItem } from '@/server/item';
import { boot, setting } from '@/server/site';

// One item of a rental shop, laid out as an item of a marketplace: picture, price, where, the shop, and more like it. The
// shop's own website or phone comes first when the shop has not joined; our team asks for a renter who prefers that. What a guest
// typed waits in the browser while they sign in. Not for search engines: the shop's page is.
type P = { params: Promise<{ item: string }>; searchParams: Promise<{ sent?: string }> };
export async function generateMetadata({ params }: P) {
  const d = await readItem((await params).item);
  return { title: `${d ? `${d.title}, ${d.x.place}` : 'Item'} | Ajar`, robots: { index: false, follow: true } };
}
export const dynamic = 'force-dynamic';
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'Website'; } };
const Grid = ({ id, title, rows, more }: { id: string; title: string; rows: FeedRow[]; more?: { href: string; label: string } }) => (rows.length ? (
  <section aria-labelledby={id} className="ip-more"><div className="ip-head"><h2 id={id}>{title}</h2>{more ? <Link href={more.href}>{more.label}</Link> : null}</div><ul className="fgrid" data-testid={id}>{rows.map((r) => <FeedCard key={`${r.src}:${r.id}`} r={r} />)}</ul></section>) : null);

export default async function ItemPage({ params, searchParams }: P) {
  const [{ item }, sp] = await Promise.all([params, searchParams]), d = await readItem(item);
  if (!d) notFound();
  const { x, r, shop, title, picture, site, tel, phone } = d, [me, b, { own, similar }] = await Promise.all([currentAccount(), boot(), aroundItem(d)]);
  const here = await whereNow(r, b), km = kmTo(d, here);
  const { main } = rates(x), rows = priceRows(x), known = Boolean(main[1]), days = comingWeekend(todayIso()), [sentHead, sentText] = sentWords(x);
  const grids = <><Grid id="own-items" title={`More from ${x.business}`} rows={own} more={{ href: `/shops/${x.slug}`, label: 'See all' }} /><Grid id="similar-items" title="Similar items nearby" rows={similar} more={{ href: `/rent/${x.category_id}/${x.place_id}`, label: 'See all' }} /></>;
  const contact = <>
    {site ? <a className={`btn ${x.joined ? 'btn--ghost ghost' : 'btn--primary'}`} href={site} target="_blank" rel="noopener nofollow" data-testid="shop-site">Open the shop&rsquo;s website</a> : null}
    {tel ? <a className={`btn ${x.joined || site ? 'btn--ghost ghost' : 'btn--primary'}`} href={`tel:${tel}`} data-testid="shop-phone">Call {phone}</a> : null}</>;
  const facts: Array<[string, React.ReactNode]> = [['Kind', x.category], ['Rented by', <Link key="s" href={`/shops/${x.slug}`}>{x.business}</Link>], ['Where', shop ? whereOf(shop) : x.place], ...(tel ? [['Phone', <a key="t" href={`tel:${tel}`}>{phone}</a>] as [string, React.ReactNode]] : []),
    ...(site ? [['Website', <a key="w" href={site} target="_blank" rel="noopener nofollow">{hostOf(site)}</a>] as [string, React.ReactNode]] : []), ...(x.real ? [['Read from the shop', day(x.read_at)] as [string, React.ReactNode]] : [])];
  if (sp.sent) return (
    <div className="wrap ip-sent" data-testid="ask-sent">
      <DropDraft id={`ask-${x.id}`} />
      <h1>{sentHead}</h1>
      <p className="note ok" role="status">{sentText}</p>
      <p className="row"><Link className="btn btn--primary" href="/account/leads">See my requests</Link>{x.joined ? null : contact}</p>
      <Grid id="similar-items" title="Similar items nearby" rows={similar} />
    </div>);
  return (
    <div className="wrap">
      <Crumbs trail={[['Home', '/'], [x.category, `/rent/${x.category_id}`], [x.place, `/rent/${x.category_id}/${x.place_id}`], [title]]} />
      <div className="ip">
        <SitePhotos key={x.id} title={title} photos={x.photos} from={x.photo_from} mine={`/shops/${x.slug}#claim`}>
          <figure className="ip-ph">{picture ? <><img src={picture.src} alt={picture.alt} width={1200} height={900} fetchPriority="high" /><figcaption data-testid="example-photo"><b>{exampleNote(picture.src)}</b>{picture.credit ? <small>{picture.credit.url ? <a href={picture.credit.url} rel="noopener nofollow" target="_blank">{picture.credit.text}</a> : picture.credit.text}. <Link href="/photo-credits">Photo credits</Link></small> : null}</figcaption></> : null}</figure>
        </SitePhotos>
        <div className="ip-side">
          <h1>{title}</h1>
          <p className="ip-price" data-testid="ask-price"><b>{main[0]}</b>{main[1] ? ` ${main[1]}` : ''}</p>
          {rows.length > 1 ? <table className="rates" data-testid="rates"><caption className="sr-only">The shop&rsquo;s prices</caption><tbody>{rows.slice(1).map(([k, v, n]) => <tr key={k}><th scope="row">{k}</th><td>{v}{n ? <small>{n}</small> : null}</td></tr>)}</tbody></table> : null}
          {x.real ? <p className="small muted">{readOn(x, x.business)}</p> : <p className="small muted">{x.business} rents this kind of thing. {known ? '' : 'It names no price online.'}</p>}
          <p className="ip-where"><Link href={`/in/${x.place_id}`}>{shop ? whereOf(shop) : x.place}</Link><span className="muted">{awayText(km, here, x.place)}</span></p>
          <p className="row ip-acts"><ShareLink title={title} path={`/ask/${x.id}`} /></p>
          <section className="card ip-shop" aria-label="The shop" data-testid="ask-shop">
            <p><Link href={`/shops/${x.slug}`}><b>{x.business}</b></Link>{x.joined ? <span className="small muted">On Ajar</span> : <span className="small muted" data-testid="not-joined">{ASK.closed(x.business)}</span>}</p>
            {site || tel ? <div className="ip-reach">{contact}</div> : null}
            <p className="small muted ip-wrong"><Link href={`/shops/${x.slug}#claim`} rel="nofollow">Your shop, or something wrong here?</Link></p>
          </section>
          <section id="ask" className="card ip-ask" aria-labelledby="ask-h">
            <h2 id="ask-h">{x.joined ? `Ask ${x.business}` : site || tel ? ASK.team : 'Let our team ask for you'}</h2>
            <p className="small muted">{x.joined ? ASK.shopNote : ASK.teamNote(x.business)}</p>
            <Form action={askItem} submit={me ? 'Send my request' : 'Sign in and send'} testId="ask-form" capture="item_ask" started variant={x.joined || !(site || tel) ? undefined : 'ghost'}>
              <input type="hidden" name="item_id" value={x.id} />
              <AskDates rates={x} min={todayIso()} start={days[0]} end={days[1]} />
              <label className="field"><span>What do you need? (optional)</span><textarea name="message" maxLength={2000} rows={2} placeholder="Size, how many, what it is for" /></label>
              <KeepDraft id={`ask-${x.id}`} />
            </Form>
          </section>
        </div>
        <div className="ip-more-facts">
        <section className="lp-sec" aria-labelledby="facts-h"><h2 id="facts-h">Details</h2>
          <table className="spec" data-testid="item-facts"><tbody>{facts.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table>
          <p className="note" data-testid="ask-about">{askShopAbout({ price: known })}</p>
          {shop && shop.lat !== null && shop.lng !== null ? <><h3>Where the shop is</h3><AreaMap exact lat={Number(shop.lat)} lng={Number(shop.lng)} z={14} tiles={setting(b, 'map_tiles_url', '')} label={`Map of ${x.business} in ${whereOf(shop)}`} /></> : null}</section>
        <section className="lp-sec" aria-labelledby="how-h"><h2 id="how-h">How asking works</h2><ol className="lp-list">{(x.joined ? HOW_JOINED : HOW_TEAM).map((w) => <li key={w}>{w.replace('{shop}', x.business)}</li>)}</ol></section>
        </div>
      </div>
      {grids}
      <RentBar target="ask" price={main[0]} per={main[1]} label={x.joined ? 'Ask the shop' : 'Ask for it'} />
    </div>
  );
}
