import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { layBar, planFor, unnamed } from '@almash/kit/native-app/bar-map';
import { BAR, shareable } from './bar-map.ts';
import { portalsFor } from './portals.ts';

const parity = createRequire(import.meta.url)('../parity.json') as Record<string, string>;
test('every tab and every page of the app has its buttons', () => {
  assert.deepEqual(unnamed(BAR, [...portalsFor(['member', 'staff', 'admin', 'investor']).map((p) => p.id), ...Object.keys(parity).filter((p) => p.startsWith('/')), '/chat', '/device', '/staff/bug-reports/new']), []);
});
test('a page to send on has Share in sight, a private one never', () => {
  const inSight = (path: string) => layBar(planFor(BAR, { path }), (k) => k !== 'primary' && (k !== 'share' || shareable(path)), false).main;
  assert.deepEqual(inSight('/listing/blue-tent?start=1'), ['share', 'search']);
  assert.deepEqual([inSight('/account/requests/1'), inSight('/staff/requests/1'), inSight('/sign-in')], [['alerts', 'help'], ['alerts', 'bug'], []]);
  assert.deepEqual(['/listing/blue-tent', '/shops/a', '/rent'].map(shareable), [true, true, true]);
  assert.deepEqual(['/account', '/staff', '/review/x', '/claim/x', '/rentals'].map(shareable), [false, false, false, false, false]);
});
