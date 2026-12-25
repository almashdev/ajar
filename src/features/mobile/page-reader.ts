// Public content pages as native screens (REQ-094). The server reads the site's own HTML, cuts it to <main> and turns it
// into the kit's view blocks, so no word is copied: a copy change on the site reaches the app. Forms, menus and scripts
// are left out; a page that needs a form has its own view (src/server/mobile-views/public). Pure, runs under node --test.
import type { Block, ViewDoc } from '@almash/kit/native-app/view';
import { START_DAYS } from '../seo/estimate.ts';

type Node = { tag: string; a: Record<string, string>; kids: Array<Node | string> };
const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base']);
const SKIP = new Set(['head', 'script', 'style', 'svg', 'noscript', 'template', 'form', 'select', 'textarea', 'iframe', 'canvas', 'video', 'audio', 'dialog', 'button', 'footer', 'input']);
const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'caption', 'dd', 'details', 'div', 'dl', 'dt', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'img', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'ul']);
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', times: '×', copy: '©', middot: '·' };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});
const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** A small tolerant HTML tree: a scanner (a quote inside a tag hides a `>`), linear in the page's length. */
export function parse(html: string): Node {
  const root: Node = { tag: '#root', a: {}, kids: [] };
  const stack: Node[] = [root];
  let i = 0;
  while (i < html.length) {
    const top = stack[stack.length - 1]!;
    if (html[i] !== '<') { const j = html.indexOf('<', i); const e = j < 0 ? html.length : j; top.kids.push(decode(html.slice(i, e))); i = e; continue; }
    if (html.startsWith('<!--', i)) { const j = html.indexOf('-->', i + 4); i = j < 0 ? html.length : j + 3; continue; }
    let j = i + 1, q = '';
    while (j < html.length && (q || html[j] !== '>')) { const ch = html[j]!; if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch; j++; }
    const t = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*)>$/.exec(html.slice(i, j + 1));
    i = j + 1;
    if (!t) continue;
    const tag = t[2]!.toLowerCase();
    if (t[1]) { const at = stack.map((n) => n.tag).lastIndexOf(tag); if (at > 0) stack.length = at; continue; }
    const a: Record<string, string> = {};
    for (const m of t[3]!.replace(/\/$/, '').matchAll(ATTR)) a[m[1]!.toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
    const n: Node = { tag, a, kids: [] };
    top.kids.push(n);
    if (tag === 'script' || tag === 'style') { const end = html.indexOf(`</${tag}`, i); i = end < 0 ? html.length : end; }
    if (!VOID.has(tag) && !t[3]!.endsWith('/')) stack.push(n);
  }
  return root;
}

