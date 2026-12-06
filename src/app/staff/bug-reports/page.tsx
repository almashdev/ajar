import Link from 'next/link';
import { notFound } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { BUG_SEVERITY_LABEL, BUG_STATUS_LABEL } from '@almash/kit/src/bug-report/server.ts';
import { Table } from '@/features/staff/ui';
import { when } from '@/lib/format';
import { kitCall } from '@/server/bug-guide';
import { requireStaff } from '@/server/staff';

export const metadata = { title: 'Bug reports', robots: { index: false, follow: false } };
type Log = { at: string; kind: string; msg: string; status?: number };
type Row = { id: string; number: string; status: keyof typeof BUG_STATUS_LABEL; severity: keyof typeof BUG_SEVERITY_LABEL; page_path: string; happened: string; created_at: string; reporter: { name: string } | null;
  expected?: string | null; steps?: string | null; context?: Record<string, unknown>; client_logs?: Log[]; screenshots?: Array<{ path: string }>; admin_notes?: string | null; fixed_in?: string | null };

// Report a bug (0082, as the Almash site's staff portal has it): an Admin sees every report and sets its status (the hub's
// Admin inbox lists the new ones too); staff see their own. ?id= opens one.
export default async function BugReports({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const sp = await searchParams;
  const staff = await requireStaff('/staff/bug-reports');
  const admin = staff.role === 'admin';
  if (sp.id) {
    if (!/^[0-9a-f-]{36}$/.test(sp.id)) notFound();
    const b = await kitCall<Row>('bug_reports_read', { p_by: staff.id, p: { id: sp.id } }).catch(() => null);
    if (!b) notFound();
    async function save(fd: FormData) {
      'use server';
      const st = await requireStaff('/staff/bug-reports');
      await kitCall('bug_report_update', { p_by: st.id, p: { id: String(fd.get('id')), status: String(fd.get('status')), note: String(fd.get('note') ?? ''), fixed_in: String(fd.get('fixed_in') ?? '') } });
      revalidatePath('/staff/bug-reports');
    }
    return (
      <>
        <p className="small"><Link href="/staff/bug-reports">All bug reports</Link></p>
        <h1>{b.number}: {BUG_STATUS_LABEL[b.status]}</h1>
        <p className="small muted">{BUG_SEVERITY_LABEL[b.severity]}, from {b.reporter?.name ?? 'staff'}, {when(b.created_at)}, on {b.page_path}</p>
        <section className="card stack">
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{b.happened}</p>
          {b.expected ? <p><b>Expected:</b> {b.expected}</p> : null}
          {b.steps ? <pre style={{ whiteSpace: 'pre-wrap' }}>{b.steps}</pre> : null}
          {b.screenshots?.length ? <div className="row">{b.screenshots.map((_, n) => (
            <a key={n} href={`/api/bug-report?id=${b.id}&n=${n}`} target="_blank" rel="noreferrer"><img src={`/api/bug-report?id=${b.id}&n=${n}`} alt={`Picture ${n + 1} of ${b.number}`} loading="lazy" style={{ maxWidth: 256, maxHeight: 192, objectFit: 'contain', borderRadius: 8 }} /></a>))}</div> : null}
        </section>
        <h2>Last errors in the browser</h2>
        <Table label="Last errors in the browser" head={['When', 'Kind', 'Message']} empty="None were recorded." rows={(b.client_logs ?? []).map((l) => [when(l.at), `${l.kind}${l.status ? ` ${l.status}` : ''}`, l.msg])} />
        <h2>Browser</h2><pre className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(b.context ?? {}, null, 2)}</pre>
        {admin ? <form action={save} className="form card">
          <input type="hidden" name="id" value={b.id} />
          <label className="field"><span>Status</span><select name="status" defaultValue={b.status} data-guide="bug-report-status">{Object.entries(BUG_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="field"><span>Notes</span><textarea name="note" defaultValue={b.admin_notes ?? ''} maxLength={8000} /></label>
          <label className="field"><span>Fixed in</span><input type="text" name="fixed_in" maxLength={40} defaultValue={b.fixed_in ?? ''} /></label>
          <div><button type="submit" className="btn btn--primary" data-guide="bug-report-save">Save</button></div>
        </form> : null}
      </>
    );
  }
  const r = await kitCall<{ reports: Row[] }>('bug_reports_read', { p_by: staff.id, p: {} });
  return (
    <>
      <h1>Bug reports</h1>
      <p className="muted">{admin ? 'Everything staff sent with Report a bug, newest first. New ones are in the Almash hub inbox too.' : 'The bugs you reported, newest first, and where each one stands.'}</p>
      <Table label="Bug reports" head={['Report', 'How bad', 'What happened', 'Status', 'Sent']} empty="No bug reports yet."
        rows={r.reports.map((b) => [<Link key="n" href={`/staff/bug-reports?id=${b.id}`} data-guide="bug-report-row">{b.number}</Link>, BUG_SEVERITY_LABEL[b.severity], b.happened, BUG_STATUS_LABEL[b.status], when(b.created_at)])} />
    </>
  );
}
