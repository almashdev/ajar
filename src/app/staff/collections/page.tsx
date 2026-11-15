import Link from 'next/link';
import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';

// Collections, the home page slider and suggestions per listing (YP-28). Admin and Marketing curate; listers are
// emailed when a listing of theirs joins a live collection.
interface C { id: string; slug: string; title: string; blurb: string; seo_title: string | null; seo_description: string | null; status: string; sort: number; slugs: string[]; live_count: number }
interface S { id: string; collection_id: string | null; title: string; body: string; link_path: string | null; sort: number; active: boolean; starts_on: string | null; ends_on: string | null }
export default async function Collections() {
  const st = await requireStaff('/staff/collections');
  const d = await asStaff<{ collections: C[]; slides: S[]; recos: Array<{ slug: string; title: string; recos: string[] }> }>('staff_read', 'collections');
  const edit = st.role === 'admin' || st.role === 'marketing';
  const cfields = (c?: C) => (<>
    <label className="field"><span>Title</span><input name="title" maxLength={70} required defaultValue={c?.title ?? ''} /></label>
    <label className="field"><span>Short intro</span><textarea name="blurb" rows={2} maxLength={600} defaultValue={c?.blurb ?? ''} /></label>
    <label className="field"><span>Listings, one address per line (copy it from the listing page)</span><textarea name="listings" rows={5} defaultValue={c ? c.slugs.map((s) => `/listing/${s}`).join('\n') : ''} /></label>
    <div className="row"><label className="field"><span>Status</span><select name="status" defaultValue={c?.status ?? 'draft'}><option value="draft">Draft</option><option value="live">Live</option></select></label><label className="field"><span>Order</span><input name="sort" inputMode="numeric" defaultValue={String(c?.sort ?? 100)} /></label></div>
    <label className="field"><span>Search title (20 to 60 characters, optional)</span><input name="seo_title" maxLength={60} defaultValue={c?.seo_title ?? ''} /></label>
    <label className="field"><span>Search description (70 to 160 characters, optional)</span><textarea name="seo_description" rows={2} maxLength={160} defaultValue={c?.seo_description ?? ''} /></label></>);
  const sfields = (s?: S) => (<>
    <label className="field"><span>Title</span><input name="title" maxLength={70} required defaultValue={s?.title ?? ''} /></label>
    <label className="field"><span>Line under it</span><input name="body" maxLength={200} defaultValue={s?.body ?? ''} /></label>
    <label className="field"><span>Collection</span><select name="collection_id" defaultValue={s?.collection_id ?? ''}><option value="">None (use the page address)</option>{d.collections.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
    <label className="field"><span>Or a page address on the site, like /rent/tools</span><input name="link_path" defaultValue={s?.link_path ?? ''} /></label>
    <div className="row"><label className="field"><span>From</span><input type="date" name="starts_on" defaultValue={s?.starts_on ?? ''} /></label><label className="field"><span>To</span><input type="date" name="ends_on" defaultValue={s?.ends_on ?? ''} /></label><label className="field"><span>Order</span><input name="sort" inputMode="numeric" defaultValue={String(s?.sort ?? 100)} /></label></div>
    <label className="field"><span>Showing</span><select name="active" defaultValue={s && !s.active ? 'false' : 'true'}><option value="true">Yes</option><option value="false">No</option></select></label></>);
  return (<>
    <h1>Collections</h1>
    <p className="muted">Hand-picked lists of listings with their own page, the slides at the top of the home page, and the &ldquo;also consider&rdquo; suggestions on listing pages. A live collection shows only its live listings.</p>
    {d.collections.map((c) => <details key={c.id} className="card"><summary>{c.title} · {c.status === 'live' ? 'Live' : 'Draft'} · {c.live_count} live listings</summary>
      {c.status === 'live' ? <p><Link href={`/collections/${c.slug}`}>Open the public page</Link></p> : null}
      {edit ? <><Do name="collection_save" values={{ id: c.id }} label="Save" done="Saved.">{cfields(c)}</Do><Do name="collection_save" values={{ id: c.id, remove: 'true' }} label="Delete" variant="ghost sm" confirm="Delete this collection and its slides?" done="Deleted." /></> : <p>{c.blurb}</p>}
    </details>)}
    {edit ? <><h2>New collection</h2><Do name="collection_save" label="Add the collection" done="Added.">{cfields()}</Do></> : null}
    <h2>Home page slides</h2>
    {d.slides.map((s) => <details key={s.id} className="card"><summary>{s.title}{s.active ? '' : ' · hidden'}{s.starts_on ? ` · from ${s.starts_on}` : ''}{s.ends_on ? ` · to ${s.ends_on}` : ''}</summary>
      {edit ? <><Do name="slide_save" values={{ id: s.id }} label="Save" done="Saved.">{sfields(s)}</Do><Do name="slide_save" values={{ id: s.id, remove: 'true' }} label="Delete" variant="ghost sm" confirm="Delete this slide?" done="Deleted." /></> : null}</details>)}
    {edit ? <><h3>New slide</h3><Do name="slide_save" label="Add the slide" done="Added.">{sfields()}</Do></> : null}
    <h2>Also consider</h2>
    <ul>{d.recos.map((r) => <li key={r.slug}><Link href={`/listing/${r.slug}`}>{r.title}</Link>: {r.recos.join(', ')}</li>)}</ul>
    {edit ? <Do name="reco_save" label="Save the suggestions" done="Saved. An empty list removes them.">
      <label className="field"><span>Listing address</span><input name="listing" required /></label>
      <label className="field"><span>Suggest these, one address per line (up to 8)</span><textarea name="recos" rows={4} /></label></Do> : null}
  </>);
}
