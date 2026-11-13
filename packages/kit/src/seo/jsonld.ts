import { abs, type SiteSeo } from './config.ts';

// schema.org builders (JSON-LD). Each returns one node; `graph()` wraps them and `jsonLdScript()` makes the safe string
// for a <script type="application/ld+json">. Nodes reference each other by @id (#organization, #website), so a Service's
// provider or a Product's seller resolves. Only real data goes in: ratings only from reviews the page itself shows.

export type Node = Record<string, unknown>;
const clean = <T extends Node>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length))) as T;
const idOf = (c: SiteSeo, frag: string) => `${abs(c, '/')}#${frag}`;

export interface Address { street?: string; city: string; region: string; postalCode?: string; country: string }
const address = (a: Address) => clean({ '@type': 'PostalAddress', streetAddress: a.street, addressLocality: a.city, addressRegion: a.region, postalCode: a.postalCode, addressCountry: a.country });

export function organization(c: SiteSeo, o: { description?: string; email?: string; phone?: string; address?: Address; foundingYear?: number } = {}): Node {
  return clean({ '@type': 'Organization', '@id': idOf(c, 'organization'), name: c.name, url: abs(c, '/'), logo: c.logo ? abs(c, c.logo) : undefined,
    description: o.description, email: o.email, telephone: o.phone, address: o.address ? address(o.address) : undefined, foundingDate: o.foundingYear ? String(o.foundingYear) : undefined,
    sameAs: c.profiles });
}

export interface LocalBusinessInput { type?: string; description?: string; phone?: string; email?: string; address: Address; geo?: { lat: number; lng: number }; hours?: Array<{ days: string[]; opens: string; closes: string }>; priceRange?: string; areaServed?: string[]; rating?: { average: number; count: number } | null; image?: string }
/** A LocalBusiness (or a subtype such as `HomeAndConstructionBusiness`, `ProfessionalService`). The rating appears only with real reviews. */
export function localBusiness(c: SiteSeo, o: LocalBusinessInput): Node {
  return clean({ '@type': o.type ?? 'LocalBusiness', '@id': idOf(c, 'business'), name: c.name, url: abs(c, '/'), description: o.description, image: abs(c, o.image ?? c.defaultImage),
    logo: c.logo ? abs(c, c.logo) : undefined, telephone: o.phone, email: o.email, priceRange: o.priceRange, address: address(o.address),
    geo: o.geo ? { '@type': 'GeoCoordinates', latitude: o.geo.lat, longitude: o.geo.lng } : undefined,
    openingHoursSpecification: o.hours?.map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: h.days, opens: h.opens, closes: h.closes })),
    areaServed: o.areaServed?.map((name) => ({ '@type': 'City', name })), sameAs: c.profiles,
    aggregateRating: o.rating && o.rating.count > 0 ? { '@type': 'AggregateRating', ratingValue: o.rating.average, reviewCount: o.rating.count, bestRating: 5, worstRating: 1 } : undefined });
}

export function website(c: SiteSeo, o: { searchPath?: string } = {}): Node {
  return clean({ '@type': 'WebSite', '@id': idOf(c, 'website'), url: abs(c, '/'), name: c.name, inLanguage: c.locale, publisher: { '@id': idOf(c, 'organization') },
    potentialAction: o.searchPath ? { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: abs(c, `${o.searchPath}?q={search_term_string}`) }, 'query-input': 'required name=search_term_string' } : undefined });
}

export interface ProductInput { name: string; path: string; description?: string; images?: string[]; sku?: string; brand?: string; priceCents?: number; currency?: string; inStock?: boolean; rating?: { average: number; count: number } | null }
export function product(c: SiteSeo, o: ProductInput): Node {
  const url = abs(c, o.path);
  return clean({ '@type': 'Product', '@id': `${url}#product`, name: o.name, url, description: o.description, image: o.images?.map((i) => abs(c, i)), sku: o.sku, brand: o.brand ? { '@type': 'Brand', name: o.brand } : undefined,
    offers: o.priceCents !== undefined ? { '@type': 'Offer', url, price: (o.priceCents / 100).toFixed(2), priceCurrency: o.currency ?? 'CAD', availability: `https://schema.org/${o.inStock === false ? 'OutOfStock' : 'InStock'}`, seller: { '@id': idOf(c, 'organization') } } : undefined,
    aggregateRating: o.rating && o.rating.count > 0 ? { '@type': 'AggregateRating', ratingValue: o.rating.average, reviewCount: o.rating.count, bestRating: 5, worstRating: 1 } : undefined });
}

