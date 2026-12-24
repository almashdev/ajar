import Link from 'next/link';
import { redirect } from 'next/navigation';
import { asStaff, requireStaff } from '@/server/staff';
import { Do } from '@/features/staff/ui';
import { money } from '@/lib/format';
import { rentDayCents } from '@/features/seo/estimate';
import { itemPagesQuery, stateLine, PER, REASON, STATES, type ItemPages } from '@/features/seo/item-pages';

// The public item catalogue (/catalogue, /rent-a): find an item, hide or show it, set its estimated new price and its place among
// the popular ones, and set what share of a new price a day costs in each category. Admin and Marketing; every change is logged.
export default async function ItemPagesScreen({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const st = await requireStaff('/staff/item-pages');
  if (st.role !== 'admin' && st.role !== 'marketing') redirect('/staff');
  const sp = await searchParams, f = itemPagesQuery((k) => { const v = sp[k]; return Array.isArray(v) ? v[0] : v; });
  const d = await asStaff<ItemPages>('staff_read', 'item_pages', f);
  const url = (o: Partial<Record<keyof typeof f, string | number>>) => `/staff/item-pages?${new URLSearchParams(Object.entries({ ...f, slug: '', page: 1, ...o }).filter(([k, v]) => v && !(k === 'page' && v === 1)).map(([k, v]) => [k, String(v)])).toString()}`;
  const cat = d.categories.find((c) => c.id === (d.one?.category_id ?? f.category)), name = (id: string) => d.categories.find((c) => c.id === id)?.name ?? id;
  const o = d.one, pages = Math.max(1, Math.ceil(d.total / PER)), num = (n: number) => n.toLocaleString('en-CA');
  const day = o && cat?.rent_day_pct && cat.min_day_cents ? rentDayCents(o.buy_cents, { rent_day_pct: Number(cat.rent_day_pct), min_day_cents: cat.min_day_cents }) : null;
  const shown = d.categories.reduce((n, c) => n + c.shown, 0), hidden = d.categories.reduce((n, c) => n + c.hidden, 0);
  if (o) return (
    <>
      <p><Link href={url({})}>Back to the list</Link></p>
      <h1>{o.name}</h1>
      <p><span className="badge">{stateLine(o)}</span> <span className="muted">{name(o.category_id)}</span></p>
      <div className="card"><h2>On the site</h2>
        <p>{o.hidden_reason ? 'Visitors do not see it. Its old address sends them to the category.' : <>Visitors can open <Link href={`/rent-a/${o.slug}`}>its page</Link>.</>}{o.staff_choice ? ' A person decided this.' : ' The rule decided this.'}</p>
        {o.hidden_reason === 'weapon' ? <p className="note">Weapons and ammunition are never shown, so there is no button for it.</p> : (
          <div className="row">
            {o.hidden_reason ? <Do name="item_page_set" values={{ id: o.slug, do: 'show' }} label="Show it" done="Shown on the site." /> : <Do name="item_page_set" values={{ id: o.slug, do: 'hide' }} label="Hide it" variant="ghost sm" done="Hidden. Nothing was deleted." />}
            {o.staff_choice ? <Do name="item_page_set" values={{ id: o.slug, do: 'rule' }} label="Let the rule decide" variant="ghost sm" done="The rule decides again." /> : null}
          </div>)}
      </div>
      {o.hidden_reason === 'weapon' ? null : <>
      <div className="card"><h2>Estimated new price</h2>
        <p className="muted small">{day ? `At ${money(o.buy_cents)} new, the page shows about ${money(day)} a day.` : 'Without a new price the page shows no estimate.'}</p>
        <Do name="item_page_set" values={{ id: o.slug, do: 'price' }} label="Save the price" done="Saved."><label className="field"><span>New price in dollars (empty for none)</span><input name="price" inputMode="decimal" maxLength={10} defaultValue={o.buy_cents ? String(o.buy_cents / 100) : ''} /></label></Do></div>
      <div className="card"><h2>Popular</h2>
        <p className="muted small">Popular items lead the category page and the chips on the rent pages, lowest number first.</p>
        <Do name="item_page_set" values={{ id: o.slug, do: 'popular' }} label="Save" done="Saved.">
          <label className="field"><span>Popular in {name(o.category_id)}</span><select name="popular" defaultValue={String(o.popular)}><option value="true">Yes</option><option value="false">No</option></select></label>
          <label className="field"><span>Order (1 comes first, empty is after the numbered ones)</span><input name="sort" inputMode="numeric" maxLength={4} defaultValue={o.popular_sort ?? ''} /></label></Do></div>
      </>}
      <details className="card"><summary>Where it came from</summary>
        <p className="small">{o.source_url ? <a href={o.source_url} rel="noopener">{o.source}</a> : o.source}{o.group ? `, ${o.group}` : ''}. {o.fact_count} facts; Google may list the page from {o.min_facts}. {o.buy_basis}.</p></details>
    </>
  );
  return (
    <>
      <h1>Item catalogue</h1>
      <p className="muted">The kinds of things people can look up on the site. Hide what nobody can rent; nothing is ever deleted.</p>
      <ul className="stats"><li><strong>{num(shown)}</strong> shown</li><li><strong>{num(hidden)}</strong> hidden</li></ul>
      <form method="get" className="form" role="search" aria-label="Find an item">
        <div className="row"><label className="field"><span>Name</span><input type="search" name="q" defaultValue={f.q} maxLength={80} /></label>
          <label className="field"><span>Category</span><select name="category" defaultValue={f.category}><option value="">All</option>{d.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="field"><span>Show</span><select name="state" defaultValue={f.state}>{STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></div>
        <div><button className="btn btn--primary sm">Find</button></div>
      </form>
      {f.state === 'hidden' ? <ul className="chips" aria-label="Why hidden"><li><Link href={url({ reason: '' })} aria-current={f.reason ? undefined : 'true'}>Every reason</Link></li>{Object.entries(d.reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => <li key={k}><Link href={url({ reason: k })} aria-current={f.reason === k ? 'true' : undefined}>{REASON[k] ?? k} ({num(n)})</Link></li>)}</ul> : null}
      <h2>{num(d.total)} {d.total === 1 ? 'item' : 'items'}</h2>
      {d.rows.length ? <ul className="linkrows" data-testid="item-rows">{d.rows.map((r) => <li key={r.slug}><Link href={url({ slug: r.slug })}><b>{r.name}</b><span className="small muted">{name(r.category_id)}{r.buy_cents ? ` · ${money(r.buy_cents)} new` : ''} · {stateLine(r)}</span></Link></li>)}</ul> : <p className="muted">Nothing matches. Try another word or choose All.</p>}
      {pages > 1 ? <nav className="pager" aria-label="Pages">{f.page > 1 ? <Link className="btn btn--ghost ghost sm" href={url({ page: f.page - 1 })} rel="prev">Previous</Link> : null}<span className="small muted">Page {f.page} of {num(pages)}</span>{f.page < pages ? <Link className="btn btn--ghost ghost sm" href={url({ page: f.page + 1 })} rel="next">Next</Link> : null}</nav> : null}
      <h2 id="percent">What a day costs, by category</h2>
      <p className="muted">The day price on an item page is this share of its new price, never under the lowest price.</p>
      {d.categories.filter((c) => c.rent_day_pct !== null && (!f.category || c.id === f.category)).map((c) => <details key={c.id} className="card" open={f.category === c.id}><summary>{c.name}: {Number(c.rent_day_pct)}%, at least {money(c.min_day_cents)} · {num(c.shown)} shown, {num(c.hidden)} hidden</summary>
        <Do name="item_model_set" values={{ id: c.id }} label="Save" done="Saved. Item pages use it at once."><div className="row"><label className="field"><span>Percent of the new price a day</span><input name="pct" inputMode="decimal" maxLength={5} required defaultValue={String(Number(c.rent_day_pct))} /></label><label className="field"><span>Lowest day price in dollars</span><input name="min_day" inputMode="decimal" maxLength={8} required defaultValue={String((c.min_day_cents ?? 0) / 100)} /></label></div></Do></details>)}
    </>
  );
}
