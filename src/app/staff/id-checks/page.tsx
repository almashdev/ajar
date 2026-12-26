import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day } from '@/lib/format';

// ID checks: the queue for Trust and Safety, and the record of every decision. Images are never on this page: View
// opens one image through a link that works for one minute, and each view is logged. Images are deleted for good
// after the keeping period; the row then shows the date they were removed.
export const dynamic = 'force-dynamic';
interface Row { id: string; name: string; email: string; status: string; doc_kind: string | null; expires_on: string | null; submitted_at: string | null; reviewed_at: string | null; by: string | null; reason: string | null;
  valid_until: string | null; front: boolean; selfie: boolean; remove_on: string | null; removed_on: string | null; views: number; viewable: boolean; needed_until: string | null }
const KIND: Record<string, string> = { drivers_licence: 'Driver\'s licence', passport: 'Passport', id_card: 'ID card' };
const STATUS: Record<string, string> = { pending: 'Waiting', approved: 'Approved', rejected: 'Turned down' };
export default async function IdChecks() {
  const st = await requireStaff('/staff/id-checks');
  const d = await asStaff<{ retention_days: number; fixes: Array<{ code: string; label: string }>; rows: Row[] }>('staff_read', 'id_checks');
  const can = st.role === 'admin' || st.role === 'trust_safety';
  const view = (r: Row) => !can ? 'Trust and Safety only' : r.removed_on ? `Removed on ${day(r.removed_on)}` : !r.viewable ? 'Opens only during a booked or live rental or an open claim' : (
    <span className="row">{r.front ? <Do name="id_view" label="View" values={{ id: r.id, side: 'front' }} /> : null}{r.selfie ? <Do name="id_view" label="View selfie" values={{ id: r.id, side: 'selfie' }} /> : null}</span>);
  return (<>
    <h1>ID checks</h1>
    <p className="muted">Renters verify their ID once before paying a rental. Check that the photo is clear, the ID is valid and the selfie matches. Images are deleted {d.retention_days} days after the check; each View opens one image for one minute and is logged.</p>
    <Table label="ID checks" head={['Person', 'ID', 'Sent', 'State', 'Images', ...(can ? ['Decide'] : []), 'Removed on', 'Views']} empty="No ID checks yet."
      rows={d.rows.map((r) => [`${r.name} (${r.email})`, `${KIND[r.doc_kind ?? ''] ?? ''}${r.expires_on ? `, expires ${day(r.expires_on)}` : ''}${r.status === 'pending' && r.needed_until ? `. Needed until ${day(r.needed_until)}${r.expires_on && r.expires_on < r.needed_until ? ': it runs out before that' : ''}` : ''}`, day(r.submitted_at),
        `${STATUS[r.status] ?? r.status}${r.reviewed_at ? ` ${day(r.reviewed_at)}${r.by ? ` by ${r.by}` : ''}` : ''}${r.reason ? `: ${r.reason}` : ''}${r.valid_until ? `, good until ${day(r.valid_until)}` : ''}`,
        view(r), ...(can ? [r.status !== 'pending' ? '' : <div key="d" className="row"><Do name="id_decide" values={{ id: r.id, action: 'approve' }} label="Approve" done="Approved. The renter was emailed and can pay now." confirm={`Approve the ID of ${r.name}?`} />
          <details className="act"><summary className="btn btn--sm danger sm">Turn down</summary><Do name="id_decide" values={{ id: r.id, action: 'reject' }} label="Send to the renter" variant="danger sm" done="Turned down. The renter was emailed the reason."><label className="field"><span>What is wrong</span><select name="code" required defaultValue=""><option value="">Choose</option>{d.fixes.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}<option value="other">Something else (write it)</option></select><small>The renter gets the exact fix, and is asked only for the picture that was wrong.</small></label>
            <label className="field"><span>In your words (the renter reads it)</span><input type="text" name="reason" maxLength={200} placeholder="Only needed for something else" /></label></Do></details></div>] : []), r.removed_on ? day(r.removed_on) : r.remove_on ? `Planned ${day(r.remove_on)}` : '', String(r.views)])} />
  </>);
}