export interface ServiceInput { name: string; path: string; description?: string; serviceType?: string; areaServed?: string[]; fromPriceCents?: number; currency?: string; image?: string }
export function service(c: SiteSeo, o: ServiceInput): Node {
  const url = abs(c, o.path);
  return clean({ '@type': 'Service', '@id': `${url}#service`, name: o.name, url, description: o.description, serviceType: o.serviceType, image: o.image ? abs(c, o.image) : undefined,
    provider: { '@id': idOf(c, 'business') }, areaServed: o.areaServed?.map((name) => ({ '@type': 'City', name })),
    offers: o.fromPriceCents !== undefined ? { '@type': 'Offer', price: (o.fromPriceCents / 100).toFixed(2), priceCurrency: o.currency ?? 'CAD', url } : undefined });
}

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
export function faq(items: ReadonlyArray<{ question: string; answer: string }>): Node | null {
  const list = items.filter((q) => q.question.trim() && text(q.answer));
  return list.length ? { '@type': 'FAQPage', mainEntity: list.map((q) => ({ '@type': 'Question', name: q.question.trim(), acceptedAnswer: { '@type': 'Answer', text: text(q.answer) } })) } : null;
}

export type Trail = ReadonlyArray<readonly [name: string, path?: string]>;
/** Breadcrumbs; the last item may omit its path (it is the current page). */
export function breadcrumbs(c: SiteSeo, trail: Trail, currentPath: string): Node {
  return { '@type': 'BreadcrumbList', itemListElement: trail.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(c, href ?? currentPath) })) };
}

export interface ArticleInput { headline: string; path: string; description?: string; image?: string; published: string; modified?: string; author: string; authorUrl?: string }
export function article(c: SiteSeo, o: ArticleInput): Node {
  const url = abs(c, o.path);
  return clean({ '@type': 'Article', '@id': `${url}#article`, headline: o.headline.slice(0, 110), description: o.description, image: abs(c, o.image ?? c.defaultImage), mainEntityOfPage: url,
    datePublished: o.published, dateModified: o.modified ?? o.published, inLanguage: c.locale,
    author: { '@type': 'Person', name: o.author, url: o.authorUrl }, publisher: { '@id': idOf(c, 'organization') } });
}

export interface ReviewItem { rating: number; body?: string | null; name?: string | null; date: string; source?: string | null }
/** schema.org Reviews of real reviews, only at `minCount` or more, never self-serving ratings. */
export function reviews(items: readonly ReviewItem[], opts: { minCount?: number } = {}): { aggregateRating: Node; review: Node[] } | null {
  if (items.length < (opts.minCount ?? 3)) return null;
  const avg = Math.round((items.reduce((s, r) => s + r.rating, 0) / items.length) * 10) / 10;
  return { aggregateRating: { '@type': 'AggregateRating', ratingValue: avg, reviewCount: items.length, bestRating: 5, worstRating: 1 },
    review: items.slice(0, 5).map((r) => clean({ '@type': 'Review', author: { '@type': 'Person', name: r.name ?? 'Customer' }, datePublished: r.date.slice(0, 10), reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 }, reviewBody: r.body ?? undefined, publisher: r.source ? { '@type': 'Organization', name: r.source } : undefined })) };
}

export const graph = (nodes: ReadonlyArray<Node | null | undefined>): Node => ({ '@context': 'https://schema.org', '@graph': nodes.filter((n): n is Node => !!n) });
/** JSON for a script tag: '<' is escaped so text cannot close the tag. */
export const jsonLdScript = (g: Node): string => JSON.stringify(g).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
