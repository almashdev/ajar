import Link from 'next/link';
import { day } from '@/lib/format';
import { countText, fromLine, placeLine, priceLine, priceText, STOCK_NOTE, STOCK_PER, type Stock, type StockRow } from './stock';

// Real items of real rental shops, on every page a renter looks: the name, the price the shop states and when it was read,
// whose it is, how far, and one Ask button.
export function StockCard({ x, own }: { x: StockRow; /** on the shop's own page the shop is not named again */ own?: boolean }) {
  const price = priceText(x);
  return (
    <li className="shop-card stock-card">
      <h3><Link href={`/ask/${x.id}`} rel="nofollow">{x.title}</Link></h3>
      {price ? <p><b>{price}</b> <span className="small muted">on their site, {day(x.read_at)}</span></p> : <p className="small muted">{priceLine(x)}</p>}
      {own ? null : <p className="small muted">{fromLine(x)}<br />{placeLine(x)}</p>}
      <p className="shop-ask"><Link className="btn btn--ghost btn--sm ghost sm" href={`/ask/${x.id}`} rel="nofollow" aria-label={`Ask about ${x.title}${own ? '' : ` at ${x.shop}`}`}>Ask</Link></p>
    </li>
  );
}
export const StockNote = () => <p className="muted small" data-testid="stock-note">{STOCK_NOTE}</p>;
/** A titled block of items with paging. `href` makes the address of a page of items. Nothing at all when there are none. */
export function StockSection({ s, title, page = 1, per = STOCK_PER, href, id = 'stock-h' }: { s: Stock; title: string; page?: number; per?: number; href?: (n: number) => string; id?: string }) {
  if (!s.rows.length) return null;
  const pages = Math.min(Math.ceil(s.total / per), Math.floor(2000 / per) + 1);
  return (
    <section aria-labelledby={id} className="shops" data-testid="stock">
      <h2 id={id}>{title}</h2>
      <p className="small muted">{countText(s)}{href && pages > 1 ? `, page ${page} of ${pages}` : ''}</p>
      <StockNote />
      <ul className="shop-cards">{s.rows.map((x) => <StockCard key={x.id} x={x} />)}</ul>
      {href && pages > 1 ? <nav className="pager" aria-label="Pages of shop items">
        {page > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={href(page - 1)} rel="prev">Previous items</Link> : null}
        {page < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={href(page + 1)} rel="next">More items</Link> : null}</nav> : null}
    </section>
  );
}
