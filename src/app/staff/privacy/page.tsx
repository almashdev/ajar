import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day } from '@/lib/format';

// Privacy requests (YP-19): copies of data and deletions, answered within 30 days (setting). Support and Admin act;
// the export link goes only to the member; a deletion keeps money records without the person.
interface R { id: string; kind: 'export' | 'delete'; status: string; due_at: string; created_at: string; done_at: string | null; note: string | null; name: string; email?: string; account_id?: string; days_left?: number }
const KIND = { export: 'Copy of their data', delete: 'Delete their account' };
export default async function Privacy() {
  const st = await requireStaff('/staff/privacy');
  const p = await asStaff<{ open: R[]; recent: R[] }>('staff_read', 'privacy');
  const can = st.role === 'admin' || st.role === 'support';
  return (<>
    <h1>Privacy requests</h1>
    <p className="muted">Answer each one before its due date. A copy is built from the member&rsquo;s own records only. A deletion waits until their open rentals close and keeps payment records without their name.</p>
    <Table label="Open privacy requests" empty="No open privacy requests." head={['Member', 'Asked for', 'Asked', 'Due', ...(can ? ['Answer'] : [])]} ids={p.open.map((r) => r.id)} rows={p.open.map((r) => [
      <span key="m"><Link href={`/staff/accounts/${r.account_id}`}>{r.name}</Link><br /><span className="small muted">{r.email}</span></span>, KIND[r.kind], day(r.created_at),
      <span key="d" className={r.days_left !== undefined && r.days_left < 5 ? 'badge bad' : ''}>{day(r.due_at)} ({r.days_left} days)</span>,
      ...(can ? [<div key="a" className="stack">
        <Do name="privacy_decide" values={{ id: r.id, do: 'complete' }} label={r.kind === 'export' ? 'Send the download link' : 'Delete the account now'} done={r.kind === 'export' ? 'Sent. The link works for 7 days.' : 'Deleted. The member was emailed.'}
          confirm={r.kind === 'delete' ? 'Delete this account? Personal details are removed for good. Payment records stay without the name.' : undefined} />
        <Do name="privacy_decide" values={{ id: r.id, do: 'decline' }} label="Decline" variant="ghost sm" done="Declined. The member was emailed the reason.">
          <label className="field"><span>Reason the member reads</span><input name="reason" minLength={10} maxLength={500} required /></label></Do></div>] : [])])} />
    <h2>Recently answered</h2>
    <Table label="Answered privacy requests" empty="Nothing answered yet." head={['Member', 'Asked for', 'Result', 'When']} rows={p.recent.map((r) => [r.name, KIND[r.kind], r.status === 'done' ? 'Done' : r.status === 'declined' ? `Declined: ${r.note ?? ''}` : 'Withdrawn by the member', r.done_at ? day(r.done_at) : ''])} />
  </>);
}
