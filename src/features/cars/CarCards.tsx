import Link from 'next/link';
import { FLEET_CREDIT } from '@almash/kit/fleet-source';
import { readCars } from '@/server/cars';
import { carFacts, CAR_CATEGORY, CARS_PATH, pickCars, type Car } from './pick';

/** One car, in the same card as every listing. It opens the car on CarmaCars.ca, where it is booked. */
export function CarCard({ c, eager }: { c: Car; eager?: boolean }) {
  return (
    <li className="lcard" data-car={c.id}><a href={c.book_url} rel="noopener">
      <div className="ph">{c.photo ? <img src={c.photo} alt={c.photo_alt ?? c.name} width={400} height={300} loading={eager ? 'eager' : 'lazy'} decoding="async" /> : null}</div>
      <div className="body"><h3>{c.name}</h3><span className="price">${c.daily_cad.toLocaleString('en-CA')} a day</span><span className="muted small">{carFacts(c)}</span><span className="muted small">{FLEET_CREDIT}</span></div>
    </a></li>
  );
}
export interface CarAsk { q?: string; category?: string; /** false on a page about a town outside the GTA */ gta?: boolean }
/** The cars that belong on a page: all of them, or the ones a search is about; none on a page about another category or another town. */
export async function carsFor({ q, category, gta = true }: CarAsk): Promise<Car[]> {
  return gta && (!category || category === CAR_CATEGORY) ? pickCars(await readCars(), { q }) : [];
}
/** A row of cars with a link to every one of them. Nothing at all when none fits. */
export function CarRow({ cars, q, title = 'Cars for rent', max = 8 }: { cars: Car[]; q?: string; title?: string; max?: number }) {
  if (!cars.length) return null;
  return (
    <section aria-labelledby="cars-h" data-testid="car-row">
      <h2 id="cars-h">{title}</h2>
      <ul className="cards two">{cars.slice(0, max).map((c) => <CarCard key={c.id} c={c} />)}</ul>
      {cars.length > max ? <p style={{ marginTop: 16 }}><Link className="btn btn--ghost ghost" href={q ? `${CARS_PATH}?q=${encodeURIComponent(q)}` : CARS_PATH}>See all {cars.length} cars</Link></p> : null}
    </section>
  );
}
