import { abs, canonicalPath, DESCRIPTION, TITLE, type SiteSeo } from './config.ts';

// The metadata builder (compatible with Next's `Metadata`, no import of it): a title and description with length checks,
// a canonical without query strings, hreflang, robots, Open Graph and Twitter cards with an image. Every indexable page
// has a canonical on the site's own origin; a noindex page has none and says `noindex, follow`.

export interface MetaInput {
  title: string; description: string; path: string;
  image?: string | null; imageSize?: [number, number]; imageAlt?: string;
  noindex?: boolean; type?: 'website' | 'article'; published?: string | null; modified?: string | null;
  /** Language versions: { 'fr-CA': '/fr/page' }; x-default is added. */
  languages?: Record<string, string>;
  /** The title already carries the brand; skip the suffix. */
  rawTitle?: boolean;
}
export interface Meta {
  title: string; description: string;
  alternates?: { canonical: string; languages: Record<string, string> };
  robots?: { index: boolean; follow: boolean };
  openGraph: Record<string, unknown>;
  twitter: Record<string, unknown>;
}

export interface MetaProblem { field: 'title' | 'description' | 'path' | 'image'; message: string }

/** Problems with the text of a page's metadata, in plain words. Empty when it is good. */
export function checkMeta(m: { title?: string | null; description?: string | null }, brandSuffix = ''): MetaProblem[] {
  const out: MetaProblem[] = [];
  const t = (m.title ?? '').trim(), d = (m.description ?? '').trim();
  if (!t) out.push({ field: 'title', message: 'The title is missing.' });
  else {
    if (t.length < TITLE.min) out.push({ field: 'title', message: `The title is ${t.length} characters; write at least ${TITLE.min}.` });
    if (t.length + (t.endsWith(brandSuffix) ? 0 : brandSuffix.length) > TITLE.max) out.push({ field: 'title', message: `The title is ${t.length + (t.endsWith(brandSuffix) ? 0 : brandSuffix.length)} characters with the brand; keep it to ${TITLE.max} or search results cut it.` });
    if (/[\u2014\u2013]/.test(t)) out.push({ field: 'title', message: 'The title has a long dash; use a comma, a colon or a full stop.' });
  }
  if (!d) out.push({ field: 'description', message: 'The description is missing.' });
  else {
    if (d.length < DESCRIPTION.min) out.push({ field: 'description', message: `The description is ${d.length} characters; write at least ${DESCRIPTION.min}.` });
    if (d.length > DESCRIPTION.max) out.push({ field: 'description', message: `The description is ${d.length} characters; keep it to ${DESCRIPTION.max} or search results cut it.` });
    if (/[\u2014\u2013]/.test(d)) out.push({ field: 'description', message: 'The description has a long dash; use a comma, a colon or a full stop.' });
    if (t && d.toLowerCase() === t.toLowerCase()) out.push({ field: 'description', message: 'The description repeats the title.' });
  }
  return out;
}

/** Page metadata. Throws nothing; use checkMeta in tests and in the CI audit to hold the lengths. */
export function pageMeta(c: SiteSeo, o: MetaInput): Meta {
  const path = canonicalPath(o.path);
  const url = abs(c, path);
  const title = o.rawTitle || !c.titleSuffix || o.title.endsWith(c.titleSuffix) ? o.title : o.title + c.titleSuffix;
  const image = abs(c, o.image ?? c.defaultImage);
  const [w, h] = o.imageSize ?? [1200, 630];
  const langs: Record<string, string> = { [c.locale]: url, ...Object.fromEntries(Object.entries(o.languages ?? {}).map(([k, v]) => [k, abs(c, v)])), 'x-default': url };
  return {
    title, description: o.description,
    // a noindex page has no canonical or hreflang: it names nothing to index
    alternates: o.noindex ? undefined : { canonical: url, languages: langs },
    robots: o.noindex ? { index: false, follow: true } : undefined,
    openGraph: { title, description: o.description, url, type: o.type ?? 'website', locale: c.locale.replace('-', '_'), siteName: c.name,
      images: [{ url: image, width: w, height: h, ...(o.imageAlt ? { alt: o.imageAlt } : {}) }],
      ...(o.type === 'article' ? { publishedTime: o.published ?? undefined, modifiedTime: o.modified ?? undefined } : {}) },
    twitter: { card: 'summary_large_image', title, description: o.description, images: [image], ...(c.twitter ? { site: `@${c.twitter}` } : {}) }
  };
}

/** Pages that must never be indexed: sign-in, portals, internal and per-person pages. One list for the metadata, robots.txt and the audit. */
export const NOINDEX_PATHS: readonly RegExp[] = [/^\/(admin|staff|account|sso|sign-in|create-account|reset-password|update-password|two-step|choose-portal|read-only|api|internal|auth)(\/|$)/];
export const mustNotIndex = (path: string, extra: readonly RegExp[] = []): boolean => [...NOINDEX_PATHS, ...extra].some((r) => r.test(path));
