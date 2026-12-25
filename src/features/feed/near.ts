import { allTowns, kmBetween, type ShopsRead, type Town } from '../shops/match.ts';

// Where the feed stands: the town a visitor chose, the point their browser gave after a tap, else Toronto. The choice is in
// one cookie on this site: a town's id, or a point rounded to about a kilometre.
export const NEAR_COOKIE = 'ajar_near';
export interface Where { place?: string; lat?: number; lng?: number; /** Toronto; Mississauga */ name: string; region: string; /** the browser's own position */ me: boolean }
type Places = Array<{ id: string; name: string; gta: boolean }>;
export const pointCookie = (lat: number, lng: number): string => `${lat.toFixed(2)},${lng.toFixed(2)}`;
const wordsOf = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'\u2019.]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\b(st|ste|sainte)\b/g, 'saint').trim();

export function whereIs(r: ShopsRead, places: Places, chosen: string | undefined): Where {
  const towns = allTowns(r, places), home: Where = { place: 'toronto', name: 'Toronto', region: 'Ontario', me: false };
  const t = chosen ? towns.find((x) => x.id === chosen) : undefined;
  if (t) return { place: t.id, name: t.name, region: t.region, me: false };
  const m = /^(-?\d{1,2}\.\d{1,2}),(-?\d{1,3}\.\d{1,2})$/.exec(chosen ?? '');
  if (!m) return home;
  const at = { lat: Number(m[1]), lng: Number(m[2]) };
  let best: Town | null = null, km = Infinity;
  for (const x of towns) { const p = r.places[x.id]; if (!p) continue; const d = kmBetween(at, { lat: Number(p[0]), lng: Number(p[1]) }); if (d < km) { km = d; best = x; } }
  return { ...at, name: best?.name ?? 'you', region: best?.region ?? 'Ontario', me: true };
}
/** Towns that start with, or hold, what was typed: "st cath", "Trois-Rivieres", "Hamilton, Ontario". Every town of Canada that Ajar knows. */
export function findTowns(r: ShopsRead, places: Places, typed: string, n = 8): Town[] {
  const [first = '', ...rest] = typed.split(','), key = wordsOf(first), region = wordsOf(rest.join(' '));
  if (key.length < 2) return [];
  const score = (x: Town) => { const w = wordsOf(x.name); return w === key ? 0 : w.startsWith(key) ? 1 : w.includes(` ${key}`) ? 2 : 9; };
  return allTowns(r, places).filter((x) => !region || wordsOf(x.region).startsWith(region)).map((x) => [score(x), x] as const).filter(([s]) => s < 9)
    .sort((a, b) => a[0] - b[0] || Number(b[1].gta) - Number(a[1].gta) || Number(a[1].name.includes('(')) - Number(b[1].name.includes('(')) || a[1].name.localeCompare(b[1].name)).slice(0, n).map(([, x]) => x);
}
