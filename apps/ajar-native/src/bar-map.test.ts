import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { layBar, layItems, planFor, unnamed } from '@almash/kit/native-app/bar-map';
import { BAR, shareable } from './bar-map.ts';
import { portalsFor } from './portals.ts';

const parity = createRequire(import.meta.url)('../parity.json') as Record<string, string>;
test('every tab and every page of the app has its buttons', () => {
  assert.deepEqual(unnamed(BAR, [...portalsFor(['member', 'staff', 'admin', 'investor']).map((p) => p.id), ...Object.keys(parity).filter((p) => p.startsWith('/')), '/chat', '/device', '/staff/bug-reports/new']), []);
});
test('a page to send on has Share in sight, a private one never', () => {
  const inSight = (path: string) => layBar(planFor(BAR, { path }), (k) => k !== 'primary' && (k !== 'share' || shareable(path)), false).main;
  assert.deepEqual(inSight('/listing/blue-tent?start=1'), ['share', 'search']);
  assert.deepEqual([inSight('/account/requests/1'), inSight('/staff/requests/1'), inSight('/sign-in')], [['alerts', 'help'], ['callthem', 'alerts'], []]);
  assert.deepEqual(['/listing/blue-tent', '/shops/a', '/rent'].map(shareable), [true, true, true]);
  assert.deepEqual(['/account', '/staff', '/review/x', '/claim/x', '/rentals'].map(shareable), [false, false, false, false, false]);
});
test('Call stands on a page about a person, and only where the site has a line', () => {
  const lay = (path: string, own: string[], phone: boolean) => { const b = layItems(planFor(BAR, { path }), own.map((key) => ({ key, item: { label: key } })), { call: { label: 'call' }, alerts: { label: 'alerts' }, bug: { label: 'bug' }, help: { label: 'help' } }, false, phone); return [b.main.map((i) => i.label), b.more.flat().map((i) => i.label)]; };
  for (const p of ['/staff/leads/1', '/staff/accounts/1', '/staff/requests/1']) assert.deepEqual(lay(p, ['callthem'], true), [['callthem', 'alerts'], ['bug', 'help']]);
  assert.deepEqual(lay('/staff/leads/1', ['callthem'], false), [['alerts', 'bug'], ['help']]);
  // two people on one page (a rent request): the first Call in sight, the second in the menu, and neither without a line
  assert.deepEqual([lay('/staff/requests/1', ['callthem', 'callthem'], true), lay('/staff/requests/1', ['callthem', 'callthem'], false)], [[['callthem', 'alerts'], ['callthem', 'bug', 'help']], [['alerts', 'bug'], ['help']]]);
  assert.deepEqual([lay('/contact', [], true)[0], lay('/contact', [], false)[0]], [['call', 'help'], ['help']]);
});
