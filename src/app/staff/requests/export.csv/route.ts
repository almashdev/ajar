import { fileStaff } from '@/server/mobile-views/staff/files';
import { door } from '@/lib/db/repo';
import type { StaffRequest } from '../page';

// The rentals list as a spreadsheet (CSV), with the same filters as the page and the same role checks in the
// database. Cells that a spreadsheet would read as a formula are written as text.
export const dynamic = 'force-dynamic';
const cell = (v: unknown) => { const t = String(v ?? ''); const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export async function GET(req: Request) {
  const s = await fileStaff(req);
  if (!s) return new Response('Not found', { status: 404 });
  const u = new URL(req.url);
  const rows = await door<StaffRequest[]>(s.id, 'staff_read', 'requests', { status: (u.searchParams.get('status') ?? '').slice(0, 20), q: (u.searchParams.get('q') ?? '').slice(0, 80) });
  const head = ['Number', 'Status', 'Item', 'First day', 'Last day', 'Units', 'Rental', 'Renter pays', 'Lister keeps', 'Paid at', 'Sent'];
  const lines = rows.map((r) => [r.number, r.status, r.title, r.start_date, r.end_date, r.units, (r.subtotal_cents / 100).toFixed(2), ((r.total_cents ?? r.subtotal_cents) / 100).toFixed(2), ((r.lister_earnings_cents ?? 0) / 100).toFixed(2), r.paid_at ?? '', r.created_at].map(cell).join(','));
  return new Response([head.join(','), ...lines].join('\r\n') + '\r\n', { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="ajar-rentals.csv"', 'cache-control': 'private, no-store' } });
}
