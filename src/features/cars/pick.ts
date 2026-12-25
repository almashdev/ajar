import type { FleetCar } from '@almash/kit/fleet-source';

// The CarmaCars.ca cars on Ajar (REQ-030, REQ-032): which ones answer a search, a class or a price. Plain filtering, no database.
/** The feed also carries the shape of the car; the kit passes it through. */
export type Car = FleetCar & { body_style?: string | null };
export const CARS_PATH = '/cars-for-rent';
export const CAR_CATEGORY = 'vehicles-trailers';
export const CLASSES: Array<[string, string]> = [['economy', 'Economy'], ['standard', 'Standard'], ['suv', 'SUV'], ['premium', 'Premium'], ['luxury', 'Luxury'], ['exotic', 'Exotic']];
export const className = (c: string): string => CLASSES.find(([k]) => k === c)?.[1] ?? c.charAt(0).toUpperCase() + c.slice(1);
export type CarSort = 'mixed' | 'low' | 'high';

/** The feed gives some pictures as a path on its own site (a drawing until the car has photos): the full address here, and
 *  the cars with their own photos first. */
export function tidyCars(cars: Car[], base: string): Car[] {
  const drawn = (c: Car) => !c.photo || c.photo.startsWith('/');
  return [...cars.filter((c) => !drawn(c)), ...cars.filter(drawn).map((c) => ({ ...c, photo: c.photo ? base + c.photo : null }))];
}
const clean = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// words that mean "a car" and say nothing about which one
const ANY = new Set(['car', 'cars', 'vehicle', 'vehicles', 'auto', 'automobile', 'rent', 'rental', 'rentals', 'hire', 'a', 'an', 'the', 'for', 'to', 'in', 'near', 'me', 'toronto', 'gta']);
const SAME: Record<string, string> = { benz: 'mercedes benz', chevy: 'chevrolet', vw: 'volkswagen', sports: 'exotic', sport: 'exotic', supercar: 'exotic', cheap: 'economy', suvs: 'suv', sedans: 'sedan', coupes: 'coupe', convertibles: 'convertible', trucks: 'truck', pickup: 'truck', ev: 'electric', tesla: 'tesla' };
export function pickCars(cars: Car[], f: { q?: string; cls?: string; max?: number | null; sort?: CarSort } = {}): Car[] {
  const typed = clean(f.q ?? '').split(' ').filter(Boolean), said = typed.filter((w) => !ANY.has(w)).map((w) => SAME[w] ?? w);
  const out = cars.filter((c) => {
    if (f.cls && c.class !== f.cls) return false;
    if (f.max && c.daily_cad > f.max) return false;
    if (!said.length) return true;
    const text = ` ${clean([c.name, c.make, c.model, c.class, c.body_style ?? '', c.fuel, c.year ?? ''].join(' '))} `;
    return said.every((w) => text.includes(` ${w}`));
  });
  if (f.sort === 'low') return [...out].sort((a, b) => a.daily_cad - b.daily_cad);
  if (f.sort === 'high') return [...out].sort((a, b) => b.daily_cad - a.daily_cad);
  return out;
}
/** "5 seats · SUV · Toronto" */
export const carFacts = (c: Car): string => [c.seats ? `${c.seats} seats` : null, className(c.class), c.area].filter(Boolean).join(' · ');
