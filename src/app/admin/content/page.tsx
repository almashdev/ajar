import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';
import { when } from '@/lib/format';

// Pages, blog posts, FAQ answers and the header and footer links (YP-17), all kept in the database. A page or a post
// goes live at its publish time with its search title and description; it is added to the sitemap and sent to IndexNow.
interface Row { id: string; kind: string; slug: string; title: string; status: string; publish_at: string | null; updated_at: string; live: boolean; path: string }
interface One { id: string; kind: string; slug: string; title: string; body: string; meta_title: string | null; meta_description: string | null; image_key: string | null; status: string; publish_at: string | null; sort: number }
interface Nav { id: string; area: string; label: string; href: string; sort: number; active: boolean }
const KIND: Record<string, string> = { post: 'Blog post', page: 'Page', faq: 'FAQ answer' };
const local = (iso: string | null) => (iso ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace(' ', 'T') : '');
function Editor({ c, kind }: { c?: One; kind: string }) {
  return (
    <Do name="content_save" values={{ ...(c ? { id: c.id } : {}), kind }} label={c ? 'Save' : 'Create'} done="Saved.">
      <label className="field"><span>{kind === 'faq' ? 'Question' : 'Title'}</span><input type="text" name="title" defaultValue={c?.title ?? ''} minLength={3} maxLength={140} required /></label>
      <label className="field"><span>{kind === 'faq' ? 'Answer' : 'Text'}</span><textarea name="body" rows={kind === 'faq' ? 4 : 14} defaultValue={c?.body ?? ''} maxLength={40000} /><small>A blank line between paragraphs. A line starting with ## is a heading, with - a list item.</small></label>
      {kind !== 'faq' ? <>
        <label className="field"><span>Address</span><input type="text" name="slug" defaultValue={c?.slug ?? ''} maxLength={80} pattern="[a-z0-9][a-z0-9\-]{1,79}" /><small>Empty: made from the title. {kind === 'post' ? '/blog/' : '/pages/'}the-address</small></label>
        <label className="field"><span>Search title (20 to 60 characters)</span><input type="text" name="meta_title" defaultValue={c?.meta_title ?? ''} minLength={20} maxLength={60} /></label>
        <label className="field"><span>Search description (70 to 160 characters)</span><textarea name="meta_description" rows={2} defaultValue={c?.meta_description ?? ''} minLength={70} maxLength={160} /><small>Needed before it can be published.</small></label>
        <label className="field"><span>Publish at (Toronto time)</span><input type="datetime-local" name="publish_at" defaultValue={local(c?.publish_at ?? null)} /><small>Empty: now. A later time publishes it by itself.</small></label>
      </> : <label className="field"><span>Order</span><input type="number" inputMode="numeric" name="sort" min={0} max={999} defaultValue={c?.sort ?? 100} /></label>}
      <label className="field"><span>State</span><select name="status" defaultValue={c?.status ?? 'draft'}><option value="draft">Draft</option><option value="published">Published</option></select></label>
    </Do>
  );
}
export default async function Content({ searchParams }: { searchParams: Promise<{ id?: string; new?: string }> }) {
  const sp = await searchParams;
  const d = await asStaff<{ rows: Row[]; one: One | null; nav: Nav[] }>('admin_read', 'content', { id: sp.id && /^[0-9a-f-]{36}$/.test(sp.id) ? sp.id : null });
  const newKind = typeof sp.new === 'string' && Object.hasOwn(KIND, sp.new) ? sp.new : null;
  return (
    <>
      <h1>Pages, blog and FAQ</h1>
      <p className="row"><Link className="btn btn--primary btn--sm sm" href="/admin/content?new=post">New blog post</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/admin/content?new=page">New page</Link><Link className="btn btn--ghost btn--sm ghost sm" href="/admin/content?new=faq">New FAQ answer</Link></p>
      {d.one ? <div className="card" style={{ maxWidth: 760 }}><h2 style={{ marginTop: 0 }}>Edit: {d.one.title}</h2><Editor c={d.one} kind={d.one.kind} />
        <Do name="content_save" values={{ id: d.one.id, remove: 'true' }} label="Delete" variant="danger sm" confirm="Delete this for good?" done="Deleted." /></div>
        : newKind ? <div className="card" style={{ maxWidth: 760 }}><h2 style={{ marginTop: 0 }}>New {KIND[newKind]!.toLowerCase()}</h2><Editor kind={newKind} /></div> : null}
      <h2>Everything written</h2>
      <Table label="Content" head={['Title', 'Kind', 'State', 'Publish', '']} empty="Nothing written yet." rows={d.rows.map((r) => [<Link key="t" href={`/admin/content?id=${r.id}`}>{r.title}</Link>, KIND[r.kind] ?? r.kind,
        r.live ? 'Live' : r.status === 'published' ? 'Waiting for its time' : 'Draft', r.publish_at ? when(r.publish_at) : '', r.live ? <Link key="v" href={r.path}>View</Link> : ''])} />
      <h2>Header and footer links</h2>
      <p className="muted small">Shown on every page. An address starts with / for a page on Ajar or https:// for another site.</p>
      <Table label="Links" head={['Where', 'Label', 'Address', '']} empty="No extra links." rows={d.nav.map((n) => [n.area === 'header' ? 'Header' : 'Footer', n.label, n.href, <Do key="r" name="nav_set" values={{ id: n.id, remove: 'true' }} label="Remove" variant="ghost sm" done="Removed." />])} />
      <div className="card" style={{ maxWidth: 560, marginTop: 12 }}><Do name="nav_set" label="Add the link" done="Added. It shows on every page within a minute.">
        <div className="grid2"><label className="field"><span>Where</span><select name="area" defaultValue="footer"><option value="footer">Footer</option><option value="header">Header</option></select></label>
          <label className="field"><span>Order</span><input type="number" inputMode="numeric" name="sort" min={0} max={999} defaultValue={100} /></label></div>
        <label className="field"><span>Label</span><input type="text" name="label" minLength={2} maxLength={40} required /></label>
        <label className="field"><span>Address</span><input type="text" name="href" required maxLength={200} /></label></Do></div>
    </>
  );
}
