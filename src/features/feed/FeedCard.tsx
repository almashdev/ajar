import Link from 'next/link';
import { count, money } from '@/lib/format';
import { Doorway } from '@/features/site/CatIcon';
import { exampleTag } from '@/features/item/words';
import type { FeedRow, PriceUnit } from './types';

// One card of the marketplace: picture, price, name, town and distance, who rents it out. The same on the server and in the
// browser, where the next pages arrive.
const UNIT: Record<PriceUnit, string> = { hour: 'an hour', day: 'a day', night: 'a night', weekend: 'a weekend', week: 'a week', month: 'a month', flat: 'to rent' };
/** "$45 a day", exactly as published, or "Ask for price". */
export const priceOf = (r: Pick<FeedRow, 'price' | 'unit' | 'currency'>): [string, string] => (r.price === null ? ['Ask for price', ''] : [money(r.price, r.currency), UNIT[r.unit ?? 'day']]);
/** "Mississauga, 12 km"; a far town says its province: "Vancouver, BC, 3,360 km" */
export const placeOf = (r: Pick<FeedRow, 'place' | 'region' | 'km'>): string => [r.place, r.region !== 'ON' && r.region?.length === 2 ? r.region : null, r.km ? `${count(r.km)} km` : null].filter(Boolean).join(', ');

export function FeedCard({ r, eager = false }: { r: FeedRow; eager?: boolean }) {
  const [price, unit] = priceOf(r);
  const inner = <>
    <span className="fc-ph">{r.img ? <img src={r.img.src} alt={r.img.alt} width={400} height={400} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" {...(r.external ? { referrerPolicy: 'no-referrer' as const } : {})} /> : <Doorway id={r.category_id} size={64} />}
      {r.sponsored ? <span className="fc-tag">Sponsored</span> : r.img?.example ? <span className="fc-tag">{exampleTag(r.img.src)}</span> : null}</span>
    <span className="fc-price">{price}{unit ? <small> {unit}</small> : null}</span>
    <h3 className="fc-title">{r.title}</h3>
    <span className="fc-where">{placeOf(r)}</span>
    {r.by || r.rating ? <span className="fc-by">{r.by}{r.rating && r.reviews ? <span> · {Number(r.rating).toFixed(1)} of 5 ({count(r.reviews)})</span> : null}</span> : null}</>;
  return (
    <li className="fc" data-src={r.src} {...(r.src === 'car' ? { 'data-car': r.id } : {})}>
      {r.external ? <a href={r.url} rel="noopener">{inner}</a> : <Link href={r.url} prefetch={false} {...(r.sponsored && r.url.startsWith('/sp/') ? { rel: 'sponsored nofollow' } : {})}>{inner}</Link>}
    </li>
  );
}
