// The site the app reads in the Simulator check of its widgets (REQ-120; .github/workflows/widget-shots.yml, and
// almashdev/almash scripts/native-widgets.mjs says what is exported here). Made-up rentals only. The words come from the real
// site code, src/features/mobile/glance-view.ts, so the pictures show what a person would see. Nobody signs in: the widget and
// the card draw what the site answers, whoever's day it is.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { glanceView } from '../../../../src/features/mobile/glance-view.ts';

const HOUR = 3600_000, TZ = 'America/Toronto';
const at = (h) => new Date(Date.now() + h * HOUR).toISOString();
const day = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });
const rental = (n, status, side, h, more = {}) => ({ id: `rental-${n}`, number: `AJ-${n}`, status, handoff: 'pickup', side, at: at(h), day: day(at(h)), ...more });
const none = { off: [], handovers: 0, late: 0, requests: 0, chats: 0, ids: 0, claims: 0, collect: 0, refunds: 0, leads: 0 };
const DAYS = {
  // the two with a photo of the item: a pickup soon, and a return with a request that waits
  'renter-pickup': () => ({ kind: 'member', rentals: [rental(20003, 'confirmed', 'renter', 2, { pic: 'listing/sim/camera.jpg' }), rental(20011, 'confirmed', 'renter', 74, { pic: 'listing/sim/drill.jpg' })], asks: [] }),
  'lister-return': () => ({ kind: 'member', rentals: [rental(20005, 'active', 'lister', 1.5, { pic: 'listing/sim/drill.jpg' })], asks: [{ id: 'ask-1', number: 'AJ-20014', status: 'new', pic: 'listing/sim/camera.jpg' }] }),
  'renter-late': () => ({ kind: 'member', rentals: [rental(20004, 'active', 'renter', -3)], asks: [] }),
  admin: () => ({ kind: 'staff', role: 'admin', ...none, handovers: 6, late: 2, chats: 2, requests: 4, ids: 3 }),
  finance: () => ({ kind: 'staff', role: 'finance', ...none, collect: 2 }),
  nothing: () => ({ kind: 'member', rentals: [], asks: [] })
};
export const signIn = 'search';
export const menu = 'Find something to rent|List your items|Sign in';
export const people = [
  { who: 'renter-pickup', home: 'Next pickup|Rental AJ-20003', live: 'Pickup today' },
  { who: 'lister-return', home: 'Comes back|Request AJ-20014', live: 'Coming back today' },
  { who: 'renter-late', home: 'Late', live: 'Return today' },
  { who: 'admin', home: 'pickups and returns|Late returns|2 late', live: null },
  { who: 'finance', home: 'Claims to collect', live: null },
  { who: 'nothing', home: 'All clear', live: null }
];

const PAGE = { title: 'Ajar', blocks: [{ t: 'p', text: 'Rent it nearby.' }] };
export async function serve(port) {
  let who = people[0].who;
  const answer = (path) => {
    if (path === '/meta') return { version: 1, min_build: 1, site: 'https://ajar.rent', help: '', privacy: '', terms: '', delete_account: '' };
    if (path === '/glance') { const v = glanceView(DAYS[who]()); if (v.refused.length) console.log(`::error::${who}: ${v.refused.join('; ')}`); return { view: v.view, showing: null, seen: [] }; }
    return path === '/v' || path.startsWith('/v/') ? PAGE : null;
  };
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname.replace('/api/m/v1', ''), pic = /^\/media\/listing\/sim\/(camera|drill)\.jpg$/.exec(path);
    // an error the app reports is a line of the run's log
    if (path === '/api/client-error') { let b = ''; req.on('data', (d) => { b += d; }).on('end', () => { console.log(`::error::the app reported ${b.slice(0, 1500)}`); res.end('{}'); }); return; }
    req.resume();
    if (pic) { res.setHeader('content-type', 'image/jpeg'); res.end(readFileSync(new URL(`./pics/${pic[1]}.jpg`, import.meta.url))); return; }
    const data = answer(path);
    console.log(`${req.method} ${path}${data ? '' : ' (no saved answer)'}`);
    res.setHeader('content-type', 'application/json');
    // as the real site: a path without an answer is a refusal, never an empty page that the app cannot draw
    if (!data) res.statusCode = 404;
    res.end(JSON.stringify(data ? { ok: true, data } : { ok: false, code: 'not_found', error: 'That was not found.' }));
  });
  await new Promise((r) => { server.listen(port, r); });
  return { port: server.address().port, show: (w) => { who = w; }, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
