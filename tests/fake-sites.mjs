// The two sites Ajar reads, for the tests: the car list and the car channel of CarmaCars.ca, and the feed of Boook.ca. The caller
// changes `cars`, `items`, `count`, `down` and `state`; `posts` holds what was sent. No test reaches the real sites.
import { createServer } from 'node:http';
export const car = (n, extra = {}) => ({ id: `CC-T${n}`, name: `2024 Sample Sedan ${n}`, make: 'Sample', model: `Sedan ${n}`, year: 2024, class: 'economy', body_style: 'sedan', seats: 5, transmission: 'Automatic', fuel: 'gas', area: 'Toronto',
  daily_cad: 60 + n, weekly_cad: null, monthly_cad: null, km_per_day: 200, photo: null, photo_alt: null, url: `https://carmacars.ca/cars/t${n}`, book_url: `https://carmacars.ca/cars/t${n}?ref=ajar`, updated_at: '2026-12-01T00:00:00Z', ...extra }); // as CarmaCars.ca sends them
export const stay = (n, extra = {}) => ({ id: `bk-${n}`, kind: 'stay', title: `Sample lodge ${n}`, business: 'Sample Lodges', town: 'Toronto', region: 'ON', country: 'CA', lat: 43.65, lng: -79.38, price_cents: 15000, price_unit: 'night', photos: [],
  url: `https://boook.ca/l/${n}`, home: 'boook', claimed: false, updated_at: '2026-12-01T00:00:00Z', ...extra });
export async function fakeSites(port, key) {
  const site = { cars: Array.from({ length: 6 }, (_, i) => car(i + 1)), count: null, items: [stay(1), stay(2)], down: false, state: 'in_review', posts: [], refused: 0, reads: 0 };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), say = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (site.down) return say(503, { error: 'down' });
    if (u.pathname === '/api/public/supply') { const at = Number(u.searchParams.get('cursor') ?? 0); return say(200, { v: 1, items: site.items.slice(at, at + 500), next: at + 500 < site.items.length ? String(at + 500) : null }); }
    if (u.pathname.startsWith('/api/public/')) { site.reads++; return say(200, { v: 1, count: site.count ?? site.cars.length, cars: site.cars }); }
    if (u.pathname !== '/api/channel/v1/cars') return say(404, { ok: false });
    if (req.headers.authorization !== `Bearer ${key}`) { site.refused++; return say(401, { ok: false }); }
    if (req.method === 'GET') { const ref = u.searchParams.get('ref'); return site.posts.some((p) => p.ref === ref) ? say(200, { ok: true, data: { ref, status: site.state } }) : say(404, { ok: false }); }
    let raw = ''; for await (const c of req) raw += c;
    const body = JSON.parse(raw); site.posts.push(body); return say(200, { ok: true, data: { ref: body.ref, status: 'received' } });
  });
  await new Promise((r) => srv.listen(port, '127.0.0.1', r));
  return Object.assign(site, { url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => srv.close(r)) });
}
