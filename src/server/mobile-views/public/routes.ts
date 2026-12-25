// The public content pages the app draws from the site's own HTML (src/features/mobile/page-reader.ts). Pure data, so a
// test checks it against src/app. The marketplace is feed.ts, the home screen home.ts. A page with a form or anything interactive has its own view beside this file.
export const READER_ROUTES = [
  '/about', '/blog', '/blog/:slug', '/buy', '/cancellation-policy', '/careers', '/catalogue', '/catalogue/:category/*', '/collections', '/collections/:slug',
  '/earn/:item/*', '/faq', '/guide', '/guide/:slug', '/how-it-works', '/lend/:item/:angle/*', '/link-expired', '/list-your-items', '/list-your-items/stays-and-boats', '/notes', '/notes/:slug', '/pages/:slug',
  '/privacy', '/rent-a/:item/*', '/rent-vs-buy/:item', '/shop/:handle', '/shops/towns', '/terms', '/trust-and-safety', '/where/*'
] as const;
