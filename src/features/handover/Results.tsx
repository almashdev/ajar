import { media } from '@/server/site';

// One completed check, read-only: each item fine or not, its note and its photos. Used side by side for claims.
export interface Check { id: string; stage: 'pickup' | 'return'; by_role: 'lister' | 'renter'; checklist: string; items: Array<{ label: string; photo: boolean }>; results: Record<string, { ok: boolean; note: string }>; completed_at: string | null; photos: Array<{ item: number; key: string }> }
/** The last finished return check of the same item, offered at the next pickup (0228). */
export interface LastReturn { at: string; photos: Array<{ item: number; key: string; content_type: string; bytes: number; taken_at: string }>; results: Check['results'] }
export const STAGE = { pickup: 'Pickup', return: 'Return' } as const;
export function Results({ c, title }: { c: Check; title?: string }) {
  return (
    <section className="card stack" aria-label={title ?? `${STAGE[c.stage]} check by the ${c.by_role}`}>
      <h3 style={{ margin: 0 }}>{title ?? `${STAGE[c.stage]} check by the ${c.by_role}`}</h3>
      <ul className="thread">{c.items.map((it, i) => (
        <li key={i}><small>{it.label}</small><p><span className={`badge ${c.results[i]?.ok === false ? 'bad' : 'ok'}`}>{c.results[i]?.ok === false ? 'Not fine' : 'Fine'}</span> {c.results[i]?.note ?? ''}</p>
          {c.photos.filter((ph) => ph.item === i).map((ph) => <img key={ph.key} src={media(ph.key)} alt={`${it.label}, ${STAGE[c.stage].toLowerCase()} photo`} width={160} height={120} loading="lazy" style={{ objectFit: 'cover', marginRight: 6 }} />)}</li>))}</ul>
    </section>
  );
}
