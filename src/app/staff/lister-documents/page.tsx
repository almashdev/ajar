import Link from 'next/link';
import { stop } from '@almash/kit/time';
import { Do } from '@/features/staff/ui';
import { DOC_STAFF, DOC_STATE, DOC_TONE, type StaffDoc } from '@/features/people/words';
import { day, when } from '@/lib/format';
import { asStaff, requireStaff } from '@/server/staff';

// What listers sent us: proof that an item is theirs, insurance, a registration (0291). Who waits comes first. Opening a file is logged.
export const dynamic = 'force-dynamic';
export default async function ListerDocuments({ searchParams }: { searchParams: Promise<{ on?: string }> }) {
  await requireStaff('/staff/lister-documents');
  const { on } = await searchParams, rows = await asStaff<StaffDoc[]>('staff_read', 'lister_documents');
  const first = [...rows.filter((d) => d.id === on), ...rows.filter((d) => d.id !== on)];
  return (<>
    <h1>Lister documents</h1>
    <p className="muted">Is it readable, in the name of the lister, and still good? Approve it, or send it back with what to change. The lister gets an email either way. Each opening of a file is in the log.</p>
    {first.length ? <div className="stack">{first.map((d) => <section key={d.id} data-row={d.id} className="card stack" data-testid="lister-doc-row" data-status={d.status}>
      <h2 style={{ margin: 0 }}>{DOC_STAFF[d.kind]} <span className={`badge ${DOC_TONE[d.status]}`}>{DOC_STATE[d.status]}</span></h2>
      <p style={{ margin: 0 }}><Link href={`/staff/accounts/${d.account_id}`}>{d.name}</Link>, sent {stop(when(d.sent_at))}{d.expires_on ? ` Good until ${stop(day(d.expires_on))}` : ''}{d.note ? ` ${d.note}` : ''}</p>
      {d.reviewed_at ? <p className="small muted">{d.by ? `${d.by}, ` : ''}{when(d.reviewed_at)}{d.reason ? `: ${d.reason}` : ''}</p> : null}
      {d.file ? <p><a href={`/staff/file?kind=listerdoc&id=${d.id}`} target="_blank" rel="noopener">Open the file</a></p> : null}
      {d.status === 'sent' ? <div className="row" style={{ alignItems: 'flex-start' }}><Do name="lister_document_decide" values={{ id: d.id, action: 'approve' }} label="Approve" done="Approved. The lister was emailed."><label className="field"><span>Last day it is good for{d.kind === 'insurance' ? '' : ' (when it has one)'}</span><input type="date" name="until" defaultValue={d.expires_on ?? ''} required={d.kind === 'insurance'} /></label></Do>
        <details className="act"><summary className="btn btn--sm danger sm">Send back</summary><Do name="lister_document_decide" values={{ id: d.id, action: 'return' }} label="Send it back" variant="danger sm" done="Sent back. The lister was emailed what to change."><label className="field"><span>What to change (the lister reads it)</span><input type="text" name="reason" required minLength={3} maxLength={300} /></label></Do></details></div> : null}
    </section>)}</div> : <p className="muted">No lister has sent a document yet.</p>}
  </>);
}
