import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';
import { UnitSerials } from '@/features/handover/Serial';

// Item codes and QR labels (YP-21): one code per unit, a printable sheet, and the scan page.
export const metadata = privateMeta('Item labels');
interface U { listing_id: string; title: string; n: number; code: string; units: number; serial: string | null; serial_read: string | null }
export default async function Labels() {
  const a = await requireAccount('/account/labels');
  const units = await api<U[]>('units_mine', { account_id: a.id });
  return (
    <div className="wrap acct-page">
      <h1>Item labels</h1>
      <p>Each unit of each item has its own code. Stick the label on the item: at pickup and return, scan it to open that rental&rsquo;s check.</p>
      <p className="row"><a className="btn btn--primary btn--sm sm" href="/account/labels/labels.pdf" data-testid="labels-pdf">Print all labels (PDF)</a> <Link className="btn btn--ghost btn--sm ghost sm" href="/account/scan">Scan a label</Link></p>
      {units.length ? <div className="scroll" tabIndex={0} role="region" aria-label="Item codes"><table className="tbl"><thead><tr><th scope="col">Item</th><th scope="col">Unit</th><th scope="col">Code</th><th scope="col">Serial number</th><th scope="col">Label</th></tr></thead>
        <tbody>{units.map((u) => <tr key={u.code}><td>{u.title || 'Untitled draft'}</td><td>{u.n} of {u.units}</td><td><code>{u.code}</code></td><td>{u.serial ?? <span className="muted">None yet</span>}</td><td><a href={`/account/labels/labels.pdf?listing=${u.listing_id}`} aria-label={`Print the labels of ${u.title || 'this draft'}`}>Print</a></td></tr>)}</tbody></table></div>
        : <p className="muted">List an item first; its code appears here.</p>}
      {units.length ? <section className="card stack" aria-labelledby="sn-h" style={{ marginTop: 20 }}><h2 id="sn-h" style={{ marginTop: 0 }}>Serial numbers</h2>
        <p className="small muted">Keep the serial number or IMEI of an item with it. Read it with the camera or type it. Only you see it here. At a pickup or a return, the number read there is compared with it.</p>
        <UnitSerials units={units.map((u) => ({ title: u.title, n: u.n, code: u.code, units: u.units, serial: u.serial }))} /></section> : null}
    </div>
  );
}
