/** The largest launch-market cities, largest first (2021 census). The home page and footer lead with them. */
const LARGEST = ['toronto', 'mississauga', 'brampton', 'markham', 'vaughan', 'oakville', 'richmond-hill', 'burlington', 'oshawa', 'whitby', 'ajax', 'milton'];

/** Launch-market places for a short link list: the largest cities first, then the rest in the order given. */
export function biggestPlaces<P extends { id: string; gta: boolean }>(places: P[], n: number): P[] {
  const rank = (p: P) => { const i = LARGEST.indexOf(p.id); return i < 0 ? LARGEST.length : i; };
  return places.filter((p) => p.gta).sort((a, b) => rank(a) - rank(b)).slice(0, n);
}
