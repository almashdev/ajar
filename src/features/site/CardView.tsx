import Link from 'next/link';
import { Doorway } from './CatIcon';
import { dayWord, money, CONDITIONS } from '@/lib/format';
import type { Card } from '@/server/site';

// The listing card, on its own so it renders on the server and in the browser (the home page's personal rails, YP-41).
const media = (key: string) => `/media/${key}`;
export function ListingCard({ c, eager = false }: { c: Card; eager?: boolean }) {
  return (
    <li className={`lcard${c.promoted || c.featured ? ' sponsored' : ''}${c.category_id === 'vehicles-trailers' ? ' drive' : ''}`}>
      <Link href={c.promoted ? `/sp/${c.promoted}` : `/listing/${c.slug}`} {...(c.promoted ? { rel: 'sponsored nofollow', prefetch: false } : {})}>
        <div className="ph">{c.photo ? <img src={media(c.photo.key)} alt={c.photo.alt || c.title} width={400} height={300} loading={eager ? 'eager' : 'lazy'} decoding="async" /> : <Doorway id={c.category_id} size={56} />}</div>
        <div className="body">
          {c.promoted || c.featured ? <span className="badge sponsored-mark">{c.featured && !c.promoted ? 'Featured · Sponsored' : 'Sponsored'}</span> : null}
          <h3>{c.title}</h3>
          {c.clearance ? <span className="badge warn">Clearance</span> : null}
          {c.sale_mode === 'sell' && c.sale_price_cents ? <span className="price">{money(c.sale_price_cents, c.currency ?? 'CAD')} <small>to buy</small>{c.sale_was_cents ? <s className="small muted"> {money(c.sale_was_cents, c.currency ?? 'CAD')}</s> : null}</span>
            : <span className="price">{money(c.price_day_cents, c.currency ?? 'CAD')} <small>a {dayWord(c.category_id)}</small>{c.sale_mode === 'both' && c.sale_price_cents ? <small className="muted"> or {money(c.sale_price_cents, c.currency ?? 'CAD')} to buy</small> : null}</span>}
          <span className="muted small">{c.place} · {CONDITIONS[c.condition] ?? ''}</span>
        </div>
      </Link>
    </li>
  );
}
