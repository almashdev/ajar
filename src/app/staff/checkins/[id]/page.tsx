import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { day, when } from '@/lib/format';

// One check-in visit (0086): the time, the lister's photos and checklist; the team can set the time after a call, record the
// checklist for the lister, or skip it.
type V = { id: string; seq: number; due_on: string; status: string; slot_at: string | null; picked_by: string | null; checklist: Record<string, boolean> | null; damage_found: boolean | null; notes: string | null; done_at: string | null;
  closed_reason: string | null; request_id: string; number: string; title: string; renter_first: string; lister_first: string; settings: { checklist: string[]; photo_min: number }; slots: string[]; photos: Array<{ id: string; key: string }> };
export const metadata = { title: 'Check-in visit' };
export default async function Checkin({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  await requireStaff(`/staff/checkins/${id}`);
  const v = await asStaff<V | null>('staff_read', 'checkin_visit', { id });
  if (!v?.id) notFound();
  const open = v.status === 'due' || v.status === 'booked';
  return (<>
    <p><Link href="/staff/checkins">All check-in visits</Link> · <Link href={`/staff/requests/${v.request_id}`}>Rental {v.number}</Link></p>
    <h1>Check-in visit {v.seq}: {v.title}</h1>
    <p>{v.renter_first} (renter) and {v.lister_first} (lister). Due {day(v.due_on)}. {v.slot_at ? `Booked for ${when(v.slot_at)}${v.picked_by === 'guest' ? ' by the renter' : ''}.` : 'No time yet.'}</p>
    {open && v.slots.length ? <Do name="checkin" values={{ op: 'book', id: v.id }} label="Save the time" done="Saved. Both sides were emailed.">
      <label className="field"><span>Set the time after a call</span><select name="at" defaultValue={v.slot_at ?? v.slots[0]}>{v.slots.map((s) => <option key={s} value={s}>{when(s)}</option>)}</select></label></Do> : null}
    <h2>Photos ({v.photos.length})</h2>
    {v.photos.length ? <ul className="thumbs">{v.photos.map((p) => <li key={p.id}><img src={`/media/${p.key}`} alt="Check-in visit photo" width={120} height={120} loading="lazy" /></li>)}</ul> : <p className="muted">The lister adds them on the rental page.</p>}
    {open ? <>
      <h2>Checklist</h2>
      <Do name="checkin" values={{ op: 'complete', id: v.id }} label="Record the check-in visit" done="Recorded.">
        {v.settings.checklist.map((item) => <fieldset key={item} className="field"><input type="hidden" name="item" value={item} /><legend>{item}</legend>
          <label><input type="radio" name={`ok:${item}`} value="yes" required /> Yes</label> <label><input type="radio" name={`ok:${item}`} value="no" /> No</label></fieldset>)}
        <label className="field"><span><input type="checkbox" name="damage" /> Damage was found</span></label>
        <label className="field"><span>What was found</span><textarea name="notes" rows={3} maxLength={2000} /></label>
        {v.photos.length < v.settings.photo_min ? <p className="note">It needs {v.settings.photo_min} photos from the lister first.</p> : null}
      </Do>
      <Do name="checkin" values={{ op: 'skip', id: v.id }} label="Skip this check-in visit" variant="ghost sm" done="Skipped.">
        <label className="field"><span>Why (kept with the rental)</span><input name="reason" required minLength={3} maxLength={200} /></label></Do>
    </> : null}
    {v.status === 'done' ? <section className="card"><h2 style={{ marginTop: 0 }}>Done {when(v.done_at)}</h2>
      {v.checklist ? <ul>{Object.entries(v.checklist).map(([k, ok]) => <li key={k}>{ok ? 'Yes' : 'No'}: {k}</li>)}</ul> : null}{v.notes ? <p>{v.notes}</p> : null}</section> : null}
    {v.status === 'skipped' || v.status === 'cancelled' ? <p className="note">{v.status === 'skipped' ? 'Skipped' : 'Cancelled'}: {v.closed_reason}</p> : null}
  </>);
}
