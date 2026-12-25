import { api } from '@/lib/db/repo';
import { currentAccount } from '@/server/account';
import { toCsv } from '@/lib/csv';
import type { Earnings } from '@/features/listing/earnings';

// One year of a lister's earnings as a spreadsheet, for their own tax return: every line, then the total by currency.
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const a = await currentAccount();
  if (!a) return new Response('Not found', { status: 404 });
  const y = new URL(req.url).searchParams.get('year') ?? '';
  const e = await api<Earnings>('earnings', { account_id: a.id, year: /^20\d\d$/.test(y) ? y : '' });
  const d = (c: number) => (c / 100).toFixed(2);
  const totals = [...new Set(e.rows.map((r) => r.currency))].map((c) => { const of = e.rows.filter((r) => r.currency === c), s = (k: 'gross' | 'commission' | 'tip' | 'net') => d(of.reduce((n, r) => n + Number(r[k]), 0)); return [`Total ${e.year}`, '', '', '', c, s('gross'), s('commission'), s('tip'), s('net')]; });
  return new Response(toCsv([['Date', 'Number', 'Item', 'Kind', 'Currency', 'Rental or sale', 'Ajar commission', 'Tips', 'You kept'],
    ...e.rows.map((r) => [r.d, r.number, r.title, r.kind, r.currency, d(r.gross), d(r.commission), d(r.tip), d(r.net)]), [], ...totals]),
  { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="ajar-earnings-${e.year}.csv"`, 'cache-control': 'private, no-store' } });
}
