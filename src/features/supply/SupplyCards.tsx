import Link from 'next/link';
import { count } from '@/lib/format';
import { Doorway } from '@/features/site/CatIcon';
import { kindWord, PATH, photoUrl, priceText, type SupplyRead, type SupplyRow } from './items';

const CAT = { stay: 'stays', boat: 'boats-watercraft', jet_ski: 'boats-watercraft', chauffeur: 'chauffeur' } as const;
/** One card: ours opens the listing, the others open their own page on Boook.ca. */
export function SupplyCard({ r }: { r: SupplyRow }) {
  const src = photoUrl(r), out = r.home === 'boook';
  const inner = <>
    <div className="ph">{src ? <img src={src} alt={r.title} width={400} height={300} loading="lazy" decoding="async" {...(out ? { referrerPolicy: 'no-referrer' as const } : {})} /> : <Doorway id={CAT[r.kind]} size={56} />}</div>
    <div className="body">
      <h3>{r.title}</h3>
      <span className="price">{priceText(r)}</span>
      <span className="muted small">{[kindWord(r.kind), r.town].filter(Boolean).join(' · ')}</span>
      <span className="muted small">{r.business}{out ? <><br />Booked through Boook.ca</> : null}</span>
    </div></>;
  return <li className="lcard" data-home={r.home}>{out ? <a href={r.url} rel="noopener">{inner}</a> : <Link href={r.url}>{inner}</Link>}</li>;
}
/** A titled row of them; nothing at all while there are none. */
export function SupplySection({ r, title, more = PATH, id = 'supply-h' }: { r: SupplyRead; title: string; more?: string; id?: string }) {
  if (!r.rows.length) return null;
  return (
    <section aria-labelledby={id} data-testid="supply-section">
      <h2 id={id}>{title}</h2>
      <ul className="cards two">{r.rows.map((x) => <SupplyCard key={`${x.home}-${x.id}`} r={x} />)}</ul>
      {r.total > r.rows.length ? <p style={{ marginTop: 16 }}><Link className="btn btn--ghost ghost" href={more}>See all {count(r.total)}</Link></p> : null}
    </section>
  );
}
