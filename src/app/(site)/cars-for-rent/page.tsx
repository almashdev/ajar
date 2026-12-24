import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { plural } from '@/lib/format';
import { CarCard } from '@/features/cars/CarCards';
import { CARS_PATH, CLASSES, pickCars, type CarSort } from '@/features/cars/pick';
import { readCars } from '@/server/cars';

// REQ-030 and REQ-032: every car on Ajar is a CarmaCars.ca car, and is booked there.
type SP = Promise<Record<string, string | string[] | undefined>>;
const PER = 48;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
export async function generateMetadata({ searchParams }: { searchParams: SP }) {
  return pageMeta(SITE, { title: 'Cars for rent in Toronto and the GTA', description: 'Rent a car in Toronto and the GTA. Every car is booked through CarmaCars.ca, with the price and photos shown before you ask.', path: CARS_PATH, noindex: Object.keys(await searchParams).length > 0 });
}
export default async function CarsForRent({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams, all = await readCars();
  const q = one(sp.q).slice(0, 80), cls = CLASSES.some(([k]) => k === one(sp.class)) ? one(sp.class) : '', max = /^[0-9]{1,5}$/.test(one(sp.max)) ? one(sp.max) : '', sort: CarSort = one(sp.sort) === 'low' ? 'low' : one(sp.sort) === 'high' ? 'high' : 'mixed';
  const cars = pickCars(all, { q, cls, max: max ? Number(max) : null, sort });
  const pages = Math.max(1, Math.ceil(cars.length / PER)), page = Math.min(Math.max(Number(one(sp.page)) || 1, 1), pages), shown = cars.slice((page - 1) * PER, page * PER);
  const href = (k: string, n = 1) => { const p = new URLSearchParams(Object.entries({ q, class: k, max, sort: sort === 'mixed' ? '' : sort, page: n > 1 ? String(n) : '' }).filter(([, v]) => v)); return p.size ? `${CARS_PATH}?${p}` : CARS_PATH; };
  return (
    <Page title="Cars for rent in Toronto and the GTA" path={CARS_PATH} wide lead="Every car here is real and is booked through CarmaCars.ca. Pick one and finish the booking there.">
      {all.length ? <>
        <ul className="chips" aria-label="Kind of car"><li><Link href={href('')} aria-current={cls ? undefined : 'page'}>All cars</Link></li>{CLASSES.filter(([k]) => all.some((c) => c.class === k)).map(([k, name]) => <li key={k}><Link href={href(k)} aria-current={cls === k ? 'page' : undefined}>{name}</Link></li>)}</ul>
        <form className="toolbar" action={CARS_PATH} method="get" role="search">
          {cls ? <input type="hidden" name="class" value={cls} /> : null}
          <label className="field"><span>Make or model</span><input type="search" name="q" defaultValue={q} maxLength={80} /></label>
          <label className="field"><span>Highest price a day ($)</span><input name="max" inputMode="numeric" pattern="[0-9]*" defaultValue={max} /></label>
          <label className="field"><span>Order</span><select name="sort" defaultValue={sort}><option value="mixed">A mix</option><option value="low">Lowest price first</option><option value="high">Highest price first</option></select></label>
          <button className="btn btn--primary">Show</button>
        </form>
        <h2 id="cars-h">{cars.length === all.length ? `${cars.length} cars you can book` : `${plural(cars.length, 'car')} of ${all.length}`}</h2>
        {cars.length ? <><ul className="cards two" data-testid="cars">{shown.map((c, i) => <CarCard key={c.id} c={c} eager={i < 4} />)}</ul>{pages > 1 ? <nav className="row" aria-label="Pages of cars" style={{ marginTop: 20 }}>{page > 1 ? <Link className="btn btn--ghost ghost" href={href(cls, page - 1)}>Previous</Link> : null}<span className="muted">Page {page} of {pages}</span>{page < pages ? <Link className="btn btn--ghost ghost" href={href(cls, page + 1)}>Next</Link> : null}</nav> : null}</> : <p>No car fits all of that. <Link href={CARS_PATH}>See every car</Link>.</p>}
      </> : <p>The car list did not load. Try again in a minute, or see every car on CarmaCars.ca.</p>}
      <p>Own a car you want to rent out? <a href="https://carmacars.ca/list-your-car" rel="noopener">CarmaCars.ca takes it from there</a>. For tools, party gear and everything else, <Link href="/rent">browse all rentals</Link>.</p>
    </Page>
  );
}
