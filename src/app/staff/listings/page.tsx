import Link from 'next/link';
import { LISTER_STATE, sayState } from '@/features/staff/words';
import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { money, when, CONDITIONS, perDay } from '@/lib/format';

interface Row { id: string; title: string; slug: string | null; status: string; review_reason: string | null; description: string; rules: string; price_day_cents: number; category: string; category_id: string | null; place: string; condition: string; updated_at: string; lister: string; lister_id: string; lister_status: string; seo_title: string | null; seo_description: string | null; seo_manual: boolean; photos: Array<{ key: string; alt: string }> }
const WHY: Record<string, string> = { lister_approval: 'New lister: approve the profile first', listing_approval: 'Category or setting asks for a review', contact_details: 'Contact details in the text', forbidden_check: 'A word of a forbidden thing in the description (weapon, drug): read it', price_check: 'Price above the usual cap' };
export default async function Listings({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const st = await requireStaff('/staff/listings'), status = (await searchParams).status ?? 'review';
  const decide = ['admin', 'support', 'trust_safety'].includes(st.role), copy = st.role === 'admin' || st.role === 'marketing';
  const rows = await asStaff<Row[]>('staff_read', 'listings', { status });
  return (
    <>
      <h1>Listings</h1>
      <p className="small"><Link href="/staff/listings/renders">Photo renders: waiting, passed and flagged</Link></p>
      <ul className="chips">{[['review', 'To review'], ['published', 'Live'], ['photos_needed', 'Photos needed'], ['paused', 'Paused'], ['rejected', 'Not approved']].map(([k, l]) => <li key={k}><Link href={`/staff/listings?status=${k}`} aria-current={k === status ? 'page' : undefined}>{l}</Link></li>)}</ul>
      {rows.length === 0 ? <p className="muted">Nothing here right now.</p> : null}
      <div className="stack">{rows.map((l) => (
        <article className="card" key={l.id} data-row={l.id} id={`l-${l.id}`}>
          <h2 style={{ marginTop: 0 }}>{l.slug && l.status === 'published' ? <Link href={`/listing/${l.slug}`}>{l.title}</Link> : l.title}</h2>
          <p className="small muted">{l.category} · {l.place} · {CONDITIONS[l.condition] ?? ''} · {perDay(l.price_day_cents, l.category_id)} · by <Link href={`/staff/accounts/${l.lister_id}`}>{l.lister}</Link> ({sayState(LISTER_STATE, l.lister_status).toLowerCase()}) · {when(l.updated_at)}</p>
          {l.review_reason ? <p className="note">{WHY[l.review_reason] ?? l.review_reason}</p> : null}
          <div className="row">{l.photos.map((p) => <img key={p.key} src={`/media/${p.key}`} alt={p.alt || l.title} width={96} height={96} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 8 }} loading="lazy" />)}</div>
          <p style={{ whiteSpace: 'pre-line' }}>{l.description}</p>{l.rules ? <p className="small muted">Rules: {l.rules}</p> : null}
          {decide && l.status === 'review' ? <div className="row">
            <Do name="listing_decide" guide="listing-approve" values={{ id: l.id, approve: 'true' }} label="Approve and publish" done="Published. The lister was emailed." />
            <details className="act"><summary className="btn btn--sm danger sm" data-guide="listing-decline">Do not approve</summary><Do name="listing_decide" values={{ id: l.id, approve: 'false' }} label="Send to the lister" variant="danger sm"><label className="field"><span>Why (the lister reads this)</span><textarea name="note" required maxLength={300} /></label></Do></details>
          </div> : null}
          <details className="act" style={{ marginTop: 12 }}><summary className="small">Search copy{l.seo_manual ? ' (written by the team)' : ' (written from the listing)'}</summary>
            <p className="small muted">Title: {l.seo_title ?? 'none yet'}<br />Description: {l.seo_description ?? 'none yet'}</p>
            {copy ? <Do name="listing_seo_set" values={{ id: l.id }} label="Save search copy" done="Saved.">
              <label className="field"><span>Title (20 to 53 characters)</span><input type="text" name="title" maxLength={53} defaultValue={l.seo_manual ? l.seo_title ?? '' : ''} /></label>
              <label className="field"><span>Description (70 to 160 characters)</span><textarea name="description" maxLength={160} defaultValue={l.seo_manual ? l.seo_description ?? '' : ''} /></label>
              <p className="small muted">Leave both empty to go back to the copy written from the listing.</p>
            </Do> : null}</details>
        </article>))}</div>
    </>
  );
}
