import { Fragment } from 'react';
import { day, money } from '@/lib/format';
import { legalNow } from '@/server/legal';
import { depositLines, invoiceState, type Invoice } from './words';

/** One invoice as the customer reads it: their own page and the preview of Finance are this one. */
export function InvoiceView({ i, h = 'h1' }: { i: Invoice; h?: 'h1' | 'h2' }) {
  const H = h;
  return (
    <section className="card stack" data-testid="invoice">
      <H style={{ marginTop: 0 }}>Invoice {i.number}</H>
      <dl className="kv">
        <dt>For</dt><dd>{[i.to_company, i.to_name].filter(Boolean).join(', ')}{i.to_address ? <><br />{i.to_address}</> : null}</dd>
        <dt>From</dt><dd>{legalNow().replace(/^(\S+) is a/, '$1, a')}</dd>{i.gst_number ? <><dt>GST/HST number</dt><dd>{i.gst_number}</dd></> : null}
        {i.sent_at ? <><dt>Date</dt><dd>{day(i.sent_at)}</dd></> : null}<dt>Pay by</dt><dd>{day(i.due_on)}</dd>
        <dt>State</dt><dd>{i.status === 'paid' ? `Paid ${day(i.paid_at)}${i.how ? `, ${i.how}` : i.deposit_at && !i.left_cents ? ', from the deposit' : ''}` : invoiceState(i)}</dd></dl>
      <div className="scroll" tabIndex={0} role="region" aria-label="Lines"><table className="tbl"><thead><tr><th scope="col">What</th><th scope="col">How many</th><th scope="col">Price</th><th scope="col">Amount</th></tr></thead>
        <tbody>{i.lines.map((l, n) => <tr key={n}><td>{l.text}</td><td>{l.qty}</td><td>{money(l.unit_cents)}</td><td>{money(l.cents)}</td></tr>)}</tbody></table></div>
      <dl className="kv"><dt>Before tax</dt><dd>{money(i.subtotal_cents)}</dd><dt>GST/HST ({i.tax_bps / 100}%)</dt><dd>{money(i.tax_cents)}</dd><dt><strong>Total (CAD)</strong></dt><dd><strong>{money(i.total_cents)}</strong></dd>
        {depositLines(i, money).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
      {i.note ? <p style={{ whiteSpace: 'pre-line' }}>{i.note}</p> : null}
    </section>
  );
}
