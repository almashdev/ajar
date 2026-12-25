import { readCars } from '@/server/cars';
import { CAR_CATEGORY, pickCars, type Car } from './pick';

export interface CarAsk { q?: string; category?: string; /** false on a page about a town outside the GTA */ gta?: boolean }
/** The cars that belong on a page: all of them, or the ones a search is about; none on a page about another category or another town. */
export async function carsFor({ q, category, gta = true }: CarAsk): Promise<Car[]> {
  return gta && (!category || category === CAR_CATEGORY) ? pickCars(await readCars(), { q }) : [];
}
