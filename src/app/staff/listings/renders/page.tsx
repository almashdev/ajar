import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireStaff } from '@/server/staff';
import { photoRenderSet, renderReport } from '@/server/actions/renders';
import { when } from '@/lib/format';

// Listing photo renders (0084, kit photos): how many wait, passed or are flagged, and the flagged ones with the reason.
// Make again resets a photo's three tries; Use the real photo takes it out of the studio look. Admin and Trust and Safety.
const STATUS: Record<string, string> = { queued: 'Waiting', rendering: 'Being made', redo: 'Trying again', done: 'Passed and shown', flagged: 'Flagged', off: 'Real photo kept' };
const REASON: Record<string, string> = { too_small: 'The render came out too small', wrong_shape: 'The render has another shape than the photo', not_an_image: 'The model sent no usable image', source_missing: 'The real photo is missing', timeout: 'The model did not answer in time', quota: 'The model allowance ran out', blocked: 'The model refused the photo', error: 'The model could not be reached', model: 'The model is not available for this key' };
export const metadata = { title: 'Photo renders' };
export default async function PhotoRenders() {
  const staff = await requireStaff('/staff/listings/renders');
  if (staff.role !== 'admin' && staff.role !== 'trust_safety') redirect('/staff');
  const r = await renderReport();
  return (
    <>
      <h1>Photo renders</h1>
      <p className="muted">Every listing photo gets one studio look. The real photo stays on the listing until its render passes the check. A render is tried at most three times; then it is flagged here with the reason. <Link href="/staff/listings">Back to listings</Link></p>
      <ul className="chips">{Object.entries(STATUS).map(([k, l]) => <li key={k}><span>{l}: {r.counts[k] ?? 0}</span></li>)}</ul>
      {!r.enabled ? <p className="note">Photo renders are done by hand with the growth team, so they wait and nothing is spent. The real photos show meanwhile.</p> : null}
      <h2>Flagged</h2>
      {r.flagged.length ? (
        <ul className="rows">{r.flagged.map((f) => (
          <li key={f.id} className="row">
            <span>{REASON[f.reason ?? ''] ?? f.reason ?? 'No reason given'} <span className="muted small">{f.tries} tries, {when(f.updated_at)}</span></span>
            <span className="actions">
              <form action={photoRenderSet}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="action" value="again" /><button type="submit" className="btn btn--sm">Make again</button></form>
              <form action={photoRenderSet}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="action" value="off" /><button type="submit" className="btn btn--sm btn--ghost">Use the real photo</button></form>
            </span>
          </li>
        ))}</ul>
      ) : <p className="muted">Nothing flagged.</p>}
    </>
  );
}
