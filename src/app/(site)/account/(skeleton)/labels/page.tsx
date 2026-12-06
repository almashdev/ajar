import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { requireAccount } from '@/server/account';

// Item codes and QR labels (YP-21): one code per unit, a printable sheet, and the scan page.
export const metadata = privateMeta('Item labels');
interface U { listing_id: string; title: string; n: number; code: string; units: number }
export default async function Labels() {
  const a = await requireAccount('/account/labels');
  const units = await api<U[]>('units_mine', { account_id: a.id });
  return (
    <div className="wrap" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Item labels</h1>
      <p>Each unit of each item has its own code. Stick the label on the item: at pickup and return, scan it to open that rental&rsquo;s check. <a className="btn btn--primary btn--sm sm" href="/account/labels/labels.pdf" data-testid="labels-pdf">Print all labels (PDF)</a> <Link className="btn btn--ghost btn--sm ghost sm" href="/account/scan">Scan a label</Link></p>
      {units.length ? <div className="scroll" tabIndex={0} role="region" aria-label="Item codes"><table className="tbl"><thead><tr><th scope="col">Item</th><th scope="col">Unit</th><th scope="col">Code</th><th scope="col">Label</th></tr></thead>
        <tbody>{units.map((u) => <tr key={u.code}><td>{u.title || 'Untitled draft'}</td><td>{u.n} of {u.units}</td><td><code>{u.code}</code></td><td><a href={`/account/labels/labels.pdf?listing=${u.listing_id}`}>Print this item&rsquo;s labels</a></td></tr>)}</tbody></table></div>
        : <p className="muted">List an item first; its code appears here.</p>}
    </div>
  );
}
