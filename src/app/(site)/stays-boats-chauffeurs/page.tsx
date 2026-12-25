import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { KINDS, kindOf, PATH } from '@/features/supply/items';
import { SupplyCard } from '@/features/supply/SupplyCards';
import { supplyItems } from '@/server/supply';
import { boot } from '@/server/site';
import { count } from '@/lib/format';
import { WantedForm } from '@/features/wanted/WantedForm';

// REQ-031: small stays, boats, jet skis and chauffeurs from Ajar's own members and from Boook.ca, with one set of filters.
type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  return pageMeta(SITE, { title: 'Stays, boats, jet skis and chauffeurs', description: 'Small stays, boats, jet skis and chauffeurs from local people and companies. Filter by kind, town and price, then open one to see its days and book it.', path: PATH, noindex: Object.keys(await searchParams).length > 0 });
}
export default async function Supply({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, kind = kindOf(one(sp.kind)), town = one(sp.town).slice(0, 80), max = /^[0-9]{1,6}$/.test(one(sp.max)) ? one(sp.max) : '', q = one(sp.q).slice(0, 80), page = Math.min(Math.max(Number(one(sp.page)) || 1, 1), 500), per = 24;
  const r = await supplyItems({ per, ...(kind ? { kind } : {}), ...(town ? { town } : {}), ...(max ? { max } : {}), ...(q ? { q } : {}), ...(page > 1 ? { page } : {}) });
  const href = (over: Record<string, string>) => { const p = new URLSearchParams(Object.entries({ kind: kind ?? '', town, max, q, ...over }).filter(([, v]) => v)); return p.size ? `${PATH}?${p}` : PATH; };
  const pages = Math.max(1, Math.ceil(r.total / per)), filtered = !!(kind || town || max || q);
  return (
    <Page title="Stays, boats, jet skis and chauffeurs" path={PATH} wide lead="From local people and companies. The ones posted on Ajar are booked here. The others open on Boook.ca, our sister site, where you see their days and book.">
      <ul className="chips" aria-label="Kind"><li><Link href={href({ kind: '' })} aria-current={kind ? undefined : 'page'}>Everything</Link></li>{KINDS.map(([k, name]) => <li key={k}><Link href={href({ kind: k })} aria-current={kind === k ? 'page' : undefined}>{name}</Link></li>)}</ul>
      <form className="toolbar" action={PATH} method="get" role="search">
        {kind ? <input type="hidden" name="kind" value={kind} /> : null}
        <label className="field"><span>Words</span><input type="search" name="q" defaultValue={q} maxLength={80} /></label>
        <label className="field"><span>Town</span><select name="town" defaultValue={town}><option value="">Anywhere</option>{r.towns.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="field"><span>Highest price ($)</span><input name="max" inputMode="numeric" pattern="[0-9]*" defaultValue={max} /></label>
        <button className="btn btn--primary">Show</button>
      </form>
      <h2 id="supply-h">{r.total === 1 ? '1 to choose from' : `${count(r.total)} to choose from`}</h2>
      {r.rows.length ? <ul className="cards two" data-testid="supply-list">{r.rows.map((x) => <SupplyCard key={`${x.home}-${x.id}`} r={x} />)}</ul>
        : <p data-testid="supply-empty">{filtered ? <>Nothing matches these filters. <Link href={PATH}>Show everything</Link>, or tell us what you need below.</> : <>Nothing is posted yet. Tell us what you need below and we email you when it is.</>}</p>}
      {pages > 1 ? <nav className="row" aria-label="Pages">{page > 1 ? <Link className="btn btn--ghost ghost" href={href({ page: String(page - 1) })}>Previous page</Link> : null}<span className="muted">Page {count(page)} of {count(pages)}</span>{page < pages ? <Link className="btn btn--ghost ghost" href={href({ page: String(page + 1) })}>Next page</Link> : null}</nav> : null}
      {r.rows.length ? null : <WantedForm boot={await boot()} start={{ title: q || undefined, category: kind === 'stay' ? 'stays' : kind === 'chauffeur' ? 'chauffeur' : kind ? 'boats-watercraft' : undefined }} />}
      <section className="band" aria-labelledby="own-h"><h2 id="own-h">Have one of these?</h2><p>Post your cottage, boat, jet ski or driving service on Ajar. You set the price and say yes or no to every request.</p><p><Link className="btn btn--primary" href="/list-your-items">Start listing</Link></p></section>
    </Page>
  );
}
