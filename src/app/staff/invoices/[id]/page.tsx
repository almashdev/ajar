import Link from 'next/link';
import { notFound } from 'next/navigation';
import { InvoiceView } from '@/features/money/InvoiceView';
import type { Invoice } from '@/features/money/words';
import { Do } from '@/features/staff/ui';
import { appUrl } from '@/lib/env';
import { money, when } from '@/lib/format';
import { asStaff, requireStaff } from '@/server/staff';
import { InvoiceFields } from '../Fields';

// One invoice: what the customer reads, and the next step for it.
export const dynamic = 'force-dynamic';
type I = Invoice & { id: string; to_email: string; view_key: string; void_why: string | null; reminded_at: string | null; by: string | null; created_at: string; by_deposit: boolean; deposit_back: string | null; held_cents: number | null; rental_id: string | null };
/** What happens to the deposit when a collected invoice is cancelled. */
const BACK: Record<string, string> = { waiting: 'The deposit goes back to the card after an Admin approves it.', approved: 'The deposit is on its way back to the card.', sending: 'The deposit is on its way back to the card.', done: 'The deposit went back to the card.', declined: 'An Admin declined to give the deposit back.', failed: 'The deposit could not be given back: see the rental.' };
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
    {i.status === 'draft' ? <Do name="invoice_do" values={{ do: 'send', id }} label={i.deposit_cents ? 'Collect the deposit and send it' : `Send it to ${i.to_email}`}
      confirm={i.deposit_cents ? `Collect ${money(i.deposit_cents)} from the deposit of ${i.rental} and email the invoice to ${i.to_email}?${(i.held_cents ?? 0) > i.deposit_cents ? ` The bank lets the other ${money((i.held_cents ?? 0) - i.deposit_cents)} go.` : ''} This cannot be put back as a hold.` : 'Send this invoice to the customer now?'} done="Sent. The customer has the invoice with a link to pay it." /> : null}
    {i.rental ? <p className="small" data-testid="invoice-rental">{i.status === 'draft' ? `The held deposit waits for this invoice` : 'The deposit was used for this invoice'}: <Link href={`/staff/requests/${i.rental_id}#deposit`}>{i.rental}</Link>. {i.deposit_back ? BACK[i.deposit_back] : ''}</p> : null}
    {i.status === 'sent' ? <div className="card stack"><p>{i.reported ? 'The customer says an e-Transfer was sent.' : 'The customer pays from this link:'} {i.reported ? null : <a href={link}>{link}</a>}</p>
      <p className="small muted">Did they pay in another way? Record it on <Link href={`/staff/money?on=${i.number}`}>Money</Link> with the reference {i.number}.</p>
      <Do name="invoice_do" values={{ do: 'remind', id }} label="Send a reminder" confirm="Email the customer a reminder with the link?" done="The reminder is on its way." /></div> : null}
    <InvoiceView i={i} h="h2" />
    {i.status === 'draft' ? <details className="card"><summary><strong>Change the draft</strong></summary><Do name="invoice_do" values={{ do: 'save', id }} label="Save the draft" done="Saved."><InvoiceFields i={i} due={i.due_on} taxBps={i.tax_bps} /></Do></details> : null}
    {i.status === 'draft' || i.status === 'sent' || (i.status === 'paid' && i.by_deposit) ? <details className="card"><summary><strong>Cancel this invoice</strong></summary><Do name="invoice_do" values={{ do: 'void', id }} label="Cancel the invoice" variant="ghost sm" confirm={i.deposit_at ? `Cancel this invoice? ${money(i.deposit_cents)} of the deposit goes back to the card as a refund.` : i.deposit_cents ? 'Cancel this invoice? The deposit stays held as before.' : 'Cancel this invoice? It cannot be paid after that.'} done="Cancelled. Nobody was emailed."><label className="field"><span>Why (only the team reads it)</span><input name="reason" required minLength={5} maxLength={300} /></label></Do></details> : null}
  </div>);
}
