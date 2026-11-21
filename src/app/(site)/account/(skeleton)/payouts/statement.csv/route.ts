import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';

// The lister's statement as a spreadsheet: every paid rental with the rental price, Ajar's commission and what they
// keep, and the payout state. Never the renter's fee or details. Cells a spreadsheet would read as a formula are text.
export const dynamic = 'force-dynamic';
const cell = (v: unknown) => { const t = String(v ?? ''); const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
interface B { rows: Array<{ number: string; title: string; start_date: string; end_date: string; rental_cents: number; commission_cents: number; earnings_cents: number; state: string }>; charges?: Array<{ at: string; what: string; amount_cents: number; paid_with: string }> }
export async function GET() {
  const a = await currentAccount();
  if (!a) return new Response('Not found', { status: 404 });
  const b = await api<B>('balance', { account_id: a.id });
  const d = (c: number) => (c / 100).toFixed(2);
  const lines = [['Rental', 'Item', 'Pickup', 'Return', 'Rental price', 'Ajar commission', 'You keep', 'Payout'].join(','),
    ...b.rows.map((r) => [r.number, r.title, r.start_date, r.end_date, d(r.rental_cents), d(r.commission_cents), d(r.earnings_cents), r.state].map(cell).join(','))];
  if (b.charges?.length) lines.push('', ['Date', 'Paid to Ajar for', 'Amount', 'Paid with'].join(','), ...b.charges.map((c) => [c.at.slice(0, 10), c.what, d(c.amount_cents), c.paid_with].map(cell).join(',')));
  return new Response(lines.join('\r\n') + '\r\n', { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="ajar-statement.csv"', 'cache-control': 'private, no-store' } });
}
