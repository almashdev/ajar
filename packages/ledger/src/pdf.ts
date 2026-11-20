import type { LedgerTable } from './index.ts';

// @almash/ledger: a report as a PDF for the accountant (letter, landscape, one table after another). pdf-lib is loaded
// only when a PDF is asked for.
export async function ledgerPdf(title: string, sub: string, tables: LedgerTable[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica); const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(title);
  const W = 792, H = 612, M = 36, size = 8, lh = 12;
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
