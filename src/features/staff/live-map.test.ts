import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import type { LiveData } from '@almash/kit/live-map';
import { forRole } from './live-map.ts';
import { menuFor } from './menu.ts';

const root = new URL('../../../', import.meta.url), read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const pin = (id: string, href: string | null) => ({ id, kind: 'order' as const, lat: 1, lng: 1, city: null, region: null, country: null, level: null, live: false, path: null, title: id, href, seconds: null, device: null, source: null });
const d: LiveData = { at: '2026-12-24T10:00:00Z', stale: false, live_now: 0, today: 0, days: [], unplaced: 0, pins: [pin('lead', '/staff/leads/1'), pin('request', '/staff/requests/1'), pin('sale', '/staff/sales'), pin('visit', null)] };
const links = (role: string) => forRole(d, role).pins.filter((p) => p.href).map((p) => p.id).join(' ');

test('a pin links only to a page the role opens, and stays on the map without it', () => {
  assert.equal(links('admin'), 'lead request sale');
  assert.equal(links('marketing'), 'lead');
  assert.ok(links('support').startsWith('lead request'));
  assert.equal(forRole(d, 'marketing').pins.length, 4);
});
test('the map is open to the roles whose menu has Visitors: the menu, the route and the database say the same', () => {
  const see = ['support', 'trust_safety', 'finance', 'marketing'].filter((r) => menuFor(r).some((g) => g.desks.some((x) => x.href === '/staff/visitors')));
  assert.deepEqual(see, ['support', 'marketing']);
  assert.match(read('src/server/live-map.ts'), /roles: \['support', 'marketing'\]/);
  assert.match(read(`db/migrations/${readdirSync(new URL('db/migrations', root)).find((f) => f.endsWith('_live_map_payouts_out.sql'))}`), /s\.role in \('support', 'marketing'\)/);
});
test('a staff browser is left out, and the page says goodbye', () => {
  assert.match(read('src/server/live-map.ts'), /cookieName\(SLUG\)/);
  assert.match(read('src/features/track/Beacon.tsx'), /45_000[\s\S]*pagehide/);
});
