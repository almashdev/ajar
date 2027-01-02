import { notFound } from 'next/navigation';
import { privateMeta } from '@/features/account/AuthShell';
import { Form } from '@/features/forms/Form';
import { InvoiceView } from '@/features/money/InvoiceView';
import { PrintButton } from '@/features/money/PrintButton';
import type { Invoice } from '@/features/money/words';
import { api } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { payInvoice } from '@/server/actions/invoice';

// An invoice Finance wrote to a person or a company (0290). The link in the email is the key: no account is needed, and nothing on it can be changed.
export const metadata = privateMeta('Your invoice');
export const dynamic = 'force-dynamic';
export default async function InvoicePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const i = /^[0-9a-f-]{36}$/.test(key) ? await api<Invoice | null>('invoice_view', { key }) : null;
  if (!i) notFound();
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <InvoiceView i={i} />
      {i.status === 'paid' ? <p className="note ok" role="status" data-testid="invoice-paid">This invoice is paid. Thank you.</p>
        : i.status === 'void' ? <p className="note" role="status">This invoice was cancelled. There is nothing to pay.</p>
        : i.reported ? <p className="note ok" role="status">You told us your e-Transfer is on its way. We email you when it arrives.</p>
        : <div className="card noprint"><Form action={payInvoice} submit={`Pay ${money(i.total_cents)}`} busyText="Opening the payment page" testId="invoice-pay"><input type="hidden" name="key" value={key} /></Form></div>}
      <PrintButton />
      <p className="small muted noprint">Is something wrong on it? Answer the email this invoice came with.</p>
    </div>
  );
}
