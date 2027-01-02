import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StatementView } from '@/features/money/StatementView';
import { monthName, type Statement } from '@/features/money/words';
import { Do } from '@/features/staff/ui';
import { when } from '@/lib/format';
import { asStaff, requireStaff } from '@/server/staff';

// One statement, as the lister reads it. A draft is checked, gets a note if it needs one, and is sent.
export const dynamic = 'force-dynamic';
type S = Statement & { account_id: string; email: string; approved_by: string | null };
export default async function OneStatement({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireStaff(`/staff/statements/${id}`);
  const s = /^[0-9a-f-]{36}$/.test(id) ? await asStaff<S | null>('staff_read', 'statements', { id }) : null;
  if (!s) notFound();
  return (<div className="stack">
    <p><Link href="/staff/statements">All statements</Link></p>
    <h1>{s.lister}, {monthName(s.month)}</h1>
    <p className="small muted">{s.sent_at ? `Sent ${when(s.sent_at)}${s.approved_by ? `, approved by ${s.approved_by}` : ''}. ` : 'A draft: only the team sees it. '}<Link href={`/staff/accounts/${s.account_id}`}>Open the account</Link></p>
    {s.status === 'draft' ? <div className="row"><Do name="statement_do" values={{ do: 'send', id }} label="Approve and send" confirm={`Send this statement to ${s.email}?`} done="Sent. The lister has an email with a link to it." />
      <Do name="statement_do" values={{ do: 'again', id }} label="Draft it again" variant="ghost sm" done="Drafted again from what is in Ajar now." /></div> : null}
    <StatementView s={s} />
    {s.status === 'draft' ? <details className="card"><summary><strong>{s.note ? 'Change the note' : 'Add a note'}</strong></summary><Do name="statement_do" values={{ do: 'note', id }} label="Save the note" done="Saved."><label className="field"><span>Note (the lister reads it)</span><textarea name="note" maxLength={500} rows={3} defaultValue={s.note ?? ''} /></label></Do></details> : null}
  </div>);
}
