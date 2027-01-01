import 'server-only';
import type { Kind } from '@almash/kit/by-category';
import { api } from '@/lib/db/repo';
import { lastGood } from '@/lib/last-good';
import { CARS_PATH } from '@/features/cars/pick';
import type { Where } from '@/features/feed/near';
import { pickedHref, type PickAsk } from '@/features/pick/words';
import { currentAccount } from '@/server/account';
import { readCars } from '@/server/cars';

// Rent by kind (REQ-053). Cars are picked where every car is: the cars page has the same choice by class.
// a point counts to a tenth of a degree (about 10 km), so neighbours share one read
const tenth = (n: number | undefined) => (n === undefined ? n : Math.round(n * 10) / 10);
const at = (w: Where) => (w.place ? { place: w.place } : { lat: tenth(w.lat), lng: tenth(w.lng) }), kept = new Map<string, { at: number; value: Promise<Kind[]> }>();
/** The kinds with what each starts from around a town: read once in ten minutes for each town. */
export function pickKinds(w: Where): Promise<Kind[]> {
  const key = JSON.stringify(at(w)), old = kept.get(key);
  if (old && Date.now() - old.at < 600_000) return old.value;
  const value = lastGood(`kinds:${key}`, () => api<Kind[]>('kinds', at(w))).catch(() => { kept.delete(key); return []; });
  kept.set(key, { at: Date.now(), value }); if (kept.size > 200) kept.delete(kept.keys().next().value!);
  return value;
}
/** Every kind as a tile, those with something to rent first, cars at the end of them. */
export async function kindTiles(w: Where): Promise<Kind[]> {
  const [kinds, cars] = await Promise.all([pickKinds(w), readCars().catch(() => [])]), low = cars.length ? Math.min(...cars.map((c) => Number(c.daily_cad))) : null;
  const car: Kind = { code: 'car', label: 'Car', line: 'Booked on CarmaCars.ca', open: low !== null, from_cents: low === null ? null : Math.round(low * 100), per: 'a day', href: CARS_PATH };
  return [...kinds.filter((k) => k.open), ...(car.open ? [car] : []), ...kinds.filter((k) => !k.open)];
}
/** The page of the pick, or null when nothing of the kind is near. */
export async function pickFor(w: Where, a: PickAsk): Promise<string | null> {
  const me = await currentAccount().catch(() => null), r = await api<{ url: string } | null>('pick', { ...at(w), ...a, ...(me ? { account_id: me.id } : {}) });
  return r && pickedHref(r.url, a);
}
