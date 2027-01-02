import type { Invoice } from '@/features/money/words';

const dollars = (c?: number) => (c === undefined ? '' : (c / 100).toFixed(2));
/** The fields of an invoice, for a new one and for a draft. */
export function InvoiceFields({ i, due, taxBps, rental }: { rental?: string; i?: Invoice & { to_email: string }; due: string; taxBps: number }) {
  const line = (n: number) => { const l = i?.lines[n - 1]; return (
    <div className="grid2" key={n} role="group" aria-label={`Line ${n}`}>
      <label className="field"><span>Line {n}: what it is for</span><input name={`text_${n}`} maxLength={200} defaultValue={l?.text} required={n === 1} /></label>
      <label className="field"><span>How many</span><input name={`qty_${n}`} inputMode="decimal" defaultValue={l ? String(l.qty) : '1'} /></label>
      <label className="field"><span>Price of one, before tax (CAD)</span><input name={`price_${n}`} inputMode="decimal" defaultValue={dollars(l?.unit_cents)} required={n === 1} /></label>
    </div>); };
  return (<>
    <div className="grid2">
      <label className="field"><span>Name</span><input name="to_name" required minLength={2} maxLength={120} defaultValue={i?.to_name} autoComplete="off" /></label>
      <label className="field"><span>Company (if there is one)</span><input name="to_company" maxLength={120} defaultValue={i?.to_company ?? ''} autoComplete="off" /></label>
      <label className="field"><span>Email the invoice goes to</span><input name="to_email" type="email" required maxLength={200} defaultValue={i?.to_email} autoComplete="off" /></label>
      <label className="field"><span>Address (on the invoice)</span><input name="to_address" maxLength={300} defaultValue={i?.to_address ?? ''} autoComplete="off" /></label>
    </div>
    {[1, 2].map(line)}
    <details open={(i?.lines.length ?? 0) > 2 || undefined}><summary>More lines</summary><div className="stack" style={{ marginTop: 10 }}>{[3, 4, 5, 6, 7, 8].map(line)}</div></details>
    <div className="grid2">
      <label className="field"><span>GST/HST, percent</span><input name="tax_percent" inputMode="decimal" defaultValue={String((i?.tax_bps ?? taxBps) / 100)} /></label>
      <label className="field"><span>Pay by</span><input name="due_on" type="date" defaultValue={i?.due_on ?? due} required /></label>
      <label className="field"><span>Note to the customer</span><input name="note" maxLength={500} defaultValue={i?.note ?? ''} /></label>
    </div>
    <details open={!!i?.deposit_cents || !!rental || undefined} data-testid="invoice-deposit"><summary>Use a held deposit</summary><div className="stack" style={{ marginTop: 10 }}>
      <label className="field"><span>Rental number</span><input name="rental" maxLength={40} defaultValue={i?.rental ?? rental} placeholder="AJ-1024" autoComplete="off" /></label>
      <label className="check"><input type="checkbox" name="use_deposit" defaultChecked={!!i?.deposit_cents || !!rental} /> <span>Use the held deposit</span></label>
      <p className="small muted">The invoice goes to the renter of that rental. We take what it needs, at most what is held. It is collected when you send the invoice, after the rental is closed.</p></div></details>
  </>);
}
