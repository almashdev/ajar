import { door, said } from '@/lib/db/repo';
import { fileStaff } from '@/server/mobile-views/staff/files';
import { xlsx } from '@/lib/xlsx';
import { REPORTS, isDay, isReport, reportTables } from '@/features/staff/reports';

// A report as a spreadsheet (YP-30): the same read and tables as the reports page, one sheet per table. The database
// checks the role; nothing is cached.
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const s = await fileStaff(req);
  if (!s) return new Response('Sign in to continue.', { status: 401 });
  const u = new URL(req.url).searchParams;
  const report = u.get('report') ?? '';
  if (!isReport(report)) return new Response('Choose a report.', { status: 404 });
  const p = { report, ...(isDay(u.get('from') ?? '') ? { from: u.get('from') } : {}), ...(isDay(u.get('to') ?? '') ? { to: u.get('to') } : {}) };
  try {
    const d = await door<Record<string, unknown>>(s.id, 'staff_read', 'reports', p);
    const book = xlsx(reportTables(d, true).map((t) => ({ name: t.title, rows: [t.head, ...t.rows] })));
    const name = `ajar-${REPORTS[report].toLowerCase().replace(/\s+/g, '-')}-${String(d.from)}-to-${String(d.to)}.xlsx`;
    return new Response(Buffer.from(book), { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' } });
  } catch (e) { return new Response(said(e, 'The report could not be made.'), { status: 422 }); }
}
