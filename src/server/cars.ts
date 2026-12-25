import 'server-only';
import { fetchFleet, FLEET_BASE } from '@almash/kit/fleet-source';
import { env } from '@/lib/env';
import { tidyCars, type Car } from '@/features/cars/pick';

let last: Car[] = [];
/** Every car CarmaCars.ca shows, read again every five minutes. When that site does not answer, the last good list stays. */
export async function readCars(): Promise<Car[]> {
  const cars = tidyCars(await fetchFleet('ajar', env('FLEET_BASE') ? { base: env('FLEET_BASE') } : {}) as Car[], FLEET_BASE);
  if (cars.length) last = cars;
  return cars.length ? cars : last;
}
