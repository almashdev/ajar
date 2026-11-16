import { door, said } from '@/lib/db/repo';
import { currentStaff } from '@/server/staff';
import { VIEWS, isDay, isView, ledgerCsv, ledgerTables, type LedgerTable } from '@/features/staff/ledger';

// A ledger view for the accountant, as CSV or PDF: the same read and tables as the Accounting page. The database checks
// the role (Finance or Admin); nothing is cached.
export const dynamic = 'force-dynamic';

async function pdf(title: string, sub: string, tables: LedgerTable[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica); const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(title);
  const W = 792, H = 612, M = 36, size = 8, lh = 12;  // letter, landscape
  const clean = (v: string) => v.replace(/[^\x20-\x7E]/g, '');
  let page = doc.addPage([W, H]); let y = H - M;
  const line = (cells: string[], f = font, widths: number[]) => {
    if (y < M + lh) { page = doc.addPage([W, H]); y = H - M; }
    let x = M;
    cells.forEach((c, i) => { const w = widths[i] ?? 60; let s = clean(c); while (s && f.widthOfTextAtSize(s, size) > w - 4) s = s.slice(0, -1); page.drawText(s, { x, y, size, font: f }); x += w; });
    y -= lh;
  };
  page.drawText(clean(title), { x: M, y, size: 14, font: bold }); y -= 18;
  page.drawText(clean(sub), { x: M, y, size: 9, font, color: rgb(0.35, 0.35, 0.35) }); y -= 22;
  for (const t of tables) {
    const rest = (W - 2 * M - 70) / Math.max(t.head.length - 1, 1);
    const w = t.head.map((_, i) => (i === 0 ? 70 : rest));
    y -= 6; line([t.title], bold, [W - 2 * M]); line(t.head, bold, w);
    for (const r of t.rows) line(r, font, w);
  }
  return doc.save();
}

export async function GET(req: Request) {
  const s = await currentStaff();
  if (!s) return new Response('Sign in to continue.', { status: 401 });
  const u = new URL(req.url).searchParams;
  const view = u.get('view') ?? '';
  if (!isView(view)) return new Response('Choose a view.', { status: 404 });
  const p = { view, ...(isDay(u.get('from') ?? '') ? { from: u.get('from') } : {}), ...(isDay(u.get('to') ?? '') ? { to: u.get('to') } : {}), ...(/^\d{4}$/.test(u.get('account') ?? '') ? { account: u.get('account') } : {}) };
  try {
    const d = await door<Record<string, unknown>>(s.id, 'staff_read', 'accounting', p);
    const name = `ajar-${VIEWS[view].toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${String(d.from)}-to-${String(d.to)}`;
    const head = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
    if (u.get('format') === 'pdf') {
      const body = await pdf(`Ajar: ${VIEWS[view]}`, `${view === 'tb' || view === 'bs' ? `As of ${String(d.to)}` : `${String(d.from)} to ${String(d.to)}`}, in ${String(d.currency)}`, ledgerTables(d));
      return new Response(Buffer.from(body), { headers: { ...head, 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${name}.pdf"` } });
    }
    return new Response(ledgerCsv(ledgerTables(d, true)), { headers: { ...head, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}.csv"` } });
  } catch (e) { return new Response(said(e, 'The books could not be read.'), { status: 422 }); }
}
