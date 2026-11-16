import Link from 'next/link';
import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { day, dayRange, money } from '@/lib/format';
import { requireAccount } from '@/server/account';

// One company invoice (YP-42): every rental booked on terms that month, with fees and tax, the company's legal name
// and tax number. Members of the company read it; print it from the browser.
export const metadata = privateMeta('Invoice');
interface Line { number: string; title: string; start_date: string; end_date: string; booked_by: string; rental_cents: number; fees_cents: number; tax_cents: number; total_cents: number }
interface I { number: string; issued_at: string; due_on: string; period_end: string; total_cents: number; tax_cents: number; currency: string; status: string; paid_at: string | null;
  company: { name: string; legal_name: string | null; tax_number: string | null; address: string | null; billing_email: string; net_days: number }; lines: Line[] }
export default async function Invoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await requireAccount(`/account/company/invoices/${id}`);
  const v = /^[0-9a-f-]{36}$/.test(id) ? await api<I | null>('company_invoice', { account_id: a.id, id }) : null;
  if (!v) notFound();
  const m = (c: number) => money(c, v.currency);
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account/company">Back to my business account</Link></p>
      <h1>Invoice {v.number}</h1>
      <dl className="kv" data-testid="invoice-facts"><dt>Billed to</dt><dd>{v.company.legal_name ?? v.company.name}{v.company.address ? `, ${v.company.address}` : ''}</dd>
        {v.company.tax_number ? <><dt>Tax number</dt><dd>{v.company.tax_number}</dd></> : null}
        <dt>Issued</dt><dd>{day(v.issued_at)}, for rentals booked up to {day(v.period_end)}</dd><dt>Due</dt><dd>{day(v.due_on)} (net {v.company.net_days} days)</dd>
        <dt>State</dt><dd>{v.status === 'paid' ? `Paid ${day(v.paid_at)}` : v.status === 'void' ? 'Cancelled' : 'Open'}</dd></dl>
      <table className="table small"><thead><tr><th scope="col">Rental</th><th scope="col">Item and days</th><th scope="col">Booked by</th><th scope="col">Rental</th><th scope="col">Fees</th><th scope="col">Tax</th><th scope="col">Total</th></tr></thead>
        <tbody>{v.lines.map((l) => <tr key={l.number}><td>{l.number}</td><td>{l.title}, {dayRange(l.start_date, l.end_date)}</td><td>{l.booked_by}</td><td>{m(l.rental_cents)}</td><td>{m(l.fees_cents)}</td><td>{m(l.tax_cents)}</td><td>{m(l.total_cents)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={5}>Total (tax {m(v.tax_cents)})</th><td colSpan={2}><strong>{m(v.total_cents)}</strong></td></tr></tfoot></table>
      <p className="small muted">Pay by bank transfer or e-transfer with {v.number} as the reference. Ajar is the marketplace: it bills this invoice and pays each lister.</p>
    </div>
  );
}
