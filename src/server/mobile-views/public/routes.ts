// The public content pages the app draws from the site's own HTML (src/features/mobile/page-reader.ts). Pure data, so a
// test checks it against src/app. A page with a form or anything interactive has its own view beside this file.
export const READER_ROUTES = [
  '/', '/about', '/blog', '/blog/:slug', '/buy', '/cancellation-policy', '/careers', '/cars-for-rent', '/catalogue', '/catalogue/:category/*', '/collections', '/collections/:slug',
  '/earn/:item/*', '/faq', '/guide', '/guide/:slug', '/how-it-works', '/in/:place', '/lend/:item/:angle/*', '/link-expired', '/list-your-items', '/notes', '/notes/:slug', '/pages/:slug',
  '/privacy', '/rent', '/rent-a/:item/*', '/rent-vs-buy/:item', '/rent/:category', '/rent/:category/:place', '/shop/:handle', '/shops', '/shops/:slug', '/stays-boats-chauffeurs', '/terms', '/trust-and-safety', '/where/*'
] as const;
