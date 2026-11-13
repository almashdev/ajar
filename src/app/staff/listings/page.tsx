import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { money, when, CONDITIONS } from '@/lib/format';

interface Row { id: string; title: string; slug: string | null; status: string; review_reason: string | null; description: string; rules: string; price_day_cents: number; category: string; place: string; condition: string; updated_at: string; lister: string; lister_id: string; lister_status: string; photos: Array<{ key: string; alt: string }> }
const WHY: Record<string, string> = { lister_approval: 'New lister: approve the profile first', listing_approval: 'Category or setting asks for a review', contact_details: 'Contact details in the text', price_check: 'Price above the usual cap' };
export default async function Listings({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const status = (await searchParams).status ?? 'review';
  const rows = await asStaff<Row[]>('staff_read', 'listings', { status });
  return (
    <>
      <h1>Listings</h1>
      <ul className="chips">{[['review', 'To review'], ['published', 'Live'], ['photos_needed', 'Photos needed'], ['paused', 'Paused'], ['rejected', 'Not approved']].map(([k, l]) => <li key={k}><Link href={`/staff/listings?status=${k}`} aria-current={k === status ? 'page' : undefined}>{l}</Link></li>)}</ul>
      {rows.length === 0 ? <p className="muted">Nothing here right now.</p> : null}
      <div className="stack">{rows.map((l) => (
        <article className="card" key={l.id}>
          <h2 style={{ marginTop: 0 }}>{l.slug ? <Link href={`/listing/${l.slug}`}>{l.title}</Link> : l.title}</h2>
          <p className="small muted">{l.category} · {l.place} · {CONDITIONS[l.condition] ?? ''} · {money(l.price_day_cents)} a day · by <Link href={`/staff/accounts/${l.lister_id}`}>{l.lister}</Link> ({l.lister_status}) · {when(l.updated_at)}</p>
          {l.review_reason ? <p className="note">{WHY[l.review_reason] ?? l.review_reason}</p> : null}
          <div className="row">{l.photos.map((p) => <img key={p.key} src={`/media/${p.key}`} alt={p.alt || l.title} width={96} height={96} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 8 }} loading="lazy" />)}</div>
          <p style={{ whiteSpace: 'pre-line' }}>{l.description}</p>{l.rules ? <p className="small muted">Rules: {l.rules}</p> : null}
          {l.status === 'review' ? <div className="row">
            <Do name="listing_decide" values={{ id: l.id, approve: 'true' }} label="Approve and publish" done="Published. The lister was emailed." />
            <details className="act"><summary className="btn danger sm">Do not approve</summary><Do name="listing_decide" values={{ id: l.id, approve: 'false' }} label="Send to the lister" variant="danger sm"><label className="field"><span>Why (the lister reads this)</span><textarea name="note" required maxLength={300} /></label></Do></details>
          </div> : null}
        </article>))}</div>
    </>
  );
}
