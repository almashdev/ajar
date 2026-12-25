// White-label stores: any host that is not Ajar's own is a store candidate (the database decides which live store a
// host is). A store serves only its own pages: its home, its listings, its terms and privacy, and the private pages a
// renter needs to book (sign in, the rental, sign and pay). Everything else on a store host is missing.
const own = (): Set<string> => {
  const h = new URL(process.env.APP_URL ?? 'https://ajar.rent').host.toLowerCase();
  const bare = h.replace(/:\d+$/, '');
  return new Set([h, bare, `www.${bare}`, `api.${bare}`, 'localhost', '127.0.0.1', 'ajar.rent', 'www.ajar.rent']);
};
const hostOnly = (h: string) => h.toLowerCase().replace(/:\d+$/, '');
export function isStoreHost(host: string): boolean {
  const h = hostOnly(host);
  return !own().has(h) && !own().has(host.toLowerCase()) && h.includes('.') && /^[a-z0-9.-]{3,253}$/.test(h);
}
export const storeHostName = hostOnly;
/** Where a path on a store host is served from: a rewrite under /st, null to pass through as it is, or /st/missing. */
export function storePath(path: string): string | null {
  if (path.startsWith('/_next/') || path.startsWith('/api/') || path.startsWith('/media/') || path === '/healthz' || path.startsWith('/brand/')) return null;
  if (path === '/st' || path.startsWith('/st/')) return null;
  if (/^\/(pay)\/[^/]+$/.test(path) || /^\/account\/requests\/[0-9a-f-]{36}(\/calendar\.ics)?$/.test(path) || /^\/account\/documents\/[0-9a-f-]{36}$/.test(path)) return null;
  if (['/sign-in', '/sign-in/link', '/create-account', '/verify-email', '/reset-password', '/update-password'].includes(path)) return null;
  if (path === '/') return '/st';
  if (path === '/account') return '/st/account';
  if (['/privacy', '/terms', '/robots.txt', '/sitemap.xml'].includes(path)) return `/st${path}`;
  if (/^\/listing\/[a-z0-9-]{3,120}$/.test(path)) return `/st${path}`;
  return '/st/missing';
}
