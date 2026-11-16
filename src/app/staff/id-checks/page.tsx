import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day } from '@/lib/format';

// ID checks: the queue for Trust and Safety, and the record of every decision. Images are never on this page: View
// opens one image through a link that works for one minute, and each view is logged. Images are deleted for good
// after the keeping period; the row then shows the date they were removed.
export const dynamic = 'force-dynamic';
interface Row { id: string; name: string; email: string; status: string; doc_kind: string | null; expires_on: string | null; submitted_at: string | null; reviewed_at: string | null; by: string | null; reason: string | null;
  valid_until: string | null; front: boolean; selfie: boolean; remove_on: string | null; removed_on: string | null; views: number; viewable: boolean }
const KIND: Record<string, string> = { drivers_licence: 'Driver\'s licence', passport: 'Passport', id_card: 'ID card' };
const STATUS: Record<string, string> = { pending: 'Waiting', approved: 'Approved', rejected: 'Turned down' };
export default async function IdChecks() {
  const st = await requireStaff('/staff/id-checks');
  const d = await asStaff<{ retention_days: number; rows: Row[] }>('staff_read', 'id_checks');
  const can = st.role === 'admin' || st.role === 'trust_safety';
  const view = (r: Row) => !can ? 'Trust and Safety only' : r.removed_on ? `Removed on ${day(r.removed_on)}` : !r.viewable ? 'Opens only during a booked or live rental or an open claim' : (
    <span className="row">{r.front ? <Do name="id_view" label="View" values={{ id: r.id, side: 'front' }} /> : null}{r.selfie ? <Do name="id_view" label="View selfie" values={{ id: r.id, side: 'selfie' }} /> : null}</span>);
  return (<>
    <h1>ID checks</h1>
    <p className="muted">Renters verify their ID once before paying a rental. Check that the photo is clear, the ID is valid and the selfie matches. Images are deleted {d.retention_days} days after the check; each View opens one image for one minute and is logged.</p>
    <Table label="ID checks" head={['Person', 'ID', 'Sent', 'State', 'Images', 'Removed on', 'Views']} empty="No ID checks yet."
      rows={d.rows.map((r) => [`${r.name} (${r.email})`, `${KIND[r.doc_kind ?? ''] ?? ''}${r.expires_on ? `, expires ${day(r.expires_on)}` : ''}`, day(r.submitted_at),
        `${STATUS[r.status] ?? r.status}${r.reviewed_at ? ` ${day(r.reviewed_at)}${r.by ? ` by ${r.by}` : ''}` : ''}${r.reason ? `: ${r.reason}` : ''}${r.valid_until ? `, good until ${day(r.valid_until)}` : ''}`,
        view(r), r.removed_on ? day(r.removed_on) : r.remove_on ? `Planned ${day(r.remove_on)}` : '', String(r.views)])} />
    {can && d.rows.some((r) => r.status === 'pending') ? <>
      <h2>Decide</h2>
      <Do name="id_decide" label="Approve" done="Approved. The renter was emailed and can pay now.">
        <input type="hidden" name="action" value="approve" />
        <label className="field"><span>Person</span><select name="id">{d.rows.filter((r) => r.status === 'pending').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label></Do>
      <Do name="id_decide" label="Turn down" done="Turned down. The renter was emailed the reason.">
        <input type="hidden" name="action" value="reject" />
        <div className="row"><label className="field"><span>Person</span><select name="id">{d.rows.filter((r) => r.status === 'pending').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label className="field"><span>Reason (the renter reads it)</span><input name="reason" required minLength={3} maxLength={300} placeholder="The photo is blurry" /></label></div></Do>
    </> : null}
  </>);
}
