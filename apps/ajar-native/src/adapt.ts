// How the app draws a page the server describes (the kit's view document). Pure, no React Native import, so node --test
// covers it. The kit draws every block; the app gives its own parts, through the kit's `custom` blocks, to the few that a
// phone does better: long choices and dates in a form, rows with pictures, photo galleries, listing cards, wide tables.
import type { Block, Item, ViewDoc } from '@almash/kit/native-app/view';

/** `price` makes it a card of the marketplace: a square picture, the price first and bold, then the name on two lines. */
export type Card = { to: string; image?: string; alt?: string; title: string; lines: string[]; price?: string; unit?: string; /** words on the picture: "Example picture", "Photo: Sample Tents" */ tag?: string };
/** The cards of one page of a feed, and where the next page is: what `next` of a `cards` block answers. */
export function pageOf(d: ViewDoc): { cards: Card[]; next?: string } {
  for (const b of d.blocks) if (b.t === 'custom' && b.key === 'cards' && Array.isArray(b.props?.cards)) return { cards: b.props.cards as Card[], ...(typeof b.props.next === 'string' ? { next: b.props.next } : {}) };
  return { cards: [] };
}
/** One card per address: a feed that grew between two pages repeats some. */
export const once = (cards: Card[]): Card[] => [...new Map(cards.map((x) => [x.to, x])).values()];
const own = (key: string, props: Record<string, unknown>, id?: string): Block => ({ t: 'custom', key, props, ...(id ? { id } : {}) });

/** A card that is only a link with a title, a few lines and perhaps a picture: a listing. Anything else is null. */
export function cardOf(b: Block): Card | null {
  if (b.t !== 'card' || !b.to || b.icon || b.number) return null;
  const c: Card = { to: b.to, title: '', lines: [] };
  for (const x of b.blocks) {
    if (x.t === 'image' && !c.image) { c.image = x.src; c.alt = x.alt; }
    else if ((x.t === 'h2' || x.t === 'h3') && !c.title) c.title = x.text;
    else if (x.t === 'p' || x.t === 'quiet') c.lines.push(x.text);
    else if (x.t === 'badges') c.lines.push(...x.items.map((i) => i.text));
    else if (x.t === 'rich' && !x.parts.some((p) => p.to)) { const [first, ...rest] = x.parts.map((p) => p.text.trim()).filter(Boolean); if (!c.title && first) { c.title = first; if (rest.length) c.lines.push(rest.join(' ')); } else c.lines.push([first, ...rest].join(' ')); }
    else return null;
  }
  return c.title ? c : null;
}
/** A paragraph that is only a link is a button on a phone: a line of text is too small to tap. */
function lone(b: Extract<Block, { t: 'rich' }>): { label: string; to: string } | null {
  const words = b.parts.filter((p) => /[\p{L}\p{N}]/u.test(p.text));
  return words.length === 1 && words[0]!.to ? { label: words[0]!.text.trim(), to: words[0]!.to } : null;
}
/** A table that fits a phone stays a table; a wider one becomes one card a row on a phone. */
const COLUMNS = 3;

export function adaptBlocks(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.t === 'image' && !b.fit) {
      let j = i;
      while (j < blocks.length && blocks[j]!.t === 'image') j++;
      const photos = blocks.slice(i, j) as Extract<Block, { t: 'image' }>[];
      out.push(photos.length > 1 ? own('gallery', { photos: photos.map((p) => ({ src: p.src, alt: p.alt })), ratio: b.ratio ?? 1.33 }, b.id) : b);
      i = j - 1;
    } else if (cardOf(b)) {
      const cards: Card[] = [];
      let j = i;
      for (let c = cardOf(blocks[j]!); c; c = blocks[++j] ? cardOf(blocks[j]!) : null) cards.push(c);
      if (cards.some((c) => c.image)) { out.push(own('cards', { cards }, b.id)); i = j - 1; }
      else out.push(b);
    } else if (b.t === 'form' && !b.fields.some((f) => f.kind === 'file')) out.push(own('form', { form: b }, b.id));
    else if (b.t === 'list') out.push(own('rows', { title: b.title, items: b.items.map((x: Item) => ({ ...x })), empty: b.empty }, b.id));
    else if (b.t === 'stats') out.push(own('stats', { items: b.items }, b.id));
    else if (b.t === 'rich' && lone(b)) out.push({ t: 'button', kind: 'quiet', ...lone(b)!, ...(b.id ? { id: b.id } : {}) });
    else if (b.t === 'chips') out.push(own('chips', { items: b.items }, b.id));
    else if (b.t === 'table' && b.head.length > COLUMNS) out.push(own('records', { head: b.head, rows: b.rows, right: b.right ?? [] }, b.id));
    else if (b.t === 'card' || b.t === 'panel') out.push({ ...b, blocks: adaptBlocks(b.blocks) });
    else out.push(b);
  }
  return out;
}
/** A page with a grid of items uses the width of a tablet; text and forms keep a readable width. */
export const adapt = (d: ViewDoc): ViewDoc => { const blocks = adaptBlocks(d.blocks); return { ...d, blocks, ...(blocks.some((b) => b.t === 'custom' && b.key === 'cards' && !b.props?.rail) ? { wide: true } : {}) }; };

/** How many cards stand side by side: fewer when the person chose large text, so a name and a price keep whole words. */
export function across(cls: string, width: number, fontScale = 1): number {
  const n = cls === 'expanded' ? 5 : cls === 'medium' ? (width >= 960 ? 4 : 3) : width < 340 ? 1 : 2;
  return Math.max(1, n - (fontScale >= 1.3 ? 1 : 0) - (fontScale >= 2 ? 1 : 0));
}

/** The days of an item as the website's calendar has them: `booked` days are taken, `closed` days take no pickup or return
 *  (a rental may run over them), and nothing before `min` or after `max`. */
export type Days = { booked: Array<{ from: string; to: string }>; closed: Array<{ from: string; to: string }>; min: string; max: string };
/** Why a day cannot be chosen, or null when it can. `first` is the chosen first day when this box asks for the last. */
export function dayOff(day: string, days: Days, first = ''): 'not open' | 'taken' | 'no pickup or return' | null {
  if (day < days.min || day > days.max || (first && day < first)) return 'not open';
  // a last day past a taken day would rent over it
  if (days.booked.some((r) => (first ? r.to >= first && r.from <= day : r.from <= day && day <= r.to))) return 'taken';
  return days.closed.some((r) => r.from <= day && day <= r.to) ? 'no pickup or return' : null;
}

// Calendar days as plain "2026-12-24" text, never a Date with a time zone.
export type Day = { y: number; m: number; d: number };
export const dayText = (x: Day) => `${x.y}-${String(x.m).padStart(2, '0')}-${String(x.d).padStart(2, '0')}`;
export function readDay(s: string): Day | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const x = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  return x.m >= 1 && x.m <= 12 && x.d >= 1 && x.d <= daysIn(x.y, x.m) ? x : null;
}
export const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** The month as weeks from Sunday; null is a blank before the first or after the last day. */
export function monthGrid(y: number, m: number): Array<Array<number | null>> {
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = daysIn(y, m);
  const cells = [...Array.from({ length: lead }, () => null), ...Array.from({ length: n }, (_, i) => i + 1)] as Array<number | null>;
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}
export const addMonths = (y: number, m: number, n: number) => { const t = y * 12 + (m - 1) + n; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; };
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDay = (s: string) => { const x = readDay(s); return x ? `${MONTHS[x.m - 1]!.slice(0, 3)} ${x.d}, ${x.y}` : s; };
