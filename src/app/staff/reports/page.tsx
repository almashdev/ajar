import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Table } from '@/features/staff/ui';
import { REPORTS, isDay, isReport, reportTables } from '@/features/staff/reports';

// Marketplace reports (YP-30): sales, listing performance, inventory, listers and members for a period, each with a
// spreadsheet export of the same tables. Admin, Finance, Marketing and Support read them.
export const dynamic = 'force-dynamic';
export default async function Reports({ searchParams }: { searchParams: Promise<{ report?: string; from?: string; to?: string }> }) {
  await requireStaff('/staff/reports');
  const sp = await searchParams;
  const report = isReport(sp.report ?? '') ? sp.report! : 'sales';
  const q = { report, ...(isDay(sp.from ?? '') ? { from: sp.from } : {}), ...(isDay(sp.to ?? '') ? { to: sp.to } : {}) };
  let d: Record<string, unknown> | null = null, error = '';
  try { d = await asStaff<Record<string, unknown>>('staff_read', 'reports', q); } catch (e) { error = e instanceof Error ? e.message : 'The report could not be read.'; }
  const qs = (k: string) => new URLSearchParams({ report: k, from: String(d?.from ?? ''), to: String(d?.to ?? '') }).toString();
  return (<>
    <h1>Reports</h1>
    <p className="muted">Paid rentals in the period you choose (the last 30 days unless you change it). Download any report as a spreadsheet.</p>
    <nav className="row" aria-label="Reports">{Object.entries(REPORTS).map(([k, label]) => <Link key={k} className={`btn btn--primary btn--sm sm ${k === report ? '' : 'ghost'}`} href={`/staff/reports?${qs(k)}`} aria-current={k === report ? 'page' : undefined}>{label}</Link>)}</nav>
    <form className="row" method="get" action="/staff/reports" style={{ alignItems: 'flex-end' }}>
      <input type="hidden" name="report" value={report} />
      <label className="field"><span>From</span><input type="date" name="from" defaultValue={String(d?.from ?? '')} /></label>
      <label className="field"><span>To</span><input type="date" name="to" defaultValue={String(d?.to ?? '')} /></label>
      <div><button className="btn btn--primary btn--sm sm">Show</button></div>
      {d ? <a className="btn btn--ghost btn--sm ghost sm" href={`/staff/reports/export?${qs(report)}`} data-testid="report-export">Download the spreadsheet</a> : null}
    </form>
    {error ? <p className="note bad" role="alert">{error}</p> : null}
    {d ? reportTables(d).map((t) => <section key={t.title}><h2>{t.title}</h2><Table label={t.title} head={t.head} rows={t.rows} list={{ tools: false }} empty="Nothing in this period." /></section>) : null}
  </>);
}
