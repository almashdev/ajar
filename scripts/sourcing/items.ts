import { createHash } from 'node:crypto';
import { guardedFetch, type FetchOptions, type Page } from '@almash/kit/src/supply/guarded-fetch.ts';
import { asksNoMail, mailboxes, pageText, robotsAllows, stripBlocks } from '@almash/kit/src/supply/site-read.ts';
import { checkPhotos, dataPhotos, forbidsPhotos, MAX_PHOTOS, noImages, photoKey, photosIn, sharedPhoto, showsThing, unique, type CheckOptions, type Photo } from '@almash/kit/src/supply/site-photo.ts';
import { cleanName, isChrome, isThing, tagOf, unent } from './item-words.ts';

// What a rental shop's own website says it rents (REQ-031). Facts only: the item's name, its kind, the rental price the page
// states and the address of the page. Of its own photos of that very item only the addresses are kept (REQ-129, kit site-photo); no description, no logo. robots.txt is asked
// before every request, a redirect included; one request at a time with a pause; a page budget, a time limit and size limits.
// The kit's guarded fetch refuses private addresses. A price is kept only when the page says it is for renting.
/** Goes up when the reader learns more; Ajar's setting sourcing_reader is the same number, so every site is read once more. */
export const ITEMS_READER = 9;
export const ITEMS_AGENT = 'AjarListingsReader/1.0 (+https://ajar.rent/shops)';
export interface Prices { day?: number; weekend?: number; week?: number; flat?: number }
export interface SiteItem extends Prices { ref: string; title: string; tag: string; url: string; /** its photos on the shop's own website, and the page they stand on */ photos: string[]; photo_url: string | null; /** only named by the address of its page, which was not read this time */ unread?: true }
export interface SiteStock { state: 'ok' | 'robots' | 'down' | 'parked' | 'moved'; email: string | null; emailUrl: string | null; /** the shop wrote it there itself, no visitor (kit mailboxes) */ emailSure: boolean; noSolicit: boolean; /** the pages themselves say these things are for rent */ rents: boolean; items: SiteItem[]; pages: number; /** every page that lists things was read: what is not here is gone. Else only what stood on the pages in `seen` is judged */ whole: boolean; seen: string[]; /** why there are no photos, for the job's counts */ photosWhy?: string }
interface Found extends Prices { name: string; /** known only by the address of a page that was not read */ named?: boolean; url: string; /** the page or the product says it is for rent */ rent: boolean; /** from product data or a heading of an item page, not from a list of links */ data: boolean; /** the site shows these as photos of this very item */ photos?: Photo[]; photoPage?: string; /** only the page around it says rental: its address, or no more than its title or heading */ byPage?: 'path' | 'words' }

