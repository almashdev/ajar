// Crawls a running site from "/" (plus extra paths) and returns every internal page with its HTML, as Map<path, {status, html, location}>.
//   const pages = await crawl('http://localhost:3000', ['/sign-in']);
// `limit` stops a runaway crawl (default 500 pages). No dependencies.
export async function crawl(base, extra = [], { limit = 500, headers = {} } = {}) {
  const seen = new Map();
  const queue = ['/', ...extra];
  const origin = new URL(base).origin;
  while (queue.length && seen.size < limit) {
    const path = queue.shift();
    const key = path.split('#')[0];
    if (seen.has(key)) continue;
    const res = await fetch(base + key, { redirect: 'manual', headers });
    const html = res.headers.get('content-type')?.includes('text/html') ? await res.text() : '';
    seen.set(key, { status: res.status, html, location: res.headers.get('location') });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      const l = new URL(res.headers.get('location'), base);
      if (l.origin === origin) queue.push(l.pathname + l.search);
    }
    for (const m of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
      const h = m[1].replace(/&amp;/g, '&');
      if (/^(mailto:|tel:)/.test(h) || h.startsWith('#')) continue;
      const u = new URL(h, base + key);
      if (u.origin !== origin) continue;
      const p = u.pathname + u.search;
      if (!seen.has(p) && !queue.includes(p)) queue.push(p);
    }
  }
  return seen;
}
