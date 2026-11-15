import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { currentAccount } from '@/server/account';
import { qrMatrix } from '@/lib/qr';

// Printable item labels (YP-21): a sheet of 12 per letter page, each with its QR code, the item and its code.
export const dynamic = 'force-dynamic';
interface U { listing_id: string; title: string; n: number; code: string; units: number }
export async function GET(req: Request) {
  const a = await currentAccount();
  if (!a) return new Response('Sign in to print labels.', { status: 403 });
  const listing = new URL(req.url).searchParams.get('listing') ?? '';
  const units = await api<U[]>('units_mine', { account_id: a.id, listing_id: /^[0-9a-f-]{36}$/.test(listing) ? listing : null });
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create(); const font = await doc.embedFont(StandardFonts.Helvetica); const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle('Item labels'); const base = appUrl().replace(/\/$/, '');
  const W = 612, H = 792, cols = 3, rows = 4, cw = (W - 72) / cols, ch = (H - 72) / rows;
  let page = doc.addPage([W, H]);
  units.forEach((u, i) => {
    if (i && i % (cols * rows) === 0) page = doc.addPage([W, H]);
    const k = i % (cols * rows), x0 = 36 + (k % cols) * cw, y0 = H - 36 - (Math.floor(k / cols) + 1) * ch;
    page.drawRectangle({ x: x0 + 4, y: y0 + 4, width: cw - 8, height: ch - 8, borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 0.5 });
    const m = qrMatrix(`${base}/u/${u.code}`); const mod = Math.min(110, cw - 40) / m.length, qx = x0 + (cw - mod * m.length) / 2, qy = y0 + ch - 20 - mod * m.length;
    m.forEach((row, y) => row.forEach((dark, x) => { if (dark) page.drawRectangle({ x: qx + x * mod, y: qy + (m.length - 1 - y) * mod, width: mod, height: mod, color: rgb(0, 0, 0) }); }));
    const title = (u.title || 'Item').replace(/[^\x20-\x7E]/g, '').slice(0, 30);
    page.drawText(title, { x: x0 + 12, y: qy - 16, size: 9, font: bold });
    page.drawText(`${u.code}${u.units > 1 ? `  (unit ${u.n})` : ''}`, { x: x0 + 12, y: qy - 30, size: 11, font });
    page.drawText('Scan at pickup and return', { x: x0 + 12, y: qy - 44, size: 8, font, color: rgb(0.35, 0.35, 0.35) });
  });
  if (!units.length) page.drawText('No items to label yet.', { x: 72, y: H - 100, size: 14, font });
  return new Response(Buffer.from(await doc.save()), { headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="item-labels.pdf"', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
