import test from 'node:test';
import assert from 'node:assert/strict';
import { assignSlugs, baseSlug, createWorldPlaces, parseTsv, slugPart, toTsv, type WorldPlace } from './index.ts';

test('slugs are lower ascii words with one hyphen', () => {
  assert.equal(slugPart('Montréal-Nord'), 'montreal-nord');
  assert.equal(baseSlug('city', 'Canada', 'Ontario', 'Toronto'), 'canada-ontario-toronto');
  assert.equal(baseSlug('region', 'Canada', 'Ontario', 'Ontario'), 'canada-ontario');
  assert.equal(baseSlug('country', '', '', 'Canada'), 'canada');
});

test('the lowest geoname id keeps the plain slug, a repeat gets its id', () => {
  const r = assignSlugs([{ geonameId: 9, base: 'canada-ontario-london' }, { geonameId: 3, base: 'canada-ontario-london' }]);
  assert.deepEqual(r.map((x) => [x.geonameId, x.slug]), [[3, 'canada-ontario-london'], [9, 'canada-ontario-london-9']]);
});

test('rows survive the file format and the gate needs a position and a population', () => {
  const rows: WorldPlace[] = [
    { slug: 'canada-ontario-toronto', country: 'CA', admin1: '08', feature: 'city', name: 'Toronto', lat: 43.7, lng: -79.4, population: 2700000, geonameId: 6167865 },
    { slug: 'canada-ontario-the-annex', country: 'CA', admin1: '08', feature: 'neighbourhood', name: 'The Annex', lat: 43.67, lng: -79.4, population: null, geonameId: 1 }
  ];
  assert.deepEqual(parseTsv(toTsv(rows)), rows);
  const set = createWorldPlaces(rows);
  assert.equal(set.hasFacts('canada-ontario-toronto'), true);
  assert.equal(set.hasFacts('canada-ontario-the-annex'), false);
  assert.equal(set.near(43.68, -79.4, { feature: 'neighbourhood' })[0].place.name, 'The Annex');
});

test('a file of 300,000 rows loads without a stack overflow', async () => {
  const { gzipSync } = await import('node:zlib');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { loadWorldPlaces } = await import('./index.ts');
  const rows: WorldPlace[] = Array.from({ length: 300000 }, (_, i) => ({ slug: `s${i}`, country: 'CA', admin1: '08', feature: 'city' as const, name: `N${i}`, lat: 1, lng: 2, population: 3, geonameId: i + 1 }));
  const dir = mkdtempSync(join(tmpdir(), 'wp-'));
  writeFileSync(join(dir, 'cities.tsv.gz'), gzipSync(toTsv(rows)));
  assert.equal(loadWorldPlaces(dir).all().length, 300000);
});
