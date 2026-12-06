import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day } from '@/lib/format';
import { VIEWS, isDay, isView, ledgerTables } from '@/features/staff/ledger';

// Accounting (the in-house ledger): every money event is posted as a balanced entry within a minute. Finance and Admin
// read the trial balance, P&L, balance sheet, general ledger, GST/HST return and payouts owed, write manual entries,
// close months and download any view as CSV or PDF for the accountant.
export const dynamic = 'force-dynamic';
type R = Record<string, unknown>;
const LINES = [1, 2, 3, 4];
export default async function Accounting({ searchParams }: { searchParams: Promise<{ view?: string; from?: string; to?: string; account?: string }> }) {
  const st = await requireStaff('/staff/accounting');
  const sp = await searchParams;
  const view = isView(sp.view ?? '') ? sp.view! : 'tb';
  const q = { view, ...(isDay(sp.from ?? '') ? { from: sp.from } : {}), ...(isDay(sp.to ?? '') ? { to: sp.to } : {}), ...(sp.account && /^\d{4}$/.test(sp.account) ? { account: sp.account } : {}) };
  let d: R | null = null, error = '';
  try { d = await asStaff<R>('staff_read', 'accounting', q); } catch (e) { error = e instanceof Error ? e.message : 'The books could not be read.'; }
  const qs = (k: string, more: Record<string, string> = {}) => new URLSearchParams({ view: k, from: String(d?.from ?? ''), to: String(d?.to ?? ''), ...more }).toString();
  const accounts = Array.isArray(d?.accounts) ? (d.accounts as Array<{ code: string; name: string }>) : [];
  const periods = Array.isArray(d?.periods) ? (d.periods as Array<{ month: string; closed_at: string; by: string | null }>) : [];
  return (<>
    <h1>Accounting</h1>
    <p className="muted">Ajar keeps its own books. Every payment, refund, payout, platform fee, chargeback and wallet credit is posted as a balanced entry within a minute, once. Amounts are in {String(d?.currency ?? 'CAD')}.</p>
    <nav className="row" aria-label="Accounting views">{Object.entries(VIEWS).map(([k, label]) => <Link key={k} className={`btn btn--primary btn--sm sm ${k === view ? '' : 'ghost'}`} href={`/staff/accounting?${qs(k)}`} aria-current={k === view ? 'page' : undefined}>{label}</Link>)}</nav>
    <form className="row" method="get" action="/staff/accounting" style={{ alignItems: 'flex-end' }}>
      <input type="hidden" name="view" value={view} />
      {view === 'tb' || view === 'bs' ? null : <label className="field"><span>From</span><input type="date" name="from" defaultValue={String(d?.from ?? '')} /></label>}
      <label className="field"><span>{view === 'tb' || view === 'bs' ? 'As of' : 'To'}</span><input type="date" name="to" defaultValue={String(d?.to ?? '')} /></label>
      {view === 'gl' ? <label className="field"><span>Account (blank: all)</span><input name="account" inputMode="numeric" maxLength={4} defaultValue={sp.account ?? ''} placeholder="2000" /></label> : null}
      <div><button className="btn btn--primary btn--sm sm">Show</button></div>
      {d ? <><a className="btn btn--ghost btn--sm ghost sm" href={`/staff/accounting/export?${qs(view, { format: 'csv', ...(sp.account ? { account: sp.account } : {}) })}`} data-testid="ledger-csv">Download CSV</a>
        <a className="btn btn--ghost btn--sm ghost sm" href={`/staff/accounting/export?${qs(view, { format: 'pdf', ...(sp.account ? { account: sp.account } : {}) })}`}>Download PDF</a></> : null}
    </form>
    {error ? <p className="note bad" role="alert">{error}</p> : null}
    {d && view === 'journal' && Number(d.problems) > 0 ? <p className="note bad" role="alert">{Number(d.problems)} money events could not be posted. They are on the to do list for Finance.</p> : null}
    {d ? ledgerTables(d).map((x) => <section key={x.title}><h2>{x.title}</h2><Table label={x.title} head={x.head} rows={x.rows} empty="Nothing in this period." /></section>) : null}
    {d && view === 'journal' ? <>
      <h2>Write a manual entry</h2>
      <p className="small muted">For what the platform does not post itself: bank fees, GST/HST paid on bills (account 1300), a remittance to the CRA, an opening balance. Debits must equal credits. Entries are never changed; reverse one instead.</p>
      <Do name="ledger_entry" label="Post the entry" done="Posted.">
        <div className="row"><label className="field"><span>Date</span><input type="date" name="posted_on" /></label>
          <label className="field"><span>What it is for</span><input name="memo" required minLength={2} maxLength={300} /></label>
          <label className="field"><span>Reference (optional)</span><input name="ref" maxLength={80} /></label></div>
        {LINES.map((i) => <div className="row" key={i}><label className="field"><span>Account {i}</span><select name={`account_${i}`} defaultValue=""><option value="">None</option>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</select></label>
          <label className="field"><span>Debit {i}</span><input name={`debit_${i}`} inputMode="decimal" /></label><label className="field"><span>Credit {i}</span><input name={`credit_${i}`} inputMode="decimal" /></label></div>)}
      </Do>
      <h2>Reverse a manual entry</h2>
      <Do name="ledger_entry" label="Reverse it" done="Reversed with a new entry." confirm="Post a reversing entry?"><input type="hidden" name="action" value="reverse" />
        <label className="field"><span>Entry number</span><input name="id" inputMode="numeric" required /></label></Do>
      <h2>Close a month</h2>
      <p className="small muted">A closed month takes no manual entries; anything the platform posts for it lands on the first open day after. Close a month once the bank and Airwallex statements match.</p>
      <Do name="ledger_period" label="Close the month" done="Closed." confirm="Close this month?"><label className="field"><span>Month (any day in it)</span><input type="date" name="month" required /></label></Do>
      <Table label="Closed months" head={['Month', 'Closed', 'By']} empty="No month is closed yet." rows={periods.map((p) => [String(p.month).slice(0, 7), day(p.closed_at), p.by ?? ''])} />
      {st.role === 'admin' && periods.length ? <Do name="ledger_period" label="Reopen" done="Reopened."><input type="hidden" name="action" value="reopen" />
        <label className="field"><span>Month</span><select name="month">{periods.map((p) => <option key={p.month} value={p.month}>{String(p.month).slice(0, 7)}</option>)}</select></label></Do> : null}
    </> : null}
  </>);
}
