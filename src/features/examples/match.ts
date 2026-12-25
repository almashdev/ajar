import photos from '../../../data/examples.json' with { type: 'json' };
import { DRAWN, FALL } from './drawn.ts';

// The example picture of an item that has none of its own (Dec 25: "If they don't have pics then give it photos"). A photo of
// data/examples.json comes first; without one, Ajar's own drawing. Among several, the item's id chooses, so a feed varies and
// an item keeps its picture. Never shown as the exact item: every place that draws one says "Example photo", or "Example picture" under a drawing.
export interface ExampleFile { file: string; source?: string; licence?: string; author?: string }
export interface ExampleEntry { kind: string; words?: string[]; files: ExampleFile[] }
export interface Example { src: string; /** 600 px wide; never an SVG, so the phone app can show it */ small: string; alt: string; credit: { text: string; url: string | null } | null }
type Row = { id: string; title: string; tag: string | null; category_id: string };
interface Kind { kind: string; words: string[]; files: ExampleFile[] | null }

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const nameOf = (kind: string) => kind.replace(/[-_]+/g, ' ');
const stem = (w: string) => (w.length > 3 ? w.replace(/(?<=ch|sh|ss|x)es$|(?<!s)s$/, '') : w);
const stems = (s: string) => plain(s).split(' ').filter(Boolean).map(stem);
const drawnWords = (kind: string) => (DRAWN[kind] ?? '').split(',');
const phrases = (kind: string, words: string[]) => [...new Set([nameOf(kind), ...words].map((w) => stems(w).join(' ')).filter(Boolean))];
const drawn: Kind[] = Object.keys(DRAWN).map((kind) => ({ kind, words: phrases(kind, drawnWords(kind)), files: null }));
const kindsOf = (list: ExampleEntry[]): Kind[] => list.filter((x) => x.files.length).map((x) => ({ kind: x.kind, words: phrases(x.kind, x.words?.length ? x.words : drawnWords(x.kind)), files: x.files }));

// after these words a name says what the thing is for or comes with ("Folding table with chairs", "Chaise pour enfant")
const CUT = new Set(['with', 'for', 'includ', 'including', 'incl', 'and', 'avec', 'pour', 'de', 'du', 'des', 'd', 'a', 'au', 'en', 'et', 'in', 'on', 'from', 'by', 'w']);
/** The kind whose words fit the name best. The thing itself stands last in English ("tent heater" is a heater), before any
 *  "with" or "for"; the longer phrase wins a tie ("pool table" over "table"). */
function byWords(kinds: Kind[], title: string): Kind | null {
  const cut = title.search(/[(,;:|/]| - /), words = stems(title), head = cut > 2 ? stems(title.slice(0, cut)).length : words.length;
  const at = words.findIndex((w, i) => i > 0 && CUT.has(w)), end = Math.min(head, at > 0 ? at : words.length);
  let best: Kind | null = null, top = -1;
  for (const k of kinds) for (const phrase of k.words) {
    const p = phrase.split(' ');
    for (let i = 0; i + p.length <= words.length; i++) {
      if (!p.every((w, j) => words[i + j] === w)) continue;
      const score = (i < end ? 10_000 : 0) + Math.min(i + p.length, i < end ? end : words.length) * 100 + p.length * 10 + phrase.length / 100;
      if (score > top) { top = score; best = k; }
    }
  }
  return best;
}
const byName = (kinds: Kind[], name: string | null) => (name ? kinds.find((k) => k.kind === name) ?? kinds.find((k) => k.kind === FALL[name]) ?? null : null);
const pick = (kinds: Kind[], r: Row) => byWords(kinds, r.title) ?? byName(kinds, r.tag) ?? byName(kinds, r.category_id);
/** What the item is, in a word or two, to search for others like it: "folding table". Null when no word of the name says it. */
export const plainKind = (title: string): string | null => { const k = byWords(drawn, title); return k ? nameOf(k.kind) : null; };
/** The same number for the same id, spread evenly (FNV-1a). */
export function hash(id: string): number { let h = 0x811c9dc5; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0; return h; }

// one list of kinds: a photo stands in for the drawing of its own kind only, so a library that knows chairs and not tables
// never shows a chair for "Folding table with chairs"
const withPhotos = (list: ExampleEntry[]): Kind[] => { const own = kindsOf(list); return [...own, ...drawn.filter((d) => !own.some((k) => k.kind === d.kind))]; };
const fileOf = (kind: string, file: string) => (file.startsWith('/') ? file : `/examples/${file.includes('/') ? '' : `${kind}/`}${file.replace(/^(?:public\/)?examples\//, '')}`);
const smallOf = (src: string) => src.replace(/\.webp$/, '-s.webp');
const KINDS = withPhotos(photos as ExampleEntry[]);
/** Every photo of the library with who made it, for /photo-credits. */
export const photoCredits = (library: ExampleEntry[] = photos as ExampleEntry[]) => library.flatMap((e) => e.files.map((x) => ({ kind: nameOf(e.kind), small: smallOf(fileOf(e.kind, x.file)), author: x.author ?? '', licence: x.licence ?? '', source: x.source ?? null })));
export function examplePhoto(row: Row, library: ExampleEntry[] | null = null): Example | null {
  const k = pick(library ? withPhotos(library) : KINDS, row);
  if (!k) return null;
  const alt = `An example of the kind: ${nameOf(k.kind)}`;
  if (!k.files) { const f = `/examples/drawn/${k.kind}-${(hash(row.id) % 3) + 1}`; return { src: `${f}.svg`, small: `${f}.webp`, alt, credit: null }; }
  const x = k.files[hash(row.id) % k.files.length]!, src = fileOf(k.kind, x.file);
  return { src, small: smallOf(src), alt, credit: x.author || x.licence ? { text: [x.author, x.licence].filter(Boolean).join(', '), url: x.source ?? null } : null };
}
