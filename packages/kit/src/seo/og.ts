import { abs, type SiteSeo } from './config.ts';

// Share images (Open Graph, 1200x630). Two helpers:
//  - ogSvg(): a branded SVG for a page title, no dependencies, safe text. Good as a default/fallback and for tests.
//  - ogHandler(): a route handler for app/og/route.ts. Uses `next/og` ImageResponse (PNG, which social networks need)
//    when it is available and falls back to the SVG. The title comes from the query string and is length-capped.
// Chat apps and X/LinkedIn do not render SVG: serve the PNG route from the page's og:image, keep the SVG as fallback.

export const OG_SIZE = { width: 1200, height: 630 } as const;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Greedy word wrap into at most `lines` lines of `width` characters; the last line is cut with an ellipsis. */
export function wrapTitle(title: string, width = 26, lines = 3): string[] {
  const out: string[] = []; let cur = '';
  for (const w of title.trim().split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > width && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(cur);
  if (out.length > lines) { const keep = out.slice(0, lines); keep[lines - 1] = keep[lines - 1]!.slice(0, Math.max(1, width - 1)).trimEnd() + '…'; return keep; }
  return out;
}

export interface OgStyle { background: string; foreground: string; accent: string; font?: string }
export const DEFAULT_OG_STYLE: OgStyle = { background: '#111111', foreground: '#ffffff', accent: '#D0111B', font: 'Arial, Helvetica, sans-serif' };

export function ogSvg(o: { title: string; kicker?: string; brand: string; style?: Partial<OgStyle> }): string {
  const s = { ...DEFAULT_OG_STYLE, ...o.style };
  const lines = wrapTitle(o.title.slice(0, 120));
  const { width: W, height: H } = OG_SIZE;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title)}">`
    + `<rect width="${W}" height="${H}" fill="${esc(s.background)}"/><rect x="72" y="72" width="96" height="8" fill="${esc(s.accent)}"/>`
    + (o.kicker ? `<text x="72" y="140" font-family="${esc(s.font!)}" font-size="30" fill="${esc(s.accent)}" letter-spacing="2">${esc(o.kicker.toUpperCase().slice(0, 40))}</text>` : '')
    + lines.map((l, i) => `<text x="72" y="${240 + i * 90}" font-family="${esc(s.font!)}" font-size="76" font-weight="700" fill="${esc(s.foreground)}">${esc(l)}</text>`).join('')
    + `<text x="72" y="${H - 72}" font-family="${esc(s.font!)}" font-size="34" fill="${esc(s.foreground)}" opacity="0.8">${esc(o.brand)}</text></svg>`;
}

/** The URL of a page's share image route: /og?title=...&kicker=... (title capped, query encoded). */
export function ogUrl(c: SiteSeo, o: { title: string; kicker?: string; route?: string }): string {
  const q = new URLSearchParams({ title: o.title.slice(0, 120), ...(o.kicker ? { kicker: o.kicker.slice(0, 40) } : {}) });
  return abs(c, `${o.route ?? '/og'}?${q}`);
}

/** app/og/route.ts:  export const GET = ogHandler({ brand: 'Zillions' }); */
export function ogHandler(o: { brand: string; style?: Partial<OgStyle> }): (req: Request) => Promise<Response> {
  return async (req) => {
    const u = new URL(req.url);
    const title = (u.searchParams.get('title') ?? o.brand).slice(0, 120), kicker = u.searchParams.get('kicker')?.slice(0, 40) ?? undefined;
    const s = { ...DEFAULT_OG_STYLE, ...o.style };
    const cache = { 'cache-control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400' };
    try {
      const mod = (await import(/* webpackIgnore: true */ 'next/og' as string)) as { ImageResponse: new (el: unknown, o: unknown) => Response };
      const el = { type: 'div', props: { style: { width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: s.background, color: s.foreground, fontFamily: 'sans-serif' }, children: [
        { type: 'div', props: { style: { display: 'flex', flexDirection: 'column' }, children: [
          { type: 'div', props: { style: { width: 96, height: 8, background: s.accent, marginBottom: 32 } } },
          ...(kicker ? [{ type: 'div', props: { style: { fontSize: 30, color: s.accent, letterSpacing: 2, marginBottom: 24 }, children: kicker.toUpperCase() } }] : []),
          { type: 'div', props: { style: { fontSize: 76, fontWeight: 700, lineHeight: 1.15 }, children: title } }] } },
        { type: 'div', props: { style: { fontSize: 34, opacity: 0.8 }, children: o.brand } }] } };
      const r = new mod.ImageResponse(el, OG_SIZE);
      for (const [k, v] of Object.entries(cache)) r.headers.set(k, v);
      return r;
    } catch {
      return new Response(ogSvg({ title, kicker, brand: o.brand, style: o.style }), { headers: { 'content-type': 'image/svg+xml; charset=utf-8', ...cache } });
    }
  };
}