const cls = (n: Node) => (n.a.class ?? '').split(/\s+/);
const has = (n: Node, c: string) => cls(n).includes(c);
const skipped = (n: Node) => SKIP.has(n.tag) || ('hidden' in n.a && !(n.a.id ?? '').startsWith('S:')) || n.a['aria-hidden'] === 'true' || has(n, 'crumbs') || has(n, 'cat-bar') || has(n, 'how') || has(n, 'hp') || has(n, 'field') || has(n, 'lr-toc') || has(n, 'sr-only') || has(n, 'visually-hidden');
const elements = (n: Node) => n.kids.filter((k): k is Node => typeof k !== 'string' && !skipped(k));
function find(n: Node, tag: string): Node | null {
  for (const k of n.kids) if (typeof k !== 'string') { if (k.tag === tag) return k; const f = find(k, tag); if (f) return f; }
  return null;
}
const hasBlock = (n: Node): boolean => elements(n).some((k) => BLOCK.has(k.tag) || hasBlock(k));
/** Two pieces of text side by side: the site's styles keep "$18" and "a day" apart, so words that would touch get a space. */
const touching = (a: string, b: string) => /[\p{L}\p{N}%)]$/u.test(a) && /^[\p{L}\p{N}$(]/u.test(b);
const join = (a: string, b: string) => (touching(a, b) ? `${a} ${b}` : a + b);
function text(n: Node | string): string {
  if (typeof n === 'string') return n;
  if (skipped(n)) return '';
  const s = n.kids.map(text).reduce(join, '');
  return BLOCK.has(n.tag) || n.tag === 'br' ? ` ${s} ` : s;
}
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** An address on the site becomes an app path; another https, mailto or tel address stays; anything else is dropped. */
export function appHref(href: string | undefined, origin: string): string | undefined {
  const h = (href ?? '').trim();
  if (!h || h.startsWith('#')) return undefined;
  if (h.startsWith('/')) return h.startsWith('//') ? undefined : h;
  if (/^(mailto:|tel:|sms:)/i.test(h)) return h;
  try { const u = new URL(h); if (u.origin === origin) return `${u.pathname}${u.search}`; return /^https?:$/.test(u.protocol) ? h : undefined; } catch { return undefined; }
}

type Part = { text: string; bold?: boolean; to?: string };
function inline(kids: Array<Node | string>, origin: string, out: Part[] = [], to?: string, bold?: boolean): Part[] {
  for (const k of kids) {
    if (typeof k === 'string') {
      const s = k.replace(/\s+/g, ' ');
      const last = out[out.length - 1];
      if (last && last.to === to && !!last.bold === !!bold) last.text = join(last.text, s); else if (s) out.push({ text: last && touching(last.text, s) ? ` ${s}` : s, ...(to ? { to } : {}), ...(bold ? { bold: true } : {}) });
    } else if (!skipped(k)) {
      if (k.tag === 'br') inline([' '], origin, out, to, bold);
      else inline(k.kids, origin, out, k.tag === 'a' ? appHref(k.a.href, origin) ?? to : to, bold || k.tag === 'strong' || k.tag === 'b');
    }
  }
  return out;
}
function paragraph(kids: Array<Node | string>, origin: string, quiet: boolean): Block[] {
  const parts = inline(kids, origin);
  if (parts.length) { parts[0]!.text = parts[0]!.text.replace(/^\s+/, ''); parts[parts.length - 1]!.text = parts[parts.length - 1]!.text.replace(/\s+$/, ''); }
  const p = parts.filter((x) => x.text);
  if (!p.length || !p.some((x) => x.text.trim())) return [];
  if (p.some((x) => x.to || x.bold)) return [{ t: 'rich', parts: p, ...(quiet ? { quiet: true } : {}) }];
  return [{ t: quiet ? 'quiet' : 'p', text: squash(p.map((x) => x.text).join('')) }];
}

const button = (n: Node, origin: string): Block[] => {
  const to = appHref(n.a.href, origin), label = squash(text(n));
  return to && label ? [{ t: 'button', label, to, kind: has(n, 'btn--primary') ? 'primary' : 'quiet' }] : [];
};
const image = (n: Node, origin: string): Block[] => {
  const src = appHref(n.a.src, origin);
  if (!src || /\.svg(\?|$)/.test(src)) return [];
  const w = Number(n.a.width), h = Number(n.a.height);
  return [{ t: 'image', src: src.startsWith('/') ? `${origin}${src}` : src, alt: n.a.alt ?? '', ...(w > 0 && h > 0 ? { ratio: Math.round((w / h) * 100) / 100 } : {}) }];
};

function list(n: Node, origin: string): Block[] {
  const items = elements(n).filter((x) => x.tag === 'li');
  if (!items.length) return [];
  // the cards of the marketplace (src/features/feed/FeedCard.tsx): the app's own picture cards
  if (has(n, 'fgrid')) {
    const cards = items.flatMap((li) => {
      const a = find(li, 'a'), to = a && appHref(a.a.href, origin), part = (c: string) => { const x = a && elements(a).find((k) => has(k, c)); return x ? squash(text(x)) : ''; }, unit = a && find(a, 'small'), img = a && find(a, 'img'), pic = img ? image(img, origin)[0] : undefined, ph = a && elements(a).find((k) => has(k, 'fc-ph')), said = ph && elements(ph).find((k) => has(k, 'fc-tag')), tag = said ? squash(text(said)) : '';
      return a && to ? [{ to, title: part('fc-title'), price: part('fc-price').replace(unit ? squash(text(unit)) : '', '').trim(), ...(unit ? { unit: squash(text(unit)) } : {}), lines: [part('fc-where'), part('fc-by')].filter(Boolean), ...(pic?.t === 'image' ? { image: pic.src, alt: pic.alt } : {}), ...(tag ? { tag } : {}) }] : [];
    });
    return cards.length ? [{ t: 'custom', key: 'cards', props: { cards } }] : [];
  }
  // a rental shop: a card that opens the shop, with its Ask button inside
  if (has(n, 'shop-cards')) return items.map((li) => { const h = find(li, 'h3'), a = h && find(h, 'a'), to = a && appHref(a.a.href, origin); return { t: 'card', blocks: blocks(li.kids, origin), ...(to ? { to } : {}) }; });
  // links on their own: the page's contents (places on the same page, nothing to open) are left out, others become rows
  const links = items.map((li) => { const k = elements(li); return k.length === 1 && k[0]!.tag === 'a' && !hasBlock(li) && squash(text(li)) === squash(text(k[0]!)) ? k[0]! : null; });
  if (links.every((a) => a?.a.href?.startsWith('#'))) return [];
  if (has(n, 'chips')) {
    const chips = items.flatMap((li) => { const a = find(li, 'a'); const to = a && appHref(a.a.href, origin); return to ? [{ label: squash(text(li)), to }] : []; });
    if (chips.length === items.length) return [{ t: 'chips', items: chips }];
  }
  if (has(n, 'facts')) return [{ t: 'stats', items: items.map((li) => { const b = elements(li).find((k) => k.tag === 'b'); return { value: squash(b ? text(b) : ''), label: squash(li.kids.filter((k) => k !== b).map(text).reduce(join, '')) }; }) }];
  if (has(n, 'steps')) return [{ t: 'steps', items: items.map((li) => { const b = elements(li).find((k) => k.tag === 'b' || k.tag === 'strong'); return b ? { title: squash(text(b)), text: squash(li.kids.filter((k) => k !== b).map(text).reduce(join, '')) } : { title: squash(text(li)) }; }) }];
  // the site's tiles: each item is one link with a bold name and a line about it
  const tiles = items.map((li) => { const k = elements(li), a = k.length === 1 && k[0]!.tag === 'a' ? k[0]! : null, words = a && (elements(a).find((x) => has(x, 'tile-text')) ?? a), b = words && elements(words).find((x) => x.tag === 'b' || x.tag === 'strong'), to = a && appHref(a.a.href, origin); return words && b && to && !hasBlock(a) ? { id: to, to, title: squash(text(b)), detail: squash(words.kids.filter((x) => x !== b).map(text).join(' ')) } : null; });
  if (tiles.every((x) => x !== null)) return [{ t: 'list', items: tiles.map((x) => (x.detail ? x : { id: x.id, to: x.to, title: x.title })) }];
  if (links.every((a) => a && appHref(a.a.href, origin))) return [{ t: 'list', items: links.map((a) => ({ id: a!.a.href!, to: appHref(a!.a.href, origin)!, title: squash(text(a!)) })) }];
  // the site's figures (the kit's stat tiles)
  const part = (li: Node, c: string) => elements(li).find((k) => has(k, c));
  if (items.every((li) => has(li, 'vz-stat') && part(li, 'vz-stat__v') && part(li, 'vz-stat__l'))) return [{ t: 'stats', items: items.map((li) => ({ value: squash(text(part(li, 'vz-stat__v')!)), label: squash(text(part(li, 'vz-stat__l')!)) })) }];
  // facts without the class: a short bold figure, then what it is
  const facts = items.map((li) => { const b = elements(li)[0]; return b && li.kids[0] === b && b.tag === 'b' && !hasBlock(li) && !find(li, 'a') ? { value: squash(text(b)), label: squash(li.kids.slice(1).map(text).reduce(join, '')) } : null; });
  if (facts.length > 1 && facts.every((x) => x && x.label && x.value.length <= 14 && /\d/.test(x.value))) return [{ t: 'stats', items: facts as { value: string; label: string }[] }];
  // "A week $90": what, then an amount (the numbers of a chart)
  const sums = items.map((li) => /^(\D{1,40}?) (\$[\d,.]+)$/.exec(squash(text(li))));
  if (sums.length > 1 && sums.every((x) => x)) return [{ t: 'kv', rows: sums.map((x): [string, string] => [x![1]!, x![2]!]) }];
  if (items.every((li) => !hasBlock(li) && !find(li, 'a'))) return [{ t: 'bullets', items: items.map((li) => squash(text(li))).filter(Boolean) }];
  return items.flatMap((li) => blocks(li.kids, origin));
}

/** A form of the site that the app draws itself: the page says which one and what it starts with (mobile-views/public/pages.ts). */
export const FORM_SPOT = 'site-form';
const formSpot = (n: Node): Block => { let props: Record<string, unknown> = {}; try { props = JSON.parse(n.a['data-start'] ?? '{}') as Record<string, unknown>; } catch { /* starts empty */ } return { t: 'custom', key: FORM_SPOT, props: { ...props, form: n.a['data-form']! } }; };

function element(n: Node, origin: string): Block[] {
  const quiet = has(n, 'muted') || has(n, 'small');
  switch (n.tag) {
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
      const s = squash(text(n));
      return s ? [{ t: n.tag === 'h1' ? 'h1' : n.tag === 'h2' ? 'h2' : 'h3', text: s }] : [];
    }
    case 'img': return image(n, origin);
    case 'hr': return [{ t: 'divider' }];
    case 'ul': case 'ol': return list(n, origin);
    case 'dl': {
      const all: Node[] = [];
      const walk = (x: Node) => { for (const k of elements(x)) if (k.tag === 'dt' || k.tag === 'dd') all.push(k); else walk(k); };
      walk(n);
      const rows: [string, string][] = [];
      for (const k of all) { if (k.tag === 'dt') rows.push([squash(text(k)), '']); else if (rows.length) rows[rows.length - 1]![1] = squash(`${rows[rows.length - 1]![1]} ${text(k)}`); }
      if (!rows.length) return [];
      // a list of ways to reach someone keeps its links as buttons, since a row of facts cannot be pressed
      const links = has(n, 'links') ? all.flatMap((k, i) => { const a = k.tag === 'dd' ? find(k, 'a') : undefined, to = a && appHref(a.a.href, origin); return to && !to.startsWith('/') ? [{ t: 'button' as const, label: to.startsWith('tel:') ? `Call ${squash(text(a))}` : `Open the ${squash(text(all[i - 1]!)).toLowerCase()}`, to, kind: 'quiet' as const }] : []; }) : [];
      return [{ t: 'kv', rows }, ...links];
    }
    case 'table': {
      const rows: Node[] = [];
      const walk = (x: Node) => { for (const k of elements(x)) if (k.tag === 'tr') rows.push(k); else walk(k); };
      walk(n);
      const cells = rows.map((r) => elements(r).filter((c) => c.tag === 'td' || c.tag === 'th').map((c) => squash(text(c))));
      return cells.length ? [{ t: 'table', head: cells[0]!, rows: cells.slice(1) }] : [];
    }
    case 'details': {
      const sum = elements(n).find((k) => k.tag === 'summary');
      if (has(n, 'more-shops')) return n.a['data-all'] ? [{ t: 'button', label: 'See all rental shops', to: n.a['data-all'], kind: 'quiet' }] : blocks(n.kids.filter((k) => k !== sum), origin);
      if (n.a['data-form']) return [formSpot(n)];
      const inside = blocks(n.kids.filter((k) => k !== sum), origin);
      if (inside.some((b) => b.t === 'table' || b.t === 'chips' || b.t === 'list')) return [{ t: 'h3', text: squash(sum ? text(sum) : '') }, ...inside];
      return [{ t: 'faq', items: [{ q: squash(sum ? text(sum) : ''), a: squash(n.kids.filter((k) => k !== sum).map(text).reduce(join, '')) }] }];
    }
    case 'a': {
      if (has(n, 'btn')) return button(n, origin);
      const to = appHref(n.a.href, origin);
      const inner = blocks(n.kids, origin);
      return to && inner.length ? [{ t: 'card', blocks: inner, to }] : inner;
    }
    default: {
      if (n.a['data-form']) return [formSpot(n)];
      // the earnings calculator: its inputs are dropped, so a form asks for them and the server does the same sum
      const calc = /^(\d+),(\d+(?:\.\d+)?),(\d*)$/.exec(n.a['data-calc'] ?? '');
      if (calc) return [{ t: 'card', blocks: [...blocks(n.kids, origin), { t: 'form', id: 'earn', fields: [{ id: 'price', kind: 'number', label: 'Price a day (CAD)', value: String(Math.round(Number(calc[1]) / 100)), required: true }, { id: 'days', kind: 'number', label: 'Days rented in a month', value: String(START_DAYS), required: true }], submit: { act: 'earn', label: 'Work it out', params: { commission: Number(calc[2]), buy: Number(calc[3] || 0) } } }] }];
      if (has(n, 'badge')) { const s = squash(text(n)); return s ? [{ t: 'badges', items: [{ text: s }] }] : []; }
      const inner = hasBlock(n) || elements(n).some((k) => k.tag === 'a' && has(k, 'btn')) ? blocks(n.kids, origin, quiet) : paragraph(n.kids, origin, quiet);
      if (!inner.length) return [];
      if (has(n, 'note')) return [{ t: 'note', tone: has(n, 'bad') ? 'bad' : has(n, 'ok') ? 'ok' : 'accent', text: squash(text(n)) }];
      if (has(n, 'card') && !(inner.length === 1 && inner[0]!.t === 'card')) return [{ t: 'card', blocks: inner }];
      return inner;
    }
  }
}

