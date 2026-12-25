import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ASK, EXAMPLE, rates, readOn, sentWords } from '@/features/item/words';
import { FeedCard } from '@/features/feed/FeedCard';
import type { FeedRow } from '@/features/feed/types';
import { DateFields } from '@/features/forms/DateFields';
import { Form } from '@/features/forms/Form';
import { DropDraft, KeepDraft } from '@/features/forms/KeepDraft';
import { comingWeekend, kmBetween, kmText, whereOf } from '@/features/shops/match';
import { Crumbs } from '@/features/site/parts';
import { todayIso } from '@/lib/dates';
import { currentAccount } from '@/server/account';
import { askItem } from '@/server/actions/sourcing';
import { whereNow } from '@/server/feed';
import { aroundItem, readItem } from '@/server/item';
import { boot } from '@/server/site';

// One item of a rental shop, laid out as an item of a marketplace: picture, price, where, the shop, and more like it. The
// shop's own website or phone comes first when the shop has not joined; our team asks for a renter who prefers that. What a guest
// typed waits in the browser while they sign in. Not for search engines: the shop's page is.
type P = { params: Promise<{ item: string }>; searchParams: Promise<{ sent?: string }> };
export async function generateMetadata({ params }: P) {
  const d = await readItem((await params).item);
  return { title: `${d ? `${d.title}, ${d.x.place}` : 'Item'} | Ajar`, robots: { index: false, follow: true } };
}
export const dynamic = 'force-dynamic';
const Grid = ({ id, title, rows, more }: { id: string; title: string; rows: FeedRow[]; more?: { href: string; label: string } }) => (rows.length ? (
  <section aria-labelledby={id} className="ip-more"><div className="ip-head"><h2 id={id}>{title}</h2>{more ? <Link href={more.href}>{more.label}</Link> : null}</div><ul className="fgrid" data-testid={id}>{rows.map((r) => <FeedCard key={`${r.src}:${r.id}`} r={r} />)}</ul></section>) : null);

export default async function ItemPage({ params, searchParams }: P) {
  const [{ item }, sp] = await Promise.all([params, searchParams]), d = await readItem(item);
  if (!d) notFound();
  const { x, r, shop, title, picture, site, tel, phone } = d, [me, b, { own, similar }] = await Promise.all([currentAccount(), boot(), aroundItem(d)]);
  const here = await whereNow(r, b), from = here.lat !== undefined && here.lng !== undefined ? { lat: here.lat, lng: here.lng } : here.place && r.places[here.place] ? { lat: Number(r.places[here.place]![0]), lng: Number(r.places[here.place]![1]) } : null;
  const km = from && shop && shop.lat !== null && shop.lng !== null ? kmBetween(from, { lat: Number(shop.lat), lng: Number(shop.lng) }) : null;
  const { main, others } = rates(x), days = comingWeekend(todayIso()), [sentHead, sentText] = sentWords(x);
  const grids = <><Grid id="own-items" title={`More from ${x.business}`} rows={own} more={{ href: `/shops/${x.slug}`, label: 'See all' }} /><Grid id="similar-items" title="Similar items nearby" rows={similar} more={{ href: `/rent/${x.category_id}/${x.place_id}`, label: 'See all' }} /></>;
  const contact = <>
    {site ? <a className={`btn ${x.joined ? 'btn--ghost ghost' : 'btn--primary'}`} href={site} target="_blank" rel="noopener nofollow" data-testid="shop-site">Open the shop&rsquo;s website</a> : null}
    {tel ? <a className={`btn ${x.joined || site ? 'btn--ghost ghost' : 'btn--primary'}`} href={`tel:${tel}`} data-testid="shop-phone">Call {phone}</a> : null}</>;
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
        <figure className="ip-ph">{picture ? <><img src={picture.src} alt={picture.alt} width={1200} height={900} fetchPriority="high" /><figcaption data-testid="example-photo"><b>{EXAMPLE}</b>{picture.credit ? <small>{picture.credit.url ? <a href={picture.credit.url} rel="noopener nofollow" target="_blank">{picture.credit.text}</a> : picture.credit.text}</small> : null}</figcaption></> : null}</figure>
        <div className="ip-side">
          <h1>{title}</h1>
          <p className="ip-price" data-testid="ask-price"><b>{main[0]}</b>{main[1] ? ` ${main[1]}` : ''}</p>
          {others.length ? <p className="ip-rates">{others.map((o) => <span key={o}>{o}</span>)}</p> : null}
          {x.real ? <p className="small muted">{readOn(x, x.business)}</p> : null}
          <p className="ip-where"><Link href={`/in/${x.place_id}`}>{shop ? whereOf(shop) : x.place}</Link>{km !== null && km >= 1 ? <span className="muted">, {kmText(km)} from {here.me ? 'you' : here.name}</span> : null}</p>
          <section className="card ip-shop" aria-label="The shop" data-testid="ask-shop">
            <p><Link href={`/shops/${x.slug}`}><b>{x.business}</b></Link>{x.joined ? <span className="small muted">On Ajar</span> : <span className="small muted" data-testid="not-joined">{ASK.closed(x.business)}</span>}</p>
            {site || tel ? <div className="ip-reach">{contact}</div> : null}
          </section>
          <section className="card ip-ask" aria-labelledby="ask-h">
            <h2 id="ask-h">{x.joined ? `Ask ${x.business}` : site || tel ? ASK.team : 'Let our team ask for you'}</h2>
            <p className="small muted">{x.joined ? ASK.shopNote : ASK.teamNote(x.business)}</p>
            <Form action={askItem} submit={me ? 'Send my request' : 'Sign in and send'} testId="ask-form" variant={x.joined || !(site || tel) ? undefined : 'ghost'}>
              <input type="hidden" name="item_id" value={x.id} />
              <DateFields min={todayIso()} start={days[0]} end={days[1]} />
              <label className="field"><span>What do you need? (optional)</span><textarea name="message" maxLength={2000} rows={2} placeholder="Size, how many, what it is for" /></label>
              <KeepDraft id={`ask-${x.id}`} />
            </Form>
          </section>
        </div>
      </div>
      {grids}
    </div>
  );
}
