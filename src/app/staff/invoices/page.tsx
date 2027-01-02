import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { day, money } from '@/lib/format';
import { invoiceState, type Invoice } from '@/features/money/words';
import { InvoiceFields } from './Fields';

// Invoices Finance writes to any person or company (0290). The monthly invoices of business accounts are on their own page.
export const dynamic = 'force-dynamic';
interface D { tax_bps: number; due_on: string; open_cents: number; late_cents: number; rows: Array<Pick<Invoice, 'number' | 'status' | 'to_name' | 'to_company' | 'total_cents' | 'due_on' | 'paid_at' | 'overdue'> & { id: string; created_at: string }> }
export default async function Invoices({ searchParams }: { searchParams: Promise<{ rental?: string }> }) {
  await requireStaff('/staff/invoices');
  const asked = (await searchParams).rental, rental = asked && /^AJ-\w{1,30}$/.test(asked) ? asked : undefined;
  const d = await asStaff<D>('staff_read', 'invoices');
  return (<>
    <h1>Invoices</h1>
    <p className="muted">An invoice to any person or company. The customer pays it from a link, by card or by e-Transfer. Monthly invoices for rentals are under <Link href="/staff/companies">Business accounts</Link>.</p>
    <ul className="stats"><li><strong>{money(d.open_cents)}</strong> waiting for payment</li><li><strong>{money(d.late_cents)}</strong> of it is late</li></ul>
    <details className="card" data-testid="invoice-new" open={!d.rows.length || !!rental || undefined}><summary><strong>Write an invoice</strong></summary>
      <Do name="invoice_do" values={{ do: 'save' }} label="Save the draft" done="Saved. Check it, then send it."><p className="small muted">Nothing is sent yet: you see the invoice first.</p><InvoiceFields due={d.due_on} taxBps={d.tax_bps} rental={rental} /></Do></details>
    <h2>All invoices</h2>
    <Table label="Invoices" head={['Invoice', 'For', 'Total', 'Pay by', 'State', 'Written']} empty="No invoices yet." ids={d.rows.map((r) => r.id)} rows={d.rows.map((r) => [<Link key="n" href={`/staff/invoices/${r.id}`}>{r.number}</Link>, [r.to_company, r.to_name].filter(Boolean).join(', '), money(r.total_cents), day(r.due_on),
      <span key="s" className={`badge ${r.status === 'paid' ? 'ok' : r.overdue ? 'bad' : ''}`}>{invoiceState(r)}{r.paid_at ? ` ${day(r.paid_at)}` : ''}</span>, day(r.created_at)])} />
  </>);
}