const host = (h: string) => h.toLowerCase().replace(/^www\./, '');
const RENT_PATH = /(^|[/_.-])(rentals?|rent|rent-?alls?|rentable|hire|louer|a-louer|en-location|location-(?!s?\b)\p{L}+|locations?-d\w*)(?=[/_.-]|$)/iu;
const RENT_TEXT = /(?<!\p{L})(rentals?|for rent|to rent|rent (?:a|an|our|it|the)|for hire|[àa] louer|en location|location (?:de|d'|d’|du|des)\s?\p{L}+)(?!\p{L})/iu;
const SOLD = /(?<!\p{L})(for sale|used|pre-?owned|buy now only|[àa] vendre|usag[eé]s?|clearance|liquidation|retail only|sales? only)(?!\p{L})/iu;

// ---- prices ----
const TOKEN = /\$\s?(\d{1,3}(?:[ ,]\d{3})+|\d{1,6})(?:[.,](\d{2}))?(?!\d)|(?<![\d.,])(?!(?<=(?:days?|jours?|nights?|weeks?|semaines?)\s)(?:\d|1[0-4])\s?\$\d)(\d{1,3}(?: \d{3})+|\d{1,6})(?:[.,](\d{2}))?\s?\$|(?<!\p{L})((?:(?:1 |one |per |a |each |every )?(?:add(?:['’.\p{L}]{0,9})(?: an?)?|extra|suppl\p{L}+|next|following|second|2nd|2e) (?:rental |full |business )?|(?:each|every|per) (?:\w+ )?(?=(?:days?|nights?|24 ?h\w*) (?:after|there ?after)))(?:24 ?-?(?:hours?|hrs?|h)|days?|nights?|jours?|journ[eé]es?)(?: (?:after|there ?after))?|(?:(?:par|per|each|every) )?(?:24 ?-?(?:hours?|hrs?|h)|days?|nights?|jours?|journ[eé]es?) (?:there ?after|after|suppl\p{L}+|additionnel\p{L}*|en plus|de plus)|half[- ]?day|demi-?journ[eé]e|4 ?weeks?|4 semaines|28 ?days?|30 ?days?|months?|monthly|mois|fin de semaine|week[- ]?ends?|week ?days?|(?:1 |one |per |a )?week(?:ly)?|7 ?(?:days?|jours)|(?:1 |une |par )?semaines?|(?:[2-689]|1[0-9]) ?(?:days?|jours|nights?)|24 ?-?(?:hours?|hrs?|h|heures?)|\d{1,2} ?-?(?:hours?|hrs?|h|heures?)|hours?|hourly|hr|heures?|minimum|overnight|nights?|nuits?|(?:1 |one |per |a )?days?|daily|(?:1 |un |par )?jours?|journ[eé]e)(?!\p{L})/giu;
type Unit = 'day' | 'weekend' | 'week' | 'other';
const unitOf = (s: string): Unit => (/half|demi|4 ?w|4 s|28|30|month|mois|add|extra|suppl|after|next|following|second|2nd|2e|(?:en|de) plus|week ?day|minimum/i.test(s) ? 'other' : /fin de semaine|week[- ]?end/i.test(s) ? 'weekend' : /week|semaine|^7/i.test(s) ? 'week' : /^24/.test(s) ? 'day' : /hour|hr|heure|\dh|^\d+ ?-?h|night|nuit/i.test(s) ? 'other' : /^(?:[2-689]|1\d) ?/.test(s) ? 'other' : 'day');
const SKIP_GAP = /deposit|d[eé]p[oô]t|deliver|livraison|damage|waiver|clean|late|replacement|save|off\b|rabais|additional|extra|over|value|valeur|minimum|retail|sale|buy|purchase|vente|achat|msrp|reg(?:ular)?\b/i;
/** A time that is not how long a thing is rented: "ready in 24 hours", "ships within 7 days", "30 day returns". */
const NO_TERM = /(?<!\p{L})(?:ready|available|ships?|shipped|shipping|deliver\w*|dispatch\w*|arriv\w*|process\w*|returns?|refunds?|exchanges?|pick-?up|pr[eê]te?s?|exp[eé]di\p{L}*|livr\p{L}*|retours?)(?:\s\p{L}+){0,3}\s(?:in|within|under|en|dans|sous)\s(?:\p{L}+\s)?\d{1,3}(?:\s?(?:-|to|à)\s?\d{1,3})?[\s-]?(?:hours?|hrs?|h|heures?|(?:business |working )?days?|jours|weeks?|semaines?)(?!\p{L})|\d{1,3}[\s-]?(?:hours?|hrs?|days?|weeks?)[\s-](?:returns?|refunds?|exchanges?|warranty|guarantee|money|shipping|delivery|dispatch|turnaround|notice|trial)(?!\p{L})/giu;
const cents = (whole: string, dec?: string) => Number(whole.replace(/[ ,]/g, '')) * 100 + Number(dec ?? 0);
/** "$90 / day from 28 days" is the price of a long rental. */
const LONGER = /^\s*(?:from|over|after|when|if|[àa] partir de|d[eè]s)\s(?:\p{L}+\s){0,2}(?!1\s?\p{L})\d{1,3}\s?\+?\s?(?:or more )?(?:days?|weeks?|months?|jours?|semaines?|mois)(?!\p{L})/iu;
/** "1 Day $30 + 1 Day $15": the second is the price of an extra day. */
const PLUS_DAY = /\+ ?(?:1 |one |une? )?(?=(?:days?|jours?|24 ?(?:hours?|hrs?|h))(?!\p{L}))/giu;
/** The day, weekend and week prices a short piece of text states, in cents. A price with no time beside it is not one of them. */
export function pricesIn(text: string): Prices {
  const t = text.slice(0, 4000).replace(/[\u00a0\u202f]/g, ' ').replace(NO_TERM, ' ; ').replace(PLUS_DAY, 'extra ');
  const toks = [...t.matchAll(TOKEN)].map((m) => (m[5] ? { u: LONGER.test(t.slice(m.index + m[0].length, m.index + m[0].length + 40)) ? 'other' : unitOf(m[5]), from: m.index, to: m.index + m[0].length } : { c: cents(m[1] ?? m[3]!, m[2] ?? m[4]), from: m.index, to: m.index + m[0].length })) as Array<{ u?: Unit; c?: number; from: number; to: number }>;
  const out: Prices = {}, used = new Set<number>();
  const put = (u: Unit, c: number, before: string) => {
    if (u === 'other' || SKIP_GAP.test(before)) return;
    const max = u === 'week' ? 5_000_000 : 2_000_000;
    if (c >= 100 && c <= max && !(out[u]! <= c)) out[u] = c;
  };
  const near = (a: number) => t.slice(Math.max(0, a - 28), a).split(/[.!?;\n|]\s|\d/).at(-1)!;
  // "$45 / day", "$45 per day": the time belongs to the price before it. "Daily $45 Weekly $180" is no such pair: $45 has its time already
  toks.forEach((k, i) => { const n = toks[i + 1], own = used.has(i - 1) ? undefined : toks[i - 1]?.u; if (k.c !== undefined && n?.u && /^\s?(?:\+ ?(?:tax|hst|gst|tx))?\s?(?:cad|cdn)?\s?(?:\/|per\b|par\b|a\b|an\b|la\b|le\b|each\b|\()?\s?$/i.test(t.slice(k.to, n.from)) && (/[/(]|per|par|\ba\b|each/i.test(t.slice(k.to, n.from)) || (!own && /^(each|every|daily|weekly)/i.test(t.slice(n.from, n.to))) || ((!own || own === 'other') && /^(per|a|par)/i.test(t.slice(n.from, n.to))))) { put(n.u, k.c, near(k.from)); used.add(i).add(i + 1); } });
  const rest = toks.filter((_, i) => !used.has(i));
  if (rest.length > 1) {
    const unitFirst = rest[0]!.u !== undefined;
    for (let i = 0; i + 1 < rest.length; i++) {
      const a = rest[i]!, b = rest[i + 1]!;
      const [m, u] = unitFirst ? [b, a] : [a, b], gap = t.slice(a.to, b.from);
      if (m.c === undefined || !u.u || gap.length > 28 || /[!?;]|\.\s/.test(gap)) continue;
      put(u.u, m.c, unitFirst ? gap : near(a.from)); i++;
    }
  }
  if (out.week && out.day && out.week < out.day) delete out.week;
  if (out.weekend && out.day && out.weekend < out.day * 0.7) delete out.weekend;
  if (out.week && out.weekend && out.week < out.weekend * 0.7) delete out.week;
  return out;
}
/** A day price that does not fit the item's own weekend and week is the price of an extra day, or of one day of a long rental: $20 a day beside $100 a
 *  weekend and $200 a week. Shops do ask up to about eight days for a week, so only more than nine says it. More than five days for a weekend, or fifteen for a week, is another charge (below). */
const misfit = (x: Prices): boolean => [[x.weekend, 3, 5], [x.week, 9, 15]].some(([c, from, to]) => !!c && !!x.day && c > x.day * from! && c <= x.day * to!);
/** Takes out a price that cannot be the item's own: a chair of $7 with a "weekend" of $257 holds a delivery or set-up charge, and
 *  $1 beside a wheelchair is a shop's stand-in for "ask us". `low` is the lowest amount seen beside the item. */
export function likelyPrice(x: Prices & { tag: string; low: number }): void {
  const low = x.day ?? x.low; if (misfit(x)) delete x.day;
  if (x.weekend && x.weekend > low * 5) { delete x.weekend; if (!x.day && !x.flat && !x.week) x.flat = x.low; }
  if (x.week && x.week > low * 15) { delete x.week; if (!x.day && !x.flat && !x.weekend) x.flat = x.low; }
  if (!/^(linen|party|kitchen)$/.test(x.tag)) for (const k of ['day', 'weekend', 'week', 'flat'] as const) if (x[k] && x[k]! <= 100) delete x[k];
}
const hasPrice = (p: Prices) => !!(p.day || p.weekend || p.week || p.flat);
const flatOf = (c: number): Prices => (c >= 10 && c <= 1_000_000 ? { flat: Math.round(c) } : {});
/** The one amount in a card with no time beside it ("$2.50"), or nothing when there are several. */
export function onlyPrice(text: string): Prices { const all = [...text.matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d{1,5})(?:\.(\d{2}))?(?!\d)/g)]; return all.length === 1 && !SKIP_GAP.test(text) ? flatOf(cents(all[0]![1]!, all[0]![2])) : {}; }

// ---- one page ----
const attr = (tag: string, name: string): string | null => { const m = new RegExp(`\\s${name}\\s?=\\s?(?:"([^"]{0,1000})"|'([^']{0,1000})')`, 'i').exec(tag); return m ? unent(m[1] ?? m[2] ?? '') : null; };
/** The parts of a page between an opening pattern and a closing string, each cut at a size: linear on a hostile page. */
function parts(html: string, open: RegExp, close: string, max: number, most: number): Array<{ tag: string; body: string }> {
  const low = html.toLowerCase(), out: Array<{ tag: string; body: string }> = [];
  open.lastIndex = 0;
  for (let m = open.exec(html); m && out.length < most; m = open.exec(html)) {
    const from = m.index + m[0].length, end = low.indexOf(close, from);
    if (end < 0) break;
    out.push({ tag: m[0], body: html.slice(from, Math.min(end, from + max)) });
    open.lastIndex = Math.max(end, from);
  }
  return out;
}
const isDone = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : Array.isArray(v) ? str(v[0]) : '');
const same = (u: string, base: URL): string | null => { try { const x = new URL(unent(u), base); x.hash = ''; return /^https?:$/.test(x.protocol) && host(x.hostname) === host(base.hostname) && !x.port && !x.username && x.href.length <= 300 && !/[\s<>"]/.test(x.href) ? x.href : null; } catch { return null; } };

function fromJsonLd(html: string, base: URL): Found[] {
  const out: Found[] = []; let left = 6000;
  const visit = (v: unknown, depth: number, here: string): void => {
    if (left-- <= 0 || depth > 10) return;
    if (Array.isArray(v)) { v.slice(0, 1000).forEach((x) => visit(x, depth + 1, here)); return; }
    if (!isDone(v)) return;
    const type = [v['@type']].flat().map(String).join(' ');
    if (/\b(Product|IndividualProduct|ProductModel)\b/.test(type)) {
      const offers = [v.offers].flat().filter(isDone).flatMap((o) => (Array.isArray(o.offers) ? [o, ...o.offers.filter(isDone)] : [o])).slice(0, 20); let p: Prices = {}, rent = false, sold = false;
      for (const o of offers) {
        const fn = str(o.businessFunction); if (/LeaseOut/i.test(fn)) rent = true; else if (/Sell/i.test(fn)) sold = true;
        const spec = [o.priceSpecification].flat().filter(isDone)[0] ?? {};
        const cur = str(o.priceCurrency) || str(spec.priceCurrency); if (cur && cur !== 'CAD') continue;
        const n = Number(str(o.price) || str(o.lowPrice) || str(spec.price)); if (!Number.isFinite(n) || n <= 0) continue;
        const unit = /^(DAY|WEE)$/.exec(str(spec.unitCode).toUpperCase())?.[1] ?? '', words = `${str(spec.unitText)} ${str(o.name)}`;
        const q = unit === 'DAY' ? { day: Math.round(n * 100) } : unit === 'WEE' ? { week: Math.round(n * 100) } : pricesIn(`$${n.toFixed(2)} / ${words.trim()}`);
        p = hasPrice(q) ? { ...p, ...q } : hasPrice(p) ? p : flatOf(n * 100);
      }
      const url = same(str(v.url) || str(offers[0]?.url) || here, base) ?? here, words = `${str(v.name)} ${str(v.category)} ${url}`;
      if (!sold && !SOLD.test(words)) out.push({ name: str(v.name), url, ...p, rent: rent || RENT_TEXT.test(words) || RENT_PATH.test(new URL(url).pathname), data: true, photos: dataPhotos(v.image, base, str(v.name)), photoPage: url });
    }
    for (const [k, x] of Object.entries(v)) if (isDone(x) && !/^(offers|review|aggregateRating|brand|image|address|author|publisher)$/.test(k)) visit(x, depth + 1, here);
  };
  for (const b of parts(html, /<script[^<>]{0,300}ld\+json[^<>]{0,300}>/gi, '</script', 800_000, 20)) { try { visit(JSON.parse(b.body), 0, base.href); } catch { /* not valid JSON */ } }
  return out;
}
const CARD = /<(?:li|div|article)\b[^<>]{0,600}class\s?=\s?["'][^"'<>]{0,600}(?<![\w-])(?:product|product-item|product-card|product-grid-item|grid-product|product-small|rental-item|equipment-item|item-card|w-grid-item)(?![\w-])[^<>]{0,600}>/gi;
const HEAD = /<h([1-6])\b[^<>]{0,600}>/gi;
const LINK = /<a\s[^<>]{0,1500}>/gi;
function cards(html: string, base: URL): Found[] {
  const at = [...html.matchAll(CARD)].slice(0, 400).map((m) => m.index), out: Found[] = [];
  at.forEach((from, i) => {
    const c = html.slice(from, Math.min(at[i + 1] ?? from + 6000, from + 8000));
    const title = parts(c, /<(?:h[1-6]|a|p|span|div)\b[^<>]{0,400}(?:product__title|product-title|product-name|card__heading|item-title|product_title)[^<>]{0,400}>/gi, '</', 400, 1)[0]?.body || parts(c, new RegExp(HEAD), '</h', 600, 1)[0]?.body || '';
    const href = (c.match(/<a\s[^<>]{0,1500}>/i) ?? [])[0], url = href ? same(attr(href, 'href') ?? '', base) : null, text = pageText(c).slice(0, 900);
    const name = pageText(title); if (!name || !url || SOLD.test(`${name} ${url}`) || /(?:^|\s)on sale|sold\b/i.test(text)) return;
    const p = pricesIn(text);
    out.push({ name, url, ...(hasPrice(p) ? p : onlyPrice(text.replace(name, ' '))), rent: RENT_TEXT.test(name) || RENT_PATH.test(new URL(url).pathname) || hasPrice(p), data: true, photos: photosIn(c, base, name).slice(0, 1), photoPage: url });
  });
  return out;
}
function tables(html: string, base: URL): Found[] {
  const out: Found[] = [];
  for (const t of parts(html, /<table\b[^<>]{0,600}>/gi, '</table', 300_000, 40)) {
    let cols: Array<Unit | null> = [];
    for (const r of t.body.split(/<tr\b/i).slice(1, 800)) {
      const cells = r.split(/<t[dh]\b[^<>]{0,400}>/i).slice(1, 14).map((c) => pageText(c.slice(0, 1200)));
      if (!cells.length) continue;
      const money = cells.map((c) => /\$|^\s*\d{1,5}(?:[.,]\d{2})?\s*$/.test(c));
      if (!money.some(Boolean) || !cells.some((c, i) => !money[i] && c.length > 2)) {
        const h = cells.map((c) => { const u = c.length < 40 ? [...c.matchAll(TOKEN)].find((m) => m[5])?.[5] : undefined; return !u ? null : /(?<!\p{L})(?:min|max)(?!\p{L})|number|nombre|^days$/iu.test(c) ? 'other' : unitOf(u); });
        if (h.some(Boolean)) { cols = h; continue; }
      }
      const i = cells.findIndex((c, k) => !money[k] && /\p{L}{3}/u.test(c)); if (i < 0) continue;
      const p: Prices = {};
      cells.forEach((c, k) => {
        if (k === i) return;
        const u = cols[k]; if (u && u !== 'other') { const m = /\$?\s?(\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.(\d{2}))?/.exec(c), v = m ? cents(m[1]!, m[2]) : 0; if (v >= 100 && v <= 5_000_000) p[u] ??= v; /* the first column of a kind is the item's: "First day | Xtra day | Week" */ } else if (!u) for (const [x, v] of Object.entries(pricesIn(c)) as Array<['day', number]>) p[x] ??= v;
      });
      if (!hasPrice(p)) Object.assign(p, pricesIn(cells.join(' | ')));
      if (p.day && p.week && p.week < p.day) delete p.week;
      if (hasPrice(p)) out.push({ name: cells[i]!.slice(0, 160), url: base.href, ...p, rent: true, data: false });
    }
  }
  return out;
}
/** A rental by its own price a day or a week, or only by the page around it. */
const said = (p: Prices, rentPage: boolean, base: URL): Pick<Found, 'rent' | 'byPage'> => (hasPrice(p) ? { rent: true } : rentPage ? { rent: true, byPage: RENT_PATH.test(base.pathname) ? 'path' : 'words' } : { rent: false });
/** Headings and links of a rental list, each with the price that stands under it. */
function lists(html: string, base: URL, rentPage: boolean): Found[] {
  const out: Found[] = [], heads = [...html.matchAll(HEAD)].slice(0, 400), low = html.toLowerCase();
  heads.forEach((m, i) => {
    const from = m.index + m[0].length, end = low.indexOf('</h', from); if (end < 0 || end - from > 1200 || m[1] === '1') return;
    const inner = html.slice(from, end), name = pageText(inner), text = pageText(html.slice(end, Math.min(heads[i + 1]?.index ?? end + 2500, end + 2500))).slice(0, 500), p = pricesIn(text);
    const link = same(attr((inner.match(/<a\s[^<>]{0,1500}>/i) ?? [''])[0], 'href') ?? '', base);
    if (!name || !(hasPrice(p) || (rentPage && link))) return;
    // the photos around a heading are this item's only when their file name or description says so
    const photos = photosIn(html.slice(Math.max(heads[i - 1]?.index ?? 0, m.index - 4000), Math.min(heads[i + 1]?.index ?? end + 4000, end + 4000)), base, name).filter((x) => showsThing(x, name));
    out.push({ name, url: link ?? base.href, ...p, ...said(p, rentPage, base), data: false, photos, photoPage: base.href });
  });
  if (rentPage) for (const l of parts(html, new RegExp(LINK), '</a', 900, 600)) {
    const url = same(attr(l.tag, 'href') ?? '', base), name = pageText(l.body);
    if (url && name.length >= 4 && name.length <= 90 && url !== base.href && new URL(url).pathname.split('/').filter(Boolean).length >= 2 && RENT_PATH.test(new URL(url).pathname)) out.push({ name, url, rent: true, data: false, photos: photosIn(l.body, base, name), photoPage: base.href });
  }
  return out;
}
const ITEM_PATH = /\/(?:products?|rental-items?|rental-products?|items?|equipments?|inventory|rentals?|tools?|produits?|product-page|equipements?|catalog(?:ue)?|location-\p{L}+)\/(?:[^/]+\/)*[^/]+\/?$/iu;
/** Everything a page names: `rentPage` when its address, title or main heading says rental. */
export function itemsOnPage(html: string, url: string): Found[] {
  const base = new URL(url), clean = stripBlocks(html), title = pageText(parts(html, /<title\b[^<>]{0,200}>/gi, '</title', 400, 1)[0]?.body ?? ''), h1 = pageText(parts(clean, /<h1\b[^<>]{0,600}>/gi, '</h1', 1000, 1)[0]?.body ?? '');
  const rentPage = (RENT_PATH.test(base.pathname) || RENT_TEXT.test(h1) || (base.pathname !== '/' && RENT_TEXT.test(title))) && !SOLD.test(`${h1} ${base.pathname}`);
  const around = (x: Found): Found => (x.rent ? x : { ...x, ...said({}, rentPage, base) });
  const ld = fromJsonLd(html, base).map(around), out: Found[] = [...ld, ...cards(clean, base).map(around), ...tables(clean, base), ...lists(clean, base, rentPage)];
  // the page of one item: its main heading, and the prices beside it
  if (h1 && ITEM_PATH.test(base.pathname) && !SOLD.test(`${h1} ${base.pathname}`)) {
    const at = clean.toLowerCase().indexOf('</h1'), text = pageText(clean.slice(Math.max(0, at), at + 12_000)).slice(0, 1500), p = pricesIn(text);
    // the picture that the page names as its own, then the ones that say the item's name (the page shows other items too)
    const own = sharedPhoto(html, base, h1), photos = unique([...(own ? [own] : []), ...photosIn(clean, base, h1).filter((x) => showsThing(x, h1))]);
    out.push({ name: h1, url: base.href, ...p, ...said(p, rentPage, base), data: true, photos, photoPage: base.href });
  }
  return out;
}

// ---- shop software that lists its products as data on a public address ----
/** The time a variant's name states. A colour ("Rainy Day") is not one, and "24H" beside "28H" or "32H" is the holes of a wheel hub. */
const termOf = (title: string, all: string): string => title.replace(/(?<!\p{L})(?!(?:full|single|one|per|first|rental|each|a|business)\s)\p{L}+[\s_-]days?(?!\p{L})/giu, ' ').replace(/\b24 ?h\b/gi, (m) => (/\b(?:28|32|36) ?h\b/i.test(all) ? ' ' : m));
/** Shopify: /products.json. A variant called "1 day" or "Weekend" carries that price. */
export function fromShopify(body: string, base: URL): Found[] {
  let j: { products?: unknown[] }; try { j = JSON.parse(body) as typeof j; } catch { return []; }
  return (Array.isArray(j.products) ? j.products : []).slice(0, 250).filter(isDone).flatMap((p) => {
    const words = `${str(p.title)} ${str(p.product_type)} ${[p.tags].flat().map(str).join(' ')} ${str(p.handle)}`;
    const url = same(`/products/${encodeURIComponent(str(p.handle))}`, base); if (!url || SOLD.test(words)) return [];
    const variants = (Array.isArray(p.variants) ? p.variants : []).filter(isDone).slice(0, 60);
    const all = variants.map((v) => str(v.title)).join(' | ');
    let q: Prices = {}; for (const v of variants) { const n = Number(str(v.price)); if (n > 0) for (const [k, c] of Object.entries(pricesIn(`$${n.toFixed(2)} per ${termOf(str(v.title), all)}`)) as Array<['day', number]>) if (!(q[k]! <= c)) q[k] = c; }
    const timed = hasPrice(q); if (!timed) q = flatOf(Math.min(...variants.map((v) => Number(str(v.price)) * 100).filter((n) => n > 0), 1e12));
    return [{ name: str(p.title), url, ...q, rent: timed || RENT_TEXT.test(words) || RENT_PATH.test(str(p.handle)) || /\brentals?\b/i.test(words), data: true, photos: dataPhotos(p.images, base, str(p.title)), photoPage: url }];
  });
}
/** WooCommerce: /wp-json/wc/store/v1/products. */
export function fromWoo(body: string, base: URL): Found[] {
  let j: unknown; try { j = JSON.parse(body); } catch { return []; }
  return (Array.isArray(j) ? j : []).slice(0, 100).filter(isDone).flatMap((p) => {
    const url = same(str(p.permalink), base), cats = (Array.isArray(p.categories) ? p.categories : []).filter(isDone).map((c) => `${str(c.name)} ${str(c.link)}`).join(' '), words = `${str(p.name)} ${cats} ${url ?? ''}`;
    if (!url || SOLD.test(words) || p.on_sale === true) return [];
    const pr = isDone(p.prices) ? p.prices : {}, n = Number(str(pr.price)) / 10 ** Number(str(pr.currency_minor_unit) || '2'), timed = pricesIn(pageText(str(p.price_html)));
    const money = str(pr.currency_code) && str(pr.currency_code) !== 'CAD' ? {} : hasPrice(timed) ? timed : n > 0 ? flatOf(n * 100) : {};
    return [{ name: str(p.name), url, ...money, rent: hasPrice(timed) || RENT_TEXT.test(words) || RENT_PATH.test(new URL(url).pathname), data: true, photos: dataPhotos(p.images, base, str(p.name)), photoPage: url }];
  });
}

// ---- the walk ----
const NEVER = /\.(pdf|jpe?g|png|gif|webp|svg|docx?|xlsx?|zip|mp4|css|js|xml|gz|ico|webmanifest)$|\/(blogs?|news|nouvelles|cart|panier|checkout|account|my-account|mon-compte|login|register|wp-admin|wp-login|wp-content|cdn-cgi|feed|tag|author|search|recherche|privacy\S*|terms\S*|polic(?:y|ies)\S*|careers?|jobs|emplois|faqs?|gallery|galerie|testimonials?|reviews?|financing|used\S*|for-sale|sales?|parts|service|services|wish-?list|compare|cookie\S*|sitemap|members?|calendar|events?\/\d)(\/|$)|add-to-cart|[?&](?:orderby|filter|sort|add|remove|action|share|replytocom)\S*=/i;
const GOOD: Array<[RegExp, number]> = [[/price|pricing|rates?\b|tarifs?|prix/i, 5], [RENT_PATH, 5], [/product-category|collections|categor|catalog|inventory|equipment|equipement|products?\b|produits?|tools?\b|outils?|tents?|chairs?|tables?|linens?|party|bounc|audio|shop\b|store\b|boutique/i, 3]];
const score = (u: string): number => { const x = new URL(u), p = x.pathname, d = p.split('/').filter(Boolean).length; return GOOD.reduce((n, [re, s]) => n + (re.test(p) ? s : 0), 0) - d * 0.6 - (x.search ? 1 : 0) - (/\/page\/\d+|\bpage=\d+/i.test(p + x.search) ? 0.5 : 0); };
const PARKED = /(this|the) domain (name )?(is|may be) (for sale|available)|buy this domain|domain (is )?parked|parked (free|domain)|website coming soon|account (has been )?suspended|hugedomains|sedo domain/i;
const CLOSED = 'User-agent: *\nDisallow: /\n# no answer';
const key = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const slugName = (u: string): string => { const s = decodeURIComponent(new URL(u).pathname.split('/').filter(Boolean).at(-1) ?? '').replace(/\.\w{2,5}$/, '').replace(/[-_+]+/g, ' ').replace(/\s\d{4,}$/, '').trim(); return s.split(' ').length >= 2 ? s : ''; };
export interface ReadOptions { agent?: string; fetchPage?: (u: string, o: FetchOptions) => Promise<Page>; pauseMs?: number; maxPages?: number; maxItems?: number; maxMs?: number; /** read photos too: the address of our site */ site?: string; fetchBytes?: CheckOptions['fetchBytes'] }

/** Reads one shop's site. `shop.name` and `shop.kinds` come from the map; `fetchPage` is injected so tests need no network. */
export async function readStock(url: string, shop: { name: string; kinds: string[] }, o: ReadOptions = {}): Promise<SiteStock> {
  const agent = o.agent ?? ITEMS_AGENT, get = o.fetchPage ?? guardedFetch, maxPages = o.maxPages ?? 30, maxItems = o.maxItems ?? 400, until = Date.now() + (o.maxMs ?? 180_000);
  const out: SiteStock = { state: 'down', email: null, emailUrl: null, emailSure: false, noSolicit: false, rents: false, items: [], pages: 0, whole: false, seen: [] };
  const rules = new Map<string, Promise<string>>(); let refused = false, pause = o.pauseMs ?? 700, asked = 0;
  // no answer from robots.txt means: do not read. A site that has none allows it.
  const robotsOf = (origin: string): Promise<string> => {
    const seen = rules.get(origin); if (seen) return seen;
    if (rules.size >= 4) return Promise.resolve(CLOSED);
    const r = get(`${origin}/robots.txt`, { userAgent: agent, maxBytes: 100_000, accept: 'text/plain', anyType: true })
      .then((x) => (x.status === 200 ? (/^\s*</.test(x.body) ? '' : x.body) : x.status >= 400 && x.status < 500 && x.status !== 429 ? '' : CLOSED), () => CLOSED);
    rules.set(origin, r); return r;
  };
  const allow = async (u: URL): Promise<boolean> => { const ok = robotsAllows(await robotsOf(u.origin), agent, u.pathname + u.search); if (!ok) refused = true; return ok; };
  const read = async (u: string, more: Partial<FetchOptions> = {}): Promise<Page> => {
    if (!(await allow(new URL(u)))) throw new Error('refused: robots.txt');
    if (asked++) await new Promise((ok) => setTimeout(ok, pause));
    out.pages++;
    return get(u, { userAgent: agent, allow, ...more });
  };
  let front: Page, home: URL; const first = new URL(url);
  try { front = await read(url); home = new URL(front.url); } catch { return refused && (await robotsOf(first.origin)) !== CLOSED ? { ...out, state: 'robots' } : out; }
  if (host(home.hostname) !== host(first.hostname) && host(home.hostname).split('.')[0] !== host(first.hostname).split('.')[0]) return { ...out, state: 'moved' };
  if (front.status !== 200 || !front.body) return [401, 403, 429].includes(front.status) ? { ...out, state: 'robots' } : out;
  const text = pageText(front.body);
  if (PARKED.test(text.slice(0, 3000)) && text.length < 6000) return { ...out, state: 'parked' };
  const robots = await robotsOf(home.origin), wait = Number(/^\s*crawl-delay\s*:\s*(\d{1,4})/im.exec(robots)?.[1] ?? 0);
  if (wait) pause = Math.max(pause, Math.min(wait, 30) * 1000);

  // a shop whose name says rentals and nothing of selling: what it lists is for rent
  const named = /\b(rentals?|rent|rent-?alls?|hire)\b|(?<!\p{L})(location|louer?|lou[eé]s?)(?!\p{L})/iu.test(shop.name) && !/\b(sales?|vente|supply|supplies|repairs?|shop|store|boutique|dealer|parts|contracting)\b/iu.test(shop.name);
  let pure = named;
  const found: Found[] = [], seen = new Set<string>([front.url]), queue = new Map<string, number>(), productUrls = new Set<string>(); let texts = text.slice(0, 200_000), noPhotos = noImages(front.body, front.robots) ? 'tag' : '';
  const add = (raw: string | null, base: URL, bonus = 0) => {
    const u = raw ? same(raw, base) : null; if (!u || NEVER.test(new URL(u).pathname + new URL(u).search) || seen.has(u)) return;
    if (ITEM_PATH.test(new URL(u).pathname)) productUrls.add(u);
    const s = score(u) + bonus; if (s > 0.5 && queue.size < 5000 && !(queue.get(u)! >= s)) queue.set(u, s);
  };
  const links = (html: string, base: URL) => { for (const m of [...stripBlocks(html).matchAll(LINK)].slice(0, 1500)) add(attr(m[0], 'href'), base); };
  const take = (html: string, u: string, robots = '') => { if (found.length < 4000) found.push(...itemsOnPage(html, u).map((x) => (noImages(html, robots) ? { ...x, photos: [] } : x))); };
  const box = mailboxes(home.hostname);
  const contact = (html: string, t: string, u: string) => { box.page(html, t, u); const m = box.found(); out.email = m.email; out.emailUrl = m.url; out.emailSure = m.sure; if (asksNoMail(t)) out.noSolicit = true; };
  // what was really read: a page that gave no answer says nothing about its items
  const answered = new Set<string>([front.url]); let missed = 0;
  take(front.body, front.url, front.robots); links(front.body, home); contact(front.body, text, front.url);

  // the shop software's own list first: a hundred products in one polite request
  const data = async (path: string, pages: number, parse: (b: string, base: URL) => Found[], full: number) => {
    let n = 0;
    for (let i = 1; i <= pages && Date.now() < until; i++) {
      let p: Page; try { p = await read(new URL(`${path}page=${i}`, home).href, { accept: 'application/json', anyType: true, maxBytes: 6_000_000 }); } catch { missed++; break; }
      if (p.status !== 200 && p.status !== 404 && p.status !== 410) missed++;
      const got = p.status === 200 ? parse(p.body, home) : []; found.push(...got); n += got.length; for (const g of got) answered.add(g.url);
      if (got.length < full) break;
      if (i === pages) missed++; // the list goes on
    }
    return n;
  };
  let listed = 0, woo = false; const before = found.length;
  if (/cdn\.shopify\.com|Shopify\.(theme|shop)/.test(front.body)) listed = await data('/products.json?limit=250&', 3, fromShopify, 200);
  else if (/woocommerce/i.test(front.body)) { woo = true; listed = await data('/wp-json/wc/store/v1/products?per_page=100&', 5, fromWoo, 100); }
  // The shop's own list is its word on each product. A shop named for rentals can sell on its website and rent from another page:
  // nothing in the list says rental, the prices end like a store's, and the menu has one "Rentals" page. Then the list is for sale.
  const whole = listed > 0 && listed % 100 !== 0, list = found.slice(before), store = list.filter((f) => f.flat && [99, 95, 49].includes(f.flat % 100)).length, unsaid = new Set(list.filter((f) => !f.rent).map((f) => f.url)), nameOf = (f: Found) => key(cleanName(f.name.slice(0, 400)) ?? ''), rented = new Set(list.filter((f) => f.rent).map(nameOf)), forSale = new Set(list.filter((f) => !f.rent).map(nameOf).filter((n) => !rented.has(n)));
  if (pure && list.length >= 20 && list.length - unsaid.size < list.length * 0.05 && store >= list.length * 0.4
    && parts(stripBlocks(front.body), new RegExp(LINK), '</a', 400, 600).some((l) => { const u = same(attr(l.tag, 'href') ?? '', home); return !!u && /^(?:our )?rentals?(?: (?:department|services?|info(?:rmation)?))?$/i.test(pageText(l.body)) && !/^\/(?:collections|product|shop)/i.test(new URL(u).pathname); })) pure = false;

  // then the site map, and the pages that look like rental lists, price lists and items, best first
  if (listed < 20) {
    const maps = [...robots.matchAll(/^\s*sitemap\s*:\s*(\S{8,300})/gim)].map((m) => same(m[1]!, home)).filter((x): x is string => !!x).slice(0, 3), todo = maps.length ? maps : [new URL('/sitemap.xml', home).href];
    if (maps.length === 3) missed++;
    for (let i = 0; i < todo.length && Date.now() < until; i++) {
      if (i === 6) { missed++; break; } // more lists than we read
      let p: Page; try { p = await read(todo[i]!, { accept: 'application/xml,text/xml', anyType: true, maxBytes: 3_000_000 }); } catch { missed++; continue; }
      if (p.status !== 200) { if (p.status !== 404 && p.status !== 410) missed++; continue; }
      const locs = [...p.body.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]{8,400})/gi)].slice(0, 20_000).map((m) => m[1]!);
      if (/<sitemapindex/i.test(p.body)) { const more = locs.map((l) => same(l, home)).filter((x): x is string => !!x && !/post-|blog|news|image|video|author|tag|\.gz$/i.test(x)).sort((a, b) => Number(/product|rental|equip|item|categ|collection/i.test(b)) - Number(/product|rental|equip|item|categ|collection/i.test(a))); if (more.length > 5) missed++; todo.push(...more.slice(0, 5)); }
      else locs.forEach((l) => add(l, home, 0.3));
    }
  }
  const reach = [...stripBlocks(front.body).matchAll(LINK)].map((m) => attr(m[0], 'href') ?? '').find((h) => /contact|joindre/i.test(h) && same(h, home));
  if (!out.email && reach) { try { const u = same(reach, home)!; seen.add(u); const p = await read(u); if (p.status === 200) { const t = pageText(p.body); contact(p.body, t, p.url); } } catch { /* no contact page */ } }
  while (out.pages < maxPages && Date.now() < until && queue.size) {
    let best = '', top = -1; for (const [u, s] of queue) if (s > top) { best = u; top = s; }
    queue.delete(best); if (seen.has(best)) continue; seen.add(best);
    let p: Page; try { p = await read(best); } catch (e) { if (e instanceof Error && e.message === 'refused: robots.txt') answered.add(best); else missed++; continue; }
    if (p.status === 429 || p.status === 503) { missed++; break; }
    if (p.status === 200 || p.status === 404 || p.status === 410) answered.add(best); else missed++;
    if (p.status !== 200 || !p.body || host(new URL(p.url).hostname) !== host(home.hostname)) continue;
    seen.add(p.url); answered.add(p.url); take(p.body, p.url, p.robots); links(p.body, new URL(p.url));
    const t = pageText(p.body); contact(p.body, t, p.url); if (texts.length < 600_000) texts += ` ${t.slice(0, 40_000)}`;
  }
  out.whole = !queue.size && !missed && Date.now() < until; out.seen = [...answered];
  // item pages the budget did not reach are named by their address, when the address itself says it is an item to rent
  for (const u of productUrls) if (!seen.has(u) && found.length < 6000) { const n = slugName(u); if (n && (pure || RENT_PATH.test(new URL(u).pathname))) found.push({ name: n, url: u, rent: RENT_PATH.test(new URL(u).pathname), data: false, named: true }); }

  // A shop whose list cannot be read, or not to its end: an amount with no time beside it, on a page that only mentions rentals, is
  // a store's price unless the item's own address says rental.
  const stores = new Set(woo && !pure && !whole ? found.filter((f) => f.byPage && f.flat && !f.day && !f.weekend && !f.week && !RENT_PATH.test(new URL(f.url).pathname)).flatMap((f) => [f.url, nameOf(f)]) : []);
  const best = new Map<string, Omit<SiteItem, 'photos' | 'photo_url'> & { n: number; low: number; shots: Photo[]; page: string | null }>(); let proof = 0;
  for (const f of found) {
    if (!f.rent && !pure) continue;
    // a product beside the rentals ("you may also like") that the shop's own list does not call a rental is for sale
    if (!pure && f.byPage && (woo || f.byPage === 'words') && (unsaid.has(f.url) || forSale.has(nameOf(f)))) continue;
    if (f.byPage && (stores.has(f.url) || stores.has(nameOf(f)))) continue;
    const title = cleanName(f.name.slice(0, 400)); if (!title || !isThing(title, shop.kinds)) continue;
    const known = tagOf(title, shop.kinds); if (!known && (!f.data || isChrome(title))) continue;
    if (!f.data && isChrome(title) && title.split(' ').length < 3) continue;
    const tag = known ?? shop.kinds.find((k) => k !== 'general') ?? 'general', k = key(title); if (k.length < 3) continue;
    // an amount with no time beside it is a rental price only when the item itself says rental
    const flat = !f.day && !f.weekend && !f.week && f.flat && (pure || f.rent) ? { flat: f.flat } : {};
    const was = best.get(k), price: Prices = { ...(f.day ? { day: f.day } : {}), ...(f.weekend ? { weekend: f.weekend } : {}), ...(f.week ? { week: f.week } : {}), ...flat };
    if (f.rent) proof++;
    // every amount seen for this item, the ones that do not become its price too: the lowest is what the others are measured with
    const low = Math.min(f.day ?? Infinity, f.flat ?? Infinity);
    if (was) { was.low = Math.min(was.low, low); if (f.photos?.length) { was.page ??= f.photoPage ?? f.url; if (was.shots.length < 60) was.shots = unique([...was.shots, ...f.photos]); } }
    if (!was) { if (best.size < maxItems * 3) best.set(k, { low, ref: createHash('sha256').update(k).digest('hex').slice(0, 20), title, tag, url: f.url, ...price, n: best.size, shots: f.photos ?? [], page: f.photos?.length ? f.photoPage ?? f.url : null, ...(f.named ? { unread: true as const } : {}) }); }
    else if (hasPrice(price) && !hasPrice(was)) Object.assign(was, price, { url: f.url });
  }
  for (const x of best.values()) likelyPrice(x);
  // The photos of each item, checked as our page would load them. One that stands at more than three items is the shop's, not an item's.
  const photosOf = async (list: Array<{ ref: string; shots: Photo[] }>): Promise<Map<string, string[]>> => {
    if (!list.some((x) => x.shots.length)) return new Map();
    const terms = [...stripBlocks(front.body).matchAll(LINK)].map((m) => attr(m[0], 'href') ?? '').find((h) => /terms|conditions|legal|copyright|mentions/i.test(h) && same(h, home));
    if (terms) try { texts += ` ${pageText((await read(same(terms, home)!)).body).slice(0, 100_000)}`; } catch { /* none to read */ }
    if (forbidsPhotos(texts)) { noPhotos = 'terms'; return new Map(); }
    const uses = new Map<string, number>(), face = sharedPhoto(front.body, home)?.src; for (const x of list) for (const p of x.shots) uses.set(photoKey(p.src), (uses.get(photoKey(p.src)) ?? 0) + 1);
    const own = list.map((x) => ({ ref: x.ref, src: x.shots.map((p) => p.src).filter((u) => uses.get(photoKey(u))! <= 3 && !(face && photoKey(u) === photoKey(face))).slice(0, MAX_PHOTOS) }));
    // the first photo of each item is looked at before the second of any
    const turn = Array.from({ length: MAX_PHOTOS }, (_, i) => own.map((x) => x.src[i])).flat().filter((u): u is string => !!u);
    const good = new Set(await checkPhotos([...new Set(turn)], { agent, site: o.site!, page: home.href, pauseMs: Math.min(pause, 200), probe: 24, until: Math.max(until, Date.now() + 40_000), ...(o.fetchBytes ? { fetchBytes: o.fetchBytes } : {}) }));
    return new Map(own.map((x) => [x.ref, x.src.filter((u) => good.has(u))] as [string, string[]]).filter(([, l]) => l.length));
  };
  // the priced ones first, then in the order of the site
  const kept = [...best.values()].sort((a, b) => Number(hasPrice(b)) - Number(hasPrice(a)) || a.n - b.n).slice(0, maxItems), shown = o.site && !noPhotos ? await photosOf(kept) : new Map<string, string[]>();
  out.items = kept.map(({ n: _n, low: _low, shots: _shots, page, ...y }) => { const list = shown.get(y.ref) ?? [], x = { ...y, photos: list, photo_url: list.length ? page : null }; if ((x.day || x.weekend || x.week) && x.flat) delete x.flat; return x; });
  if (o.site && !shown.size) out.photosWhy = noPhotos || (kept.some((x) => x.shots.length) ? 'refused' : 'none');
  out.rents = proof >= 3 || (named && RENT_TEXT.test(texts)); out.state = 'ok';
  return out;
}
