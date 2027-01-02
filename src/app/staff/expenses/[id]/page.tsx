import Link from 'next/link';
import { notFound } from 'next/navigation';
import { paidBy } from '@/features/money/words';
import { Do } from '@/features/staff/ui';
import { ReceiptUpload } from '@/features/uploads/parts';
import { day, money, when } from '@/lib/format';
import { asStaff, requireStaff } from '@/server/staff';

// One expense: its receipt, who paid, and paying them back.
export const dynamic = 'force-dynamic';
interface E { id: string; number: string; spent_on: string; vendor: string; what: string; account: string; amount_cents: number; tax_cents: number; by_staff: boolean; staff: string | null; paid_back_on: string | null; paid_back_by: string | null; has_receipt: boolean; receipt_type: string | null; by: string | null; created_at: string; voided_at: string | null; void_why: string | null }
export default async function OneExpense({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireStaff(`/staff/expenses/${id}`);
  const e = /^[0-9a-f-]{36}$/.test(id) ? await asStaff<E | null>('staff_read', 'expenses', { id }) : null;
  if (!e) notFound();
  const file = `/staff/file?kind=receipt&id=${id}`;
  return (<div className="stack">
    <p><Link href="/staff/expenses">All expenses</Link></p>
    <h1>{e.number}: {e.vendor}</h1>
    <dl className="kv"><dt>What for</dt><dd>{e.what}</dd><dt>Kind of cost</dt><dd>{e.account}</dd><dt>Day</dt><dd>{day(e.spent_on)}</dd><dt>Amount</dt><dd>{money(e.amount_cents)}{e.tax_cents ? `, with ${money(e.tax_cents)} GST/HST` : ''}</dd>
      <dt>Who paid</dt><dd>{paidBy({ ...e, voided: !!e.voided_at }, day)}{e.paid_back_by ? ` (marked by ${e.paid_back_by})` : ''}</dd><dt>Written down</dt><dd>{[e.by, when(e.created_at)].filter(Boolean).join(', ')}</dd></dl>
    {e.voided_at ? <p className="note bad">Taken off {when(e.voided_at)}: {e.void_why}</p> : null}
    <section className="card stack" data-testid="receipt"><h2 style={{ marginTop: 0 }}>Receipt</h2>
      {e.has_receipt ? <p>{e.receipt_type === 'application/pdf' ? null : <a href={file}><img src={file} alt={`Receipt of ${e.vendor}`} style={{ maxWidth: '100%', maxHeight: 420 }} /></a>} <a href={file} target="_blank" rel="noreferrer">Open the receipt</a></p> : <p className="muted">No receipt yet.</p>}
      {e.voided_at ? null : <ReceiptUpload expense={id} again={e.has_receipt} />}</section>
    {e.by_staff && !e.paid_back_on && !e.voided_at ? <div className="card"><Do name="expense_do" values={{ do: 'paid_back', id }} label="It is paid back" confirm={`Did ${e.staff ?? 'the team member'} get ${money(e.amount_cents)} from us?`} done="Marked as paid back."><p className="small muted">Send the money first. This only writes it down.</p>
      <label className="field"><span>Day it was paid back</span><input name="day" type="date" /></label></Do></div> : null}
    {!e.voided_at && !e.paid_back_on ? <details className="card"><summary><strong>Take it off</strong></summary><Do name="expense_do" values={{ do: 'void', id }} label="Take it off" variant="ghost sm" confirm="Take this expense off the books?" done="Taken off. The line stays in the list."><label className="field"><span>Why</span><input name="reason" required minLength={5} maxLength={300} /></label></Do></details> : null}
  </div>);
}
