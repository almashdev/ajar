// The titles of the grid: 20 to 60 characters, and in one place (or one item) no two pages share one (almash REQ-134). Each is said
// shorter and shorter until it fits with the name of the place (kit place-titles).
import { placeTitle as kitTitle } from '@almash/kit/src/seo/place-titles.ts';
import type { Term } from './estimate.ts';
import type { LendAngle } from './grammar.ts';
import { words, type NameKind } from './words.ts';

export interface Named { name: string; kind: NameKind }
/** A long name said by its first word and its last ones ("Commercial extraction machine"): the words in between go first. */
const brief = (s: string, n: number): string => {
  const w = s.split(' '), long = () => w.join(' ').length > n;
  while (w.length > 2 && (long() || /^(and|or|of|for|with|in|on|the|a|&)$/i.test(w[1]!))) w.splice(1, 1);
  if (n < 16 && long() && w.length > 1) w.shift();
  return w.join(' ');
};
const bare = (s: string): string => s.replace(/\s*\(.*?\)/g, '');
const placeTitle: typeof kitTitle = (...a) => { const t = kitTitle(...a); return t.charAt(0).toUpperCase() + t.slice(1); };
const all = (...x: string[]): string[] => [...new Set(x)];
/** The name, then without its brackets, then fewer and fewer of its words. */
const says = (s: string): string[] => [s, bare(s), ...[34, 24, 16, 12].map((n) => brief(bare(s), n))];
const AFTER = ' on Ajar: prices';

export const itemTitle = (x: Named, place: string[] | null): string => {
  const w = words(x.name, x.kind);
  return place ? placeTitle(says(w.name).flatMap((n) => [`${n} rental`]), place, AFTER) : placeTitle([`Rent ${w.a}: prices and how it works`, `Rent ${w.a}: prices`, `Rent ${w.a}`, ...says(w.n).map((n) => `Rent ${n}`)], null, AFTER);
};
export const termTitle = (x: Named, t: Pick<Term, 'kind' | 'name'>, place: string[] | null): string => {
  const w = words(x.name, x.kind), use = bare(t.name), noun = use.replace(/^an? /, '');
  return placeTitle([...(t.kind === 'season' ? [`${w.name} rental, ${noun}`] : [`${w.name} rental for ${use}`, `${w.name} for ${use}`]), ...says(w.name).map((n) => `${n}, ${noun}`)], place, AFTER);
};
export const versusTitle = (a: Named, b: Named, place: string[] | null): string => {
  const x = says(words(a.name, a.kind).name), y = says(words(b.name, b.kind).n);
  const both = all(...x.map((n, i) => `${n} or ${y[i]}`));
  return placeTitle(place ? both : [`${both[0]}: which to rent?`, ...both.map((s) => `${s}: which?`), ...both], place, ': which to rent?');
};
export const buyTitle = (x: Named): string => { const w = words(x.name, x.kind); return placeTitle([`Rent or buy ${w.a}?`, ...says(w.n).map((n) => `Rent or buy ${n}?`)], null, ' What each one costs'); };
export const earnTitle = (x: Named, place: string[] | null): string => { const w = words(x.name, x.kind); return placeTitle([`Earn from renting out your ${w.n}`, `Rent out your ${w.n}`, ...says(w.n).map((n) => `Rent out ${n}`)], place, ' and earn'); };
const ANGLE: Record<LendAngle, (a: string, n: string) => string[]> = {
  earnings: (a, n) => [`Earn renting out ${a}`, `Earn with ${a}`, ...says(n).map((s) => `Earnings: ${s}`)],
  'how-to-list': (a, n) => [`How to list ${a} for rent`, `How to list ${a}`, ...says(n).map((s) => `List ${s}`)],
  rules: (a, n) => [`Rules for renting out ${a}`, `Lending rules: ${n}`, ...says(n).map((s) => `Rules: ${s}`)],
  safety: (a, n) => [`Renting out ${a} safely`, `Lend ${a} safely`, ...says(n).map((s) => `Safety: ${s}`)]
};
export const lendTitle = (x: Named, angle: LendAngle, place: string[] | null): string => { const w = words(x.name, x.kind); return placeTitle(ANGLE[angle](w.a, w.n), place, ' on Ajar'); };
/** /where/<place>. The page of the listings themselves, /in/<town>, says "Rent anything in". */
export const whereTitle = (place: string[]): string => placeTitle(['Things to rent', 'To rent'], place, ' from people nearby');
