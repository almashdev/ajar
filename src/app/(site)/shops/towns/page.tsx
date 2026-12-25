import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { boot } from '@/server/site';
import { readShops } from '@/server/shops';
import { allTowns, countIn, pickShops, provinceOf, provincesOf, townGroups, townOf } from '@/features/shops/match';
import { ShopCard, ShopsCredit, ShopsHonest } from '@/features/shops/ShopCards';
import { WantedForm } from '@/features/wanted/WantedForm';
import { Crumbs, JsonLd } from '@/features/site/parts';
import { count, plural } from '@/lib/format';

// The list of rental shops themselves, by province, town and category; what they rent stands in the feed at /shops. The plain page is indexed; a filtered one is for people, because
// the town and category pages hold the same shops with more around them.
type SP = Promise<Record<string, string | string[] | undefined>>;
const PER = 24, /** towns shown at once, the biggest first */ MANY = 24;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.slice(0, 80) || undefined;
export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  const [sp, r] = await Promise.all([searchParams, readShops()]);
  return pageMeta(SITE, { title: 'Rental shops by province and town', description: 'Every rental shop on Ajar by province and town, with what each one rents: tools, party gear, bikes, skis, formal wear and more. Asking is free.', path: '/shops/towns', noindex: Object.keys(sp).length > 0 || r.shops.length < r.min_shops });
}
export default async function Shops({ searchParams }: { searchParams: SP }) {
  const [sp, b, r] = await Promise.all([searchParams, boot(), readShops()]);
  const every = allTowns(r, b.places).filter((p) => countIn(r, p.id)), provinces = provincesOf(r, every);
  // the province first, then a town of it: a town outside the chosen province gives way to the province
  const said = one(sp.province)?.toUpperCase(), asked = townOf(r, b.places, one(sp.place)), pick = provinces.find((p) => p.code === said);
  const place = asked && (!pick || provinceOf(r, asked.id) === pick.code) ? asked : undefined, province = pick ?? provinces.find((p) => place && p.code === provinceOf(r, place.id));
  const q = one(sp.q), cat = b.categories.find((c) => c.id === one(sp.category));
  const list = pickShops(r, { q, place: place?.id, province: province?.code, category: cat?.id });
  const pages = Math.max(1, Math.ceil(list.length / PER)), page = Math.min(Math.max(Math.trunc(Number(one(sp.page))) || 1, 1), pages);
  const href = (n: number, over: Record<string, string> = {}) => { const p = new URLSearchParams(Object.entries({ q: q ?? '', province: province?.code ?? '', place: place?.id ?? '', category: cat?.id ?? '', page: n > 1 ? String(n) : '', ...over }).filter(([, v]) => v)).toString(); return p ? `/shops/towns?${p}` : '/shops/towns'; };
  const inside = province ? every.filter((t) => provinceOf(r, t.id) === province.code).sort((a, z) => countIn(r, z.id) - countIn(r, a.id) || a.name.localeCompare(z.name)) : [], byName = [...inside].sort((a, z) => a.name.localeCompare(z.name));
  const cats = b.categories.map((c) => ({ ...c, n: r.shops.filter((s) => s.items.some((i) => i.category_id === c.id)).length })).filter((c) => c.n).sort((a, z) => z.n - a.n);
  const plain = !q && !province && !cat, where = place ? `, ${place.name}` : province ? `, ${province.name}` : '', trail = [['Home', '/'], ['Rental shops', '/shops'], ['By town']] as const;
  const town = (p: { id: string; name: string }) => <li key={p.id}><Link href={href(1, { place: p.id })} aria-current={place?.id === p.id ? 'page' : undefined}>{p.name} ({countIn(r, p.id)})</Link></li>;
  return (
    <div className="wrap">
      <JsonLd trail={trail} path="/shops/towns" />
      <Crumbs trail={trail} />
      <h1>Rental shops by town</h1>
      <p className="muted">{r.shops.length ? `${plural(r.shops.length, 'rental shop')} in ${plural(every.length, 'town')}. Open a shop to see what it rents and how to reach it, or ask through Ajar.` : 'No rental shops are listed right now.'}</p>
      <ShopsHonest />
      <form className="toolbar" action="/shops/towns" method="get" role="search">
        <label className="field"><span>Item or shop name</span><input type="search" name="q" defaultValue={q ?? ''} placeholder="Party tent" /></label>
        <label className="field"><span>Province</span><select name="province" defaultValue={province?.code ?? ''}><option value="">All of Canada</option>{provinces.map((p) => <option key={p.code} value={p.code}>{p.name} ({count(p.shops)})</option>)}</select></label>
        {province ? <label className="field"><span>Town</span><select name="place" defaultValue={place?.id ?? ''}><option value="">All of {province.name}</option>{byName.map((p) => <option key={p.id} value={p.id}>{p.name} ({countIn(r, p.id)})</option>)}</select></label> : null}
        <label className="field"><span>What it rents</span><select name="category" defaultValue={cat?.id ?? ''}><option value="">Everything</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name} ({count(c.n)})</option>)}</select></label>
        <button className="btn btn--primary">Show</button>
      </form>
      {province ? <nav aria-labelledby="where-h" data-testid="towns"><h2 id="where-h" className="h3">Towns in {province.name}</h2>
        <ul className="chips">{inside.slice(0, MANY).map(town)}</ul>
        {inside.length > MANY ? <details className="town-group"><summary>All {inside.length} towns, by name</summary><ul className="chips">{byName.map(town)}</ul></details> : null}
        <p className="small"><Link href={href(1, { province: '', place: '' })}>All of Canada</Link></p></nav>
        : provinces.length > 1 ? <nav aria-labelledby="where-h" data-testid="provinces"><h2 id="where-h" className="h3">Choose your province</h2>
          <ul className="chips">{provinces.map((p) => <li key={p.code}><Link href={href(1, { province: p.code })} rel="nofollow">{p.name} ({count(p.shops)})</Link></li>)}</ul></nav> : null}
      <h2 aria-live="polite">{plain ? 'All rental shops' : `${plural(list.length, 'rental shop')}${cat ? ` for ${cat.name.toLowerCase()}` : ''}${where}`}</h2>
      {pages > 1 ? <p className="small muted">Page {page} of {count(pages)}</p> : null}
      {list.length ? <ul className="shop-cards" data-testid="shops">{list.slice((page - 1) * PER, page * PER).map((s) => <ShopCard key={s.slug} r={r} s={s} />)}</ul> : <p className="card center">No shop matches. Try another town, or tell us what you need.</p>}
      {pages > 1 ? <nav className="pager" aria-label="Pages">
        {page > 1 ? <Link className="btn btn--ghost btn--sm ghost sm" href={href(page - 1)} rel="prev">Previous page</Link> : null}
        {page < pages ? <Link className="btn btn--ghost btn--sm ghost sm" href={href(page + 1)} rel="next">Next page</Link> : null}</nav> : null}
      {list.length ? null : <WantedForm boot={b} start={{ title: q, place: place?.id, category: cat?.id }} />}
      {plain && page === 1 ? <>
        <h2>Shops by town</h2>
        {townGroups(every).map((g) => <details key={g.region} className="town-group"><summary>{g.region} ({plural(g.towns.length, 'town')})</summary><ul className="chips">{g.towns.map((p) => <li key={p.id}><Link href={`/in/${p.id}`}>{p.name} ({countIn(r, p.id)})</Link></li>)}</ul></details>)}
        <h2>Shops by what they rent</h2>
        <ul className="chips">{cats.map((c) => <li key={c.id}><Link href={`/rent/${c.id}`}>{c.name} ({count(c.n)})</Link></li>)}</ul></> : null}
      {r.shops.length ? <ShopsCredit /> : null}
    </div>
  );
}
