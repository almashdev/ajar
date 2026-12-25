import { FeedCard } from '@/features/feed/FeedCard';
import { drawn } from '@/server/feed';
import { countText, stockCard, STOCK_NOTE, type Stock } from './stock';

export const StockNote = () => <p className="muted small" data-testid="stock-note">{STOCK_NOTE}</p>;
/** Real items of real rental shops on a page about one kind of thing, as cards of the marketplace. Nothing at all when there are none. */
export function StockSection({ s, title }: { s: Stock; title: string }) {
  if (!s.rows.length) return null;
  return (
    <section aria-labelledby="stock-h" className="shops" data-testid="stock">
      <h2 id="stock-h">{title}</h2>
      <p className="small muted">{countText(s)}</p>
      <StockNote />
      <ul className="fgrid">{s.rows.map((x) => <FeedCard key={x.id} r={drawn(stockCard(x))} />)}</ul>
    </section>
  );
}
