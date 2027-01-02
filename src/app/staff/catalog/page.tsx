import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { StockPhoto } from '@/features/market/StockPhoto';
import { money } from '@/lib/format';
import { media } from '@/server/site';

// The master catalog (YP-24): Admin and Marketing keep the items listers start from and answer listers' requests for
// new ones. Other roles see it read only.
interface Item { id: string; category_id: string; category: string; name: string; specs: string; price_low_cents: number | null; price_high_cents: number | null; status: string; request_note: string | null; by?: string; photos: Array<{ id: string; key: string }>; listings: number }
const dollars = (c: number | null) => (c ? (c / 100).toFixed(2) : '');
export default async function Catalog() {
  const st = await requireStaff('/staff/catalog');
  const d = await asStaff<{ requests: Item[]; items: Item[]; categories: Array<{ id: string; name: string }> }>('staff_read', 'catalog');
  const edit = st.role === 'admin' || st.role === 'marketing';
  const fields = (i?: Item) => (<>
    <label className="field"><span>Name</span><input name="name" maxLength={90} required defaultValue={i?.name ?? ''} /></label>
    {i ? null : <label className="field"><span>Category</span><select name="category_id" required defaultValue=""><option value="" disabled>Choose</option>{d.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    <label className="field"><span>Details listers start from</span><textarea name="specs" rows={4} maxLength={4000} defaultValue={i?.specs ?? ''} /></label>
    <div className="row"><label className="field"><span>Day price from</span><input name="price_low" inputMode="decimal" defaultValue={dollars(i?.price_low_cents ?? null)} /></label><label className="field"><span>to</span><input name="price_high" inputMode="decimal" defaultValue={dollars(i?.price_high_cents ?? null)} /></label></div></>);
  const band = (i: Item) => (i.price_low_cents ? `${money(i.price_low_cents)} to ${money(i.price_high_cents ?? i.price_low_cents)} a day` : 'no price band');
  return (<>
    <h1>Catalog</h1>
    <p className="muted">Common items listers can list in a few taps: the name, details, a price band and stock photos are filled in for them. Listers ask for new items here; approving one adds it for everyone.</p>
    <h2>Requests from listers</h2>
    {d.requests.length ? d.requests.map((i) => <section key={i.id} data-row={i.id} className="card stack" data-testid="catalog-request"><h3 style={{ margin: 0 }}>{i.name} <span className="small muted">{i.category} · from {i.by ?? 'a lister'}</span></h3>
      <p className="small" style={{ whiteSpace: 'pre-line' }}>{i.specs || 'No details given.'}</p><p className="small muted">{band(i)}{i.request_note ? ` · note: ${i.request_note}` : ''}</p>
      {edit ? <div className="row"><Do name="catalog_decide" values={{ id: i.id, approve: 'true' }} label="Approve into the catalog" done="Approved. The lister is told."><label className="field"><span>Name in the catalog</span><input name="name" defaultValue={i.name} maxLength={90} /></label></Do>
        <Do name="catalog_decide" values={{ id: i.id, approve: 'false' }} label="Decline" variant="ghost sm" done="Declined. The lister is told."><label className="field"><span>Reason the lister reads</span><input name="note" required minLength={10} maxLength={1000} /></label></Do></div> : null}
    </section>) : <p className="muted">No requests waiting.</p>}
    <h2>Items</h2>
    {d.items.map((i) => <details key={i.id} className="card"><summary>{i.name} · {i.category} · {band(i)} · {i.listings} listed{i.status === 'retired' ? ' · taken out' : ''}</summary>
      <div className="row">{i.photos.map((p) => <span key={p.id} className="stack"><img src={media(p.key)} alt={`${i.name}, stock photo`} width={120} height={90} loading="lazy" style={{ objectFit: 'cover' }} />
        {edit ? <Do name="catalog_photo_remove" values={{ id: p.id }} label="Remove" variant="ghost sm" confirm="Remove this stock photo?" done="Removed." /> : null}</span>)}</div>
      {edit ? <><StockPhoto item={i.id} /><Do name="catalog_save" values={{ id: i.id }} label="Save" done="Saved.">{fields(i)}
        <label className="field"><span>Status</span><select name="status" defaultValue={i.status}><option value="active">In the catalog</option><option value="retired">Taken out</option></select></label></Do></> : <p className="small" style={{ whiteSpace: 'pre-line' }}>{i.specs}</p>}
    </details>)}
    {edit ? <><h2>Add an item</h2><Do name="catalog_save" label="Add to the catalog" done="Added. Add stock photos from its row.">{fields()}</Do></> : null}
  </>);
}
