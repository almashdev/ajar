import { CallButton } from '@/features/staff/CallButton';
import { LEAD_STATE, plainWords, sayState } from '@/features/staff/words';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { asStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { when } from '@/lib/format';
import { LeadEmailBox } from '@almash/kit/ui/lead-email-box';
import '@almash/kit/ui/lead-email.css';
import { emailLead } from '@/server/actions/staff';

interface Lead { id: string; created_at: string; status: string; source: string; form: string; path: string | null; name: string | null; email: string | null; phone: string | null; message: string | null; owner_id: string | null; next_step: string | null;
  notes: Array<{ at: string; body: string; author: string | null }>; staff: Array<{ id: string; name: string }> }
export default async function LeadDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const l = await asStaff<Lead | null>('staff_read', 'lead', { id });
  if (!l) notFound();
  return (
    <>
      <p><Link href="/staff/leads">All leads</Link></p>
      <h1>{l.name ?? 'Lead'}</h1>
      <div className="grid2">
        <div className="card"><dl className="kv"><dt>Email</dt><dd>{l.email ? <LeadEmailBox to={l.email} send={emailLead.bind(null, l.id)} /> : 'None'}</dd><dt>Phone</dt><dd>{l.phone ? <>{l.phone} <CallButton kind="lead" id={l.id} /></> : 'None'}</dd>
          <dt>From</dt><dd>{plainWords(l.form)} form{l.path ? ` on ${l.path}` : ''}</dd><dt>Came in</dt><dd>{when(l.created_at)}</dd><dt>Status</dt><dd>{sayState(LEAD_STATE, l.status)}</dd><dt>Next step</dt><dd>{l.next_step ?? 'None'}</dd></dl>
          {l.message ? <p style={{ whiteSpace: 'pre-line', marginTop: 12 }}>{l.message}</p> : null}</div>
        <div className="card stack">
          <Do name="lead_assign" values={{ id: l.id }} label="Assign" done="Assigned."><label className="field"><span>Owner</span><select name="staff_id" defaultValue={l.owner_id ?? ''}>{l.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></Do>
          <Do name="lead_status" values={{ id: l.id }} label="Save status" done="Saved."><label className="field"><span>Status</span><select name="status" defaultValue={l.status}>{['new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'spam'].map((s) => <option key={s} value={s}>{LEAD_STATE[s]}</option>)}</select></label>
            <label className="field"><span>Next step</span><input type="text" name="next_step" maxLength={200} defaultValue={l.next_step ?? ''} /></label></Do>
        </div>
      </div>
      <h2>Notes</h2>
      {l.notes.length ? null : <p className="muted">No notes yet.</p>}
      <ul className="thread">{l.notes.map((n, i) => <li key={i}><small>{n.author ?? 'Staff'} · {when(n.at)}</small>{n.body}</li>)}</ul>
      <div className="card" style={{ marginTop: 14, maxWidth: 560 }}><Do name="lead_note" values={{ id: l.id }} label="Add note" done="Note added."><label className="field"><span>Note</span><textarea name="text" maxLength={2000} required /></label></Do></div>
    </>
  );
}
