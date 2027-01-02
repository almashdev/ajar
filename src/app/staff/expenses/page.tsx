import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';
import { paidBy, type Expenses } from '@/features/money/words';

// What Ajar spends (0290): each expense with its receipt, who paid and whether they have it back, and the subscriptions. Every one goes to the books.
export const dynamic = 'force-dynamic';
export default async function ExpensesPage() {
  await requireStaff('/staff/expenses');
  const d = await asStaff<Expenses>('staff_read', 'expenses');
  const fields = (when: string) => <div className="grid2">
    <label className="field"><span>Paid to</span><input name="vendor" required minLength={2} maxLength={120} autoComplete="off" /></label>
    <label className="field"><span>What for</span><input name="what" required minLength={2} maxLength={200} autoComplete="off" /></label>
    <label className="field"><span>Kind of cost</span><select name="account" required defaultValue=""><option value="" disabled>Choose one</option>{d.accounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</select></label>
    <label className="field"><span>Amount with tax (CAD)</span><input name="amount" required inputMode="decimal" /></label>
    <label className="field"><span>GST/HST in it</span><input name="tax" inputMode="decimal" placeholder="0" /></label>
    <label className="field"><span>{when}</span><input name="day" type="date" required defaultValue={d.today} /></label>
    <label className="field"><span>Who paid</span><select name="staff_id" defaultValue=""><option value="">Ajar</option>{d.staff.map((s) => <option key={s.id} value={s.id}>{s.name} (to pay back)</option>)}</select></label>
  </div>;
  return (<>
    <h1>Expenses</h1>
    <ul className="stats"><li><strong>{money(d.month_cents)}</strong> spent this month</li><li><strong>{money(d.owed.reduce((n, o) => n + o.cents, 0))}</strong> to pay back to the team</li><li><strong>{d.no_receipt}</strong> without a receipt</li></ul>
    {d.owed.length ? <p className="small muted">To pay back: {d.owed.map((o) => `${o.name} ${money(o.cents)}`).join(', ')}.</p> : null}
    <details className="card" data-testid="expense-new" open={!d.rows.length || undefined}><summary><strong>Add an expense</strong></summary>
      <Do name="expense_do" values={{ do: 'add' }} label="Save and add the receipt" done="Saved. Add the receipt now.">{fields('Day it was paid')}<label className="check"><input type="checkbox" name="anyway" /> <span>Record it anyway</span> <small>The same amount on the same day is another one.</small></label></Do></details>
    <h2>Subscriptions</h2>
    <Table label="Subscriptions" head={['Paid to', 'Kind', 'Amount', 'Next', '']} empty="No subscriptions yet." ids={d.plans.map((p) => p.id)} rows={d.plans.map((p) => [<span key="v">{p.vendor}<br /><span className="small muted">{p.what}</span></span>, p.account, `${money(p.amount_cents)} a ${p.every}${p.staff ? `, ${p.staff} pays` : ''}`,
      <span key="n" className={p.due ? 'badge bad' : undefined}>{day(p.next_on)}</span>, <div key="d" className="stack">
        <Do name="expense_do" values={{ do: 'plan_record', id: p.id }} label="Record this payment" variant="ghost sm" done="Recorded. Add the receipt now."><label className="field"><span>Amount, if it was another one</span><input name="amount" inputMode="decimal" placeholder={(p.amount_cents / 100).toFixed(2)} /></label></Do>
        <Do name="expense_do" values={{ do: 'plan_end', id: p.id }} label="It has ended" variant="ghost sm" confirm={`Take ${p.vendor} off the list?`} done="Off the list. What was recorded stays." /></div>])} />
    <details className="card" data-testid="plan-new"><summary><strong>Add a subscription</strong></summary>
      <Do name="expense_do" values={{ do: 'plan_add' }} label="Add the subscription" done="Added. Record each payment here when it is made.">{fields('Next paid on')}<label className="field"><span>How often</span><select name="every"><option value="month">Every month</option><option value="year">Every year</option></select></label></Do></details>
    <h2>All expenses</h2>
    <Table label="Expenses" head={['Number', 'Day', 'Paid to', 'Kind', 'Amount', 'Who paid', 'Receipt']} empty="No expenses yet." ids={d.rows.map((e) => e.id)} rows={d.rows.map((e) => [<Link key="n" href={`/staff/expenses/${e.id}`}>{e.number}</Link>, day(e.spent_on), `${e.vendor}: ${e.what}`, e.account, money(e.amount_cents), paidBy(e, day), e.has_receipt ? 'Yes' : e.voided ? '' : <span key="r" className="badge">Missing</span>])} />
  </>);
}
