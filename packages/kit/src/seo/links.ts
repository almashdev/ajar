// Internal linking helpers: hub and spoke, related pages by shared tags, orphan and dead-link detection over a page
// graph, anchor-text checks. Pure; the CI audit feeds it the crawl (quality.ts) and a business feeds it its own records.

export interface PageNode { path: string; title: string; tags?: readonly string[]; hub?: string | null; noindex?: boolean }

/** Related pages for a footer block: the most tags in common, the same hub next, never the page itself, stable order. */
export function relatedLinks(pages: readonly PageNode[], current: PageNode, n = 5): PageNode[] {
  const mine = new Set(current.tags ?? []);
  return pages.filter((p) => p.path !== current.path && !p.noindex)
    .map((p) => ({ p, score: (p.tags ?? []).filter((t) => mine.has(t)).length * 2 + (current.hub && p.hub === current.hub ? 1 : 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.p.path.localeCompare(b.p.path))
    .slice(0, n).map((x) => x.p);
}

/** A hub page links to every spoke; each spoke links to its hub. Returns the links missing in either direction. */
export function hubSpokeGaps(pages: readonly PageNode[], links: ReadonlyMap<string, ReadonlySet<string>>): Array<{ from: string; to: string; why: 'hub_to_spoke' | 'spoke_to_hub' }> {
  const out: Array<{ from: string; to: string; why: 'hub_to_spoke' | 'spoke_to_hub' }> = [];
  for (const p of pages) {
    if (!p.hub || p.noindex) continue;
    if (!links.get(p.hub)?.has(p.path)) out.push({ from: p.hub, to: p.path, why: 'hub_to_spoke' });
    if (!links.get(p.path)?.has(p.hub)) out.push({ from: p.path, to: p.hub, why: 'spoke_to_hub' });
  }
  return out;
}

/** Indexable pages no other page links to (the home page is the root and never an orphan). */
export function orphans(pages: readonly PageNode[], links: ReadonlyMap<string, ReadonlySet<string>>, root = '/'): string[] {
  const linked = new Set<string>();
  for (const [from, set] of links) for (const to of set) if (to !== from) linked.add(to);
  return pages.filter((p) => !p.noindex && p.path !== root && !linked.has(p.path)).map((p) => p.path).sort();
}

/** Pages reachable within `max` clicks of the root; deeper pages rank worse and get crawled less. */
export function clickDepth(links: ReadonlyMap<string, ReadonlySet<string>>, root = '/'): Map<string, number> {
  const depth = new Map<string, number>([[root, 0]]);
  const queue = [root];
  while (queue.length) {
    const p = queue.shift()!;
    for (const to of links.get(p) ?? []) if (!depth.has(to)) { depth.set(to, depth.get(p)! + 1); queue.push(to); }
  }
  return depth;
}
export const tooDeep = (depth: ReadonlyMap<string, number>, max = 3): string[] => [...depth].filter(([, d]) => d > max).map(([p]) => p).sort();

const GENERIC_ANCHOR = /^(click here|here|read more|more|learn more|link|this page|this)$/i;
/** Anchor text that tells a reader and a crawler nothing. */
export const weakAnchor = (text: string): boolean => !text.trim() || GENERIC_ANCHOR.test(text.trim());
