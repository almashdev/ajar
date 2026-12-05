// On-site search ranking (from CarmaCars features/search/index-items.ts, brand-neutral). Pure: the server builds the list,
// the browser ranks it, the tests share it. Each brand supplies its own items (pages, portals, products, places, guides).

export type Group = string;
export interface Item {
  /** what is shown */ t: string;
  /** the line under it */ s?: string;
  /** where it goes (a path on this site) */ h: string;
  /** the group key */ g: Group;
  /** more words it answers to (not shown) */ w?: string;
}

/** Lower case, accents and punctuation off, for matching. */
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** The items that match every word typed, best first: a title that starts with the query, then a title word that does,
 *  then a title containing it, then the other words. Sign-in words lift the 'portals' group. At most `max`. */
export function rankItems(items: Item[], query: string, max = 20): Item[] {
  const q = norm(query);
  if (!q) return [];
  const words = q.split(' ');
  const scored: Array<[number, number, Item]> = [];
  items.forEach((it, i) => {
    const t = norm(it.t);
    const all = `${t} ${norm(it.s ?? '')} ${norm(it.w ?? '')}`;
    if (!words.every((w) => all.includes(w))) return;
    let score = 0;
    if (t.startsWith(q)) score += 100;
    else if ((' ' + t).includes(' ' + q)) score += 60;
    else if (t.includes(q)) score += 40;
    for (const w of words) { if ((' ' + t).includes(' ' + w)) score += 10; else if (t.includes(w)) score += 5; }
    if (it.g === 'portals' && /sign|login|log in|portal/.test(q)) score += 15;
    scored.push([score, i, it]);
  });
  return scored.sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, max).map((x) => x[2]);
}

/** Checks a brand's list: local paths only, each once, every group named. Returns the problems (empty = fine). */
export function checkItems(items: Item[], groups: Record<string, string>): string[] {
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if (!it.h.startsWith('/') || it.h.startsWith('//')) bad.push(`not a local path: ${it.h}`);
    if (!(it.g in groups)) bad.push(`unknown group "${it.g}": ${it.t}`);
    const k = `${it.h} ${it.t}`;
    if (seen.has(k)) bad.push(`twice: ${k}`);
    seen.add(k);
  }
  return bad;
}

/** The index route's answer: items cached by the brand; `mine` is the optional signed-in records search. */
export interface RecordGroup { key: string; label: string; rows: Array<{ title: string; sub: string; href: string }> }
