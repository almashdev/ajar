import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AuthShell, privateMeta } from '@/features/account/AuthShell';
import { DateFields } from '@/features/forms/DateFields';
import { Form } from '@/features/forms/Form';
import { DropDraft, KeepDraft } from '@/features/forms/KeepDraft';
import { ShopCards } from '@/features/shops/ShopCards';
import { alternatives, comingWeekend, kindLabel, whereOf } from '@/features/shops/match';
import { priceText, priceLine } from '@/features/shops/stock';
import { ListingCard } from '@/features/site/parts';
import { todayIso } from '@/lib/dates';
import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { askItem } from '@/server/actions/sourcing';
import { readShops } from '@/server/shops';
import { search } from '@/server/site';

// REQ-105: ask a rental shop from open data for an item. It has no price on Ajar yet, so this is a request, not a
// booking. The page promises an answer only from a shop that joined, and a similar item only while the chase is on.
// What a guest typed waits in the browser while they sign in; after sending, the page offers other places to ask.
export const metadata = privateMeta('Ask for this item');
export const dynamic = 'force-dynamic';
interface Item { id: string; title: string; business: string; slug: string; place: string; place_id: string; category: string; category_id: string; joined: boolean; chase: boolean; real: boolean; day: number | null; weekend: number | null; week: number | null; flat: number | null; read_at: string }
export default async function Ask({ params, searchParams }: { params: Promise<{ item: string }>; searchParams: Promise<{ sent?: string }> }) {
  const [{ item }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(item)) notFound();
  const [[x], r, me] = await Promise.all([api<Item[]>('source_items', { item_id: item }), readShops(), currentAccount()]);
  if (!x) notFound();
  const shop = r.shops.find((s) => s.slug === x.slug), tag = shop?.items.find((i) => i.id === x.id)?.tag;
  const what = tag ? kindLabel(r, tag).toLowerCase() : (x.real ? x.title : x.title.toLowerCase());
  if (sp.sent) {
    const more = shop ? alternatives(r, shop, x.id, 6, x.category_id) : [];
    const listed = await search({ category: x.category_id, per: 4 }).then((s) => s.rows, () => []);
    return (
      <div className="wrap" style={{ paddingTop: 28 }} data-testid="ask-sent">
        <DropDraft id={`ask-${x.id}`} />
        <h1>Your request is in</h1>
        <p className="note ok" role="status">You asked {x.business} about {what}. {x.joined ? 'The shop has your request and answers on Ajar.' : 'The shop has not joined Ajar yet, so our support team phones it for you.'} We email you as soon as there is news.</p>
        <p className="row"><Link className="btn btn--primary" href="/account/leads">See my requests</Link><Link href={`/shops/${x.slug}`}>Back to the shop</Link></p>
        {more.length ? <section aria-labelledby="alt-h"><h2 id="alt-h">Ask another shop too</h2><p className="muted">Asking two or three gives you a better chance. It is free.</p><ShopCards r={r} shops={more} first={6} testId="ask-alternatives" /></section> : null}
        {listed.length ? <section aria-labelledby="alt-l"><h2 id="alt-l">Listed by people nearby, with a price</h2><ul className="cards">{listed.map((c) => <ListingCard key={c.id} c={c} />)}</ul></section> : null}
      </div>
    );
  }
  const days = comingWeekend(todayIso());
  return (
    <AuthShell title={`Ask about ${what}`}>
      <div data-testid="ask-shop"><b><Link href={`/shops/${x.slug}`}>{x.business}</Link></b><br /><span className="small muted">{shop ? whereOf(shop) : x.place}</span></div>
      <p className={`note ${x.joined ? 'ok' : ''}`}>{x.joined ? 'This shop is on Ajar and answers here.' : 'This shop has not joined Ajar yet, so an answer is not certain. Our support team sees your request.'}</p>
      {x.real && priceText(x) ? <p data-testid="ask-price"><b>{priceLine(x)}</b><br /><span className="small muted">This is the shop&rsquo;s own price. The shop confirms it with your dates.</span></p> : null}
      <Form action={askItem} submit={me ? 'Send my request' : 'Sign in and send'} testId="ask-form">
        <input type="hidden" name="item_id" value={x.id} />
        <DateFields min={todayIso()} start={days[0]} end={days[1]} />
        <p className="small muted" style={{ margin: 0 }}>We put in the coming weekend. Change it to your days.</p>
        <label className="field"><span>What do you need? (optional)</span><textarea name="message" maxLength={2000} placeholder="Size, how many, what it is for" /><small>Phone numbers and emails are hidden.</small></label>
        <KeepDraft id={`ask-${x.id}`} />
      </Form>
      <h2 style={{ fontSize: '1.1rem' }}>What happens next</h2>
      <ol className="ask-steps">
        <li>{me ? 'You send the request. It is free and books nothing.' : 'You sign in or make a free account. We keep what you typed.'}</li>
        <li>{x.joined ? 'The shop answers on Ajar.' : 'Our support team phones the shop for you.'}{x.chase ? (x.joined ? ' If nobody has answered within the hour (we skip the night), we ask the next nearest similar item. The first yes wins, and you can stop it.' : ' In the day we also ask people on Ajar nearby with a similar item. The first yes wins, and you can stop it.') : ''}</li>
        <li>We email you as soon as there is news.</li>
      </ol>
      <p className="small"><Link href={`/in/${x.place_id}`}>More to rent in {x.place}</Link></p>
    </AuthShell>
  );
}
