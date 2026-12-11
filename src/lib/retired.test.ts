import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadWorldPlaces } from '@almash/kit/world-places';
import { retiredPlaces, retiredPath, checkRedirects } from '@almash/kit/src/seo/removed-pages.ts';
import { isServed } from './retired.ts';

// REQ-027 / REQ-101: a cut place answers one permanent redirect to its nearest served place, never a chain.
const world = loadWorldPlaces(path.join(process.cwd(), 'node_modules', '@almash', 'kit', 'data', 'world-places'));
const retired = retiredPlaces(world.all(), isServed);

test('a foreign city goes to its region, a Canadian neighbourhood with no census population goes to its region', () => {
  assert.equal(retired('france-new-aquitaine-blaye'), 'france-new-aquitaine');
  assert.equal(retired('canada-quebec-almaville-en-bas'), 'canada-quebec');
});

test('served places and unknown slugs are not redirected', () => {
  for (const s of ['canada', 'canada-ontario', 'canada-ontario-toronto', 'france-new-aquitaine', 'drill', 'canada-nowhere-at-all']) assert.equal(retired(s), null, s);
});

test('the place segment is swapped in every family and the target is itself served (no chain)', () => {
  const paths = ['/where/france-new-aquitaine-blaye', '/rent-a/drill/in/france-new-aquitaine-blaye', '/rent-a/drill/vs/saw/in/france-new-aquitaine-blaye', '/lend/drill/earnings/in/france-new-aquitaine-blaye', '/earn/drill/france-new-aquitaine-blaye'];
  const map: Record<string, string> = {};
  for (const p of paths) map[p] = retiredPath(p, retired)!;
  assert.equal(map['/earn/drill/france-new-aquitaine-blaye'], '/earn/drill/france-new-aquitaine');
  assert.deepEqual(checkRedirects(map, (t) => t.split('/').every((s) => retired(s) === null)), []);
});
