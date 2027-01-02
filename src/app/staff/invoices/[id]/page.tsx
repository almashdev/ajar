import Link from 'next/link';
import { notFound } from 'next/navigation';
import { InvoiceView } from '@/features/money/InvoiceView';
import type { Invoice } from '@/features/money/words';
import { Do } from '@/features/staff/ui';
import { appUrl } from '@/lib/env';
import { when } from '@/lib/format';
import { asStaff, requireStaff } from '@/server/staff';
import { InvoiceFields } from '../Fields';

// One invoice: what the customer reads, and the next step for it.
export const dynamic = 'force-dynamic';
type I = Invoice & { id: string; to_email: string; view_key: string; void_why: string | null; reminded_at: string | null; by: string | null; created_at: string };
export default async function OneInvoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireStaff(`/staff/invoices/${id}`);
  const i = /^[0-9a-f-]{36}$/.test(id) ? await asStaff<I | null>('staff_read', 'invoices', { id }) : null;
  if (!i) notFound();
  const link = `${appUrl()}/invoice/${i.view_key}`;
  return (<div className="stack">
    <p><Link href="/staff/invoices">All invoices</Link></p>
    <h1>{i.number}</h1>
    <p className="small muted">{[`Written ${when(i.created_at)}${i.by ? ` by ${i.by}` : ''}`, i.sent_at ? `sent ${when(i.sent_at)} to ${i.to_email}` : '', i.reminded_at ? `reminded ${when(i.reminded_at)}` : '', i.void_why ? `cancelled: ${i.void_why}` : ''].filter(Boolean).join(', ')}</p>
    {i.status === 'draft' ? <Do name="invoice_do" values={{ do: 'send', id }} label={`Send it to ${i.to_email}`} confirm="Send this invoice to the customer now?" done="Sent. The customer has the invoice with a link to pay it." /> : null}
    {i.status === 'sent' ? <div className="card stack"><p>{i.reported ? 'The customer says an e-Transfer was sent.' : 'The customer pays from this link:'} {i.reported ? null : <a href={link}>{link}</a>}</p>
      <p className="small muted">Did they pay in another way? Record it on <Link href={`/staff/money?on=${i.number}`}>Money</Link> with the reference {i.number}.</p>
      <Do name="invoice_do" values={{ do: 'remind', id }} label="Send a reminder" confirm="Email the customer a reminder with the link?" done="The reminder is on its way." /></div> : null}
    <InvoiceView i={i} h="h2" />
    {i.status === 'draft' ? <details className="card"><summary><strong>Change the draft</strong></summary><Do name="invoice_do" values={{ do: 'save', id }} label="Save the draft" done="Saved."><InvoiceFields i={i} due={i.due_on} taxBps={i.tax_bps} /></Do></details> : null}
    {i.status === 'draft' || i.status === 'sent' ? <details className="card"><summary><strong>Cancel this invoice</strong></summary><Do name="invoice_do" values={{ do: 'void', id }} label="Cancel the invoice" variant="ghost sm" confirm="Cancel this invoice? It cannot be paid after that." done="Cancelled. Nobody was emailed."><label className="field"><span>Why (only the team reads it)</span><input name="reason" required minLength={5} maxLength={300} /></label></Do></details> : null}
  </div>);
}
