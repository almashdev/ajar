import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';

// Business accounts (YP-42): approve companies, set their net days and credit limit, hold or close them, issue an
// invoice early and record what a company paid. Finance and Admin act; the database refuses other roles.
export const dynamic = 'force-dynamic';
interface Co { id: string; name: string; legal_name: string | null; tax_number: string | null; billing_email: string; net_days: number; credit_limit_cents: number; open_cents: number; status: string; created_at: string; members: number; owner: string | null; note: string | null; to_invoice: number }
interface Inv { id: string; number: string; company: string; issued_at: string; due_on: string; total_cents: number; currency: string; status: string; paid_at: string | null; overdue: boolean }
interface D { defaults: { net_days: number; credit_cents: number }; rows: Co[]; invoices: Inv[] }
const STATUS: Record<string, string> = { pending: 'Waiting for approval', approved: 'Approved', on_hold: 'On hold', closed: 'Closed' };
export default async function Companies() {
  const st = await requireStaff('/staff/companies');
  const d = await asStaff<D>('staff_read', 'companies');
  const can = st.role === 'admin' || st.role === 'finance';
  const open = d.invoices.filter((i) => i.status === 'open');
  return (<>
    <h1>Business accounts</h1>
    <p className="muted">One invoice a month, issued on the 1st. A company 15 days overdue is on hold until it pays.</p>
    <Table label="Companies" head={['Company', 'Owner', 'Tax number', 'Team', 'State', 'Terms', 'Unpaid', 'Since']} empty="No business accounts yet."
      ids={d.rows.map((r) => r.id)} rows={d.rows.map((c) => [`${c.name}${c.legal_name ? ` (${c.legal_name})` : ''}`, c.owner ?? '', c.tax_number ?? '', String(c.members), `${STATUS[c.status] ?? c.status}${c.note ? `: ${c.note}` : ''}`,
        `Net ${c.net_days}, limit ${money(c.credit_limit_cents)}`, `${money(c.open_cents)}${c.to_invoice ? `, ${c.to_invoice} to invoice` : ''}`, day(c.created_at)])} />
    {can && d.rows.length ? <>
      <h2>Approve or change terms</h2>
      <Do name="company_decide" label="Save" done="Saved. The company was emailed if it was just approved.">
        <div className="row"><label className="field"><span>Company</span><select name="id">{d.rows.map((c) => <option key={c.id} value={c.id}>{c.name} ({STATUS[c.status]})</option>)}</select></label>
          <label className="field"><span>Do</span><select name="action" defaultValue="approve"><option value="approve">Approve with these terms</option><option value="terms">Change terms only</option></select></label>
          <label className="field"><span>Net days</span><input name="net_days" type="number" inputMode="numeric" min={0} max={120} defaultValue={String(d.defaults.net_days)} /></label>
          <label className="field"><span>Credit limit</span><input name="credit" inputMode="decimal" defaultValue={String(d.defaults.credit_cents / 100)} /></label></div></Do>
      <h2>Hold, close, reopen or invoice now</h2>
      <Do name="company_decide" label="Do it" done="Done.">
        <div className="row"><label className="field"><span>Company</span><select name="id">{d.rows.map((c) => <option key={c.id} value={c.id}>{c.name} ({STATUS[c.status]})</option>)}</select></label>
          <label className="field"><span>Do</span><select name="action" defaultValue="hold"><option value="hold">Put on hold</option><option value="reopen">Reopen</option><option value="close">Close</option><option value="issue">Issue the invoice now</option></select></label>
          <label className="field"><span>Note (shown to staff)</span><input name="note" maxLength={500} /></label></div></Do>
    </> : null}
    <h2>Invoices</h2>
    <Table label="Invoices" head={['Invoice', 'Company', 'Issued', 'Due', 'Total', 'State']} empty="No invoices yet."
      ids={d.invoices.map((r) => r.id)} rows={d.invoices.map((i) => [i.number, i.company, day(i.issued_at), day(i.due_on), money(i.total_cents, i.currency), i.status === 'paid' ? `Paid ${day(i.paid_at)}` : i.status === 'void' ? 'Cancelled' : i.overdue ? 'Overdue' : 'Open'])} />
    {can && open.length ? <><h2>Record a payment</h2>
      <Do name="company_paid" label="Record the payment" done="Recorded. The rentals on it are paid and the company was emailed." confirm="Record this invoice as paid in full?">
        <div className="row"><label className="field"><span>Invoice</span><select name="id">{open.map((i) => <option key={i.id} value={i.id}>{i.number}, {i.company}, {money(i.total_cents, i.currency)}</option>)}</select></label>
          <label className="field"><span>Paid by</span><select name="method" defaultValue="bank"><option value="bank">Bank transfer</option><option value="etransfer">E-transfer</option><option value="cheque">Cheque</option><option value="other">Other</option></select></label>
          <label className="field"><span>Note</span><input name="note" maxLength={300} /></label></div>
        <label className="check"><input type="checkbox" name="anyway" /> <span>Record it anyway</span> <small>It is not the one a bank email is about.</small></label></Do></> : null}
  </>);
}
