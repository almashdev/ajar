import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { media } from '@/server/site';
import { requireAccount } from '@/server/account';
import { Form } from '@/features/forms/Form';
import { catalogRequest, catalogUse } from '@/server/actions/market';

// The master catalog (YP-24): start a listing from a catalog item, with its name, details, price and stock photos
// filled in, or ask for an item that is not there yet.
export const metadata = privateMeta('List from the catalog');
interface Item { id: string; category_id: string; category: string; name: string; specs: string; price_low_cents: number | null; price_high_cents: number | null; status: string; decision_note: string | null; photos: Array<{ id: string; key: string }>; listings: number }
type SP = { searchParams: Promise<{ q?: string; category?: string }> };
const STATUS: Record<string, string> = { requested: 'Waiting for our team', active: 'In the catalog', declined: 'Declined', retired: 'Taken out' };
export default async function Catalog({ searchParams }: SP) {
  const [a, sp] = await Promise.all([requireAccount('/account/catalog'), searchParams]);
  const c = await api<{ items: Item[]; mine: Item[]; categories: Array<{ id: string; name: string }> }>('catalog_browse', { account_id: a.id, q: (sp.q ?? '').slice(0, 80), category_id: (sp.category ?? '').slice(0, 40) });
  const approved = a.lister_status === 'approved';
  const band = (i: Item) => (i.price_low_cents ? `${money(i.price_low_cents)}${i.price_high_cents && i.price_high_cents !== i.price_low_cents ? ` to ${money(i.price_high_cents)}` : ''} a day` : 'Price is yours to set');
  return (
    <div className="wrap" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>List from the catalog</h1>
      <p>Pick a common item and your listing starts with its name, details, a typical price and stock photos. Change anything before you publish, and add photos of your own item: renters trust real photos most.</p>
      <form className="searchbar" method="get" role="search" aria-label="Search the catalog">
        <input type="search" name="q" defaultValue={sp.q ?? ''} placeholder="Drill, tent, projector" aria-label="Search the catalog" />
        <select name="category" defaultValue={sp.category ?? ''} aria-label="Category"><option value="">Every category</option>{c.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <button className="btn btn--primary">Search</button>
      </form>
      {c.items.length ? <ul className="cards list" style={{ marginTop: 14 }} data-testid="catalog">{c.items.map((i) => (
        <li className="lcard" key={i.id}><div className="ph">{i.photos[0] ? <img src={media(i.photos[0].key)} alt={`${i.name}, stock photo`} width={132} height={132} loading="lazy" /> : null}</div>
          <div className="body"><h2 style={{ fontSize: '1.05rem', margin: 0 }}>{i.name}</h2><span className="small muted">{i.category} · {band(i)}{i.listings ? ` · ${i.listings} listed` : ''}</span>
            <p className="small" style={{ whiteSpace: 'pre-line' }}>{i.specs}</p>
            <Form action={catalogUse} submit="List mine from this" variant="sm" className="" busyText="Starting"><input type="hidden" name="item_id" value={i.id} /></Form></div></li>))}</ul>
        : <p className="muted">Nothing matches. Ask us to add it below, or <Link href="/account/listings/new">list it from scratch</Link>.</p>}
      <h2>Ask for a new catalog item</h2>
      {approved ? (
        <Form action={catalogRequest} submit="Send the request" testId="catalog-request">
          <label className="field"><span>Item name</span><input name="name" maxLength={90} required placeholder="Seven inch wet tile saw" /></label>
          <label className="field"><span>Category</span><select name="category_id" required defaultValue=""><option value="" disabled>Choose</option>{c.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          <label className="field"><span>Details renters should know (size, power, what comes with it)</span><textarea name="specs" rows={4} maxLength={4000} /></label>
          <div className="row"><label className="field"><span>Typical day price from</span><input name="price_low" inputMode="decimal" placeholder="25" /></label><label className="field"><span>to</span><input name="price_high" inputMode="decimal" placeholder="45" /></label></div>
          <label className="field"><span>Note for our team (optional)</span><input name="note" maxLength={1000} /></label>
        </Form>) : <p className="muted">Requests open once your lister profile is approved.</p>}
      {c.mine.length ? <><h2>My requests</h2><ul>{c.mine.map((i) => <li key={i.id}><strong>{i.name}</strong>: {STATUS[i.status] ?? i.status}{i.decision_note ? ` (${i.decision_note})` : ''}</li>)}</ul></> : null}
    </div>
  );
}
