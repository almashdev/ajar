// One SEO configuration per site. Every other function in this module takes it, so a business sets its name, address,
// language and defaults once (src/lib/seo.ts in the app) and every page, sitemap and check agrees.
export interface SiteSeo {
  /** Absolute origin without a trailing slash: https://zillions.example.test */
  origin: string;
  /** Brand name as it appears in titles and structured data. */
  name: string;
  /** Title suffix, e.g. " | Zillions". Counted in the length check. */
  titleSuffix?: string;
  /** BCP 47 language of the site, e.g. en-CA. */
  locale: string;
  /** Default share image path or absolute URL (1200x630). */
  defaultImage: string;
  /** Twitter/X handle without @, optional. */
  twitter?: string;
  /** Social profiles and other pages that are the same entity (sameAs). */
  profiles?: string[];
  /** Path of the logo (raster, 112px or more). */
  logo?: string;
}

export const TITLE = { min: 20, max: 60 } as const;
export const DESCRIPTION = { min: 70, max: 160 } as const;

/** An absolute address for a path or URL on this site. */
export const abs = (c: Pick<SiteSeo, 'origin'>, p: string): string => (/^https?:\/\//.test(p) ? p : c.origin.replace(/\/$/, '') + (p === '/' ? '' : p.startsWith('/') ? p : `/${p}`));

/** The canonical path: no query string, no fragment, no trailing slash (except the root), lower case path. */
export function canonicalPath(p: string): string {
  const path = p.split(/[?#]/)[0] || '/';
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return clean.toLowerCase();
}
