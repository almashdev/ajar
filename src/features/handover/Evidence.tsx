import { Fragment } from 'react';
import { media } from '@/server/site';
import { when } from '@/lib/format';

// The evidence on one charge, read-only: the timeline, the check photos gathered automatically, and what each side or
// the team added. Shown the same way to the renter, the lister and staff.
export interface Ev { id: string; kind: string; source: string; label: string; detail: Record<string, unknown>; key: string | null; content_type: string | null; at: string }
export const EV_KIND: Record<string, string> = { timeline: 'Timeline', pickup_photo: 'Pickup photo', return_photo: 'Return photo', document: 'Document', upload: 'Upload', note: 'Note' };
export const EV_SOURCE: Record<string, string> = { auto: 'Ajar records', lister: 'The lister', renter: 'The renter', staff: 'Trust and Safety' };
export const EV_NEED: Record<string, string> = { pickup_photo: 'a photo from the pickup check', return_photo: 'a photo from the return check', timeline: 'the rental timeline', document: 'a document (the ticket, invoice or report, as a PDF)', upload: 'a photo or a document' };
const T_LABEL: Record<string, string> = { first_day: 'First day', last_day: 'Last day', due_back: 'Due back', picked_up_at: 'Picked up', returned_at: 'Returned', late_days: 'Late days', terms_signed_at: 'Rental terms signed' };

export function Evidence({ items, missing }: { items: Ev[]; missing: string[] }) {
  const photos = items.filter((e) => e.key && e.content_type !== 'application/pdf');
  const rest = items.filter((e) => !photos.includes(e));
  return (
    <section className="stack" aria-label="Evidence" data-testid="evidence">
      <h3 style={{ margin: 0 }}>Evidence ({items.length})</h3>
      {missing.length ? <p className="note bad" role="status">Still needed before this charge can be approved: {missing.map((m) => EV_NEED[m] ?? m).join('; ')}.</p> : null}
      {items.length === 0 ? <p className="muted">No evidence yet.</p> : null}
      <ul className="thread">{rest.map((e) => (
        <li key={e.id}><small>{EV_KIND[e.kind] ?? e.kind} · {EV_SOURCE[e.source] ?? e.source} · {when(e.at)}</small>
          {e.kind === 'timeline' ? <dl className="kv">{Object.entries(T_LABEL).map(([k, w]) => (e.detail[k] === null || e.detail[k] === undefined ? null : <Fragment key={k}><dt>{w}</dt><dd>{/_at$|due_back/.test(k) ? when(String(e.detail[k])) : String(e.detail[k])}</dd></Fragment>))}</dl>
            : e.key ? <p><a href={media(e.key)}>{e.label} (PDF)</a></p> : <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{e.label}</p>}</li>))}</ul>
      {photos.length ? <ul className="ev-grid">{photos.map((e) => (
        <li key={e.id}><a href={media(e.key!)}><img src={media(e.key!)} alt={e.label} width={160} height={120} loading="lazy" /></a><small>{e.label}<br />{EV_SOURCE[e.source] ?? e.source}</small></li>))}</ul> : null}
    </section>
  );
}