/** Children to blocks: runs of inline content become one paragraph, block elements become blocks. */
function blocks(kids: Array<Node | string>, origin: string, quiet = false): Block[] {
  const out: Block[] = [];
  let run: Array<Node | string> = [];
  const flush = () => { out.push(...paragraph(run, origin, quiet)); run = []; };
  for (const k of kids) {
    if (typeof k === 'string') { run.push(k); continue; }
    if (skipped(k)) continue;
    const own = BLOCK.has(k.tag) || hasBlock(k) || has(k, 'badge') || (k.tag === 'a' && has(k, 'btn'));
    if (!own) { run.push(k); continue; }
    flush();
    for (const b of element(k, origin)) {
      const last = out[out.length - 1];
      if (b.t === 'faq' && last?.t === 'faq') last.items.push(...b.items);
      else if (b.t === 'badges' && last?.t === 'badges') last.items.push(...b.items);
      else out.push(b);
    }
  }
  flush();
  return out;
}

/** The page's own content as a view document. The first h1 is the screen's title. */
export function pageToDoc(html: string, origin: string, path: string): ViewDoc {
  const tree = parse(html.slice(0, 2_000_000));
  const all = blocks((find(tree, 'main') ?? find(tree, 'body') ?? tree).kids, origin);
  const at = all.findIndex((b) => b.t === 'h1');
  const h1 = at >= 0 ? (all[at] as { text: string }).text : null;
  const title = h1 ?? squash(text(find(tree, 'title') ?? '')).replace(/\s*\|\s*Ajar$/, '');
  const rest = at >= 0 ? all.filter((_, i) => i !== at) : all;
  return { title, path, blocks: rest.length ? rest : [{ t: 'quiet', text: 'Nothing here yet. Check back soon.' }] };
}
