import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaces, places, PLACE_COUNT, SOURCE } from './index.ts';

const all = places.all();

test('444 municipalities, 30 upper, 241 lower, 173 single', () => {
  assert.equal(all.length, 444);
  assert.equal(PLACE_COUNT, 444);
  assert.equal(places.byTier('upper').length, 30);
  assert.equal(places.byTier('lower').length, 241);
  assert.equal(places.byTier('single').length, 173);
});

test('slugs are unique and clean', () => {
  assert.equal(new Set(all.map((p) => p.slug)).size, all.length);
  for (const p of all) assert.match(p.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, p.slug);
  assert.equal(new Set(all.map((p) => p.officialName)).size, all.length);
});

test('every lower tier has an upper-tier parent, and only lower tier has one', () => {
  for (const p of all) {
    if (p.tier === 'lower') {
      assert.ok(p.parent, p.slug);
      assert.equal(places.bySlug(p.parent)?.tier, 'upper', p.slug);
      assert.equal(places.bySlug(p.parent)?.area, p.area, p.slug);
    } else assert.equal(p.parent, null, p.slug);
  }
});

test('no invented numbers: the bare set has none, the default set has only the generated facts', async () => {
  const bare = createPlaces();
  for (const p of bare.all()) assert.deepEqual([p.population, p.lat, p.lng], [null, null, null]);
  assert.deepEqual(bare.near(43.65, -79.38, { radiusKm: 100000 }), []);
  assert.equal(bare.hasFacts('toronto'), false);
  const { GEO_FACTS, FACTS_SOURCE } = await import('./facts.ts');
  assert.match(FACTS_SOURCE.licence, /Creative Commons/);
  for (const slug of Object.keys(GEO_FACTS)) assert.ok(places.bySlug(slug), slug);
  assert.equal(places.hasFacts('toronto'), true);
  assert.equal(places.bySlug('toronto')?.population, 2794356);
  assert.ok(places.all().filter((p) => places.hasFacts(p.slug)).length >= 400, 'most municipalities have both facts');
  for (const u of places.byTier('upper')) assert.equal(places.hasFacts(u.slug), false, `${u.slug}: upper tier has no facts`);
  assert.equal(places.hasFacts('hamilton-township'), false, 'a name shared with a city is left empty');
  for (const f of Object.values(GEO_FACTS)) { if (f.lat != null) { assert.ok(f.lat > 41 && f.lat < 57 && f.lng! < -74 && f.lng! > -96, 'inside Ontario'); } }
  assert.ok(places.near(43.6532, -79.3832, { radiusKm: 40 }).length > 5);
});

test('bySlug, parent, children', () => {
  assert.equal(places.bySlug('toronto')?.tier, 'single');
  assert.equal(places.bySlug('nope'), null);
  assert.equal(places.bySlug('ajax')?.parent, 'durham');
  assert.equal(places.parent('ajax')?.officialName, 'Durham, Regional Municipality of');
  assert.equal(places.parent('toronto'), null);
  const durham = places.children('durham').map((p) => p.name);
  assert.deepEqual(durham, ['Ajax', 'Brock', 'Clarington', 'Oshawa', 'Pickering', 'Scugog', 'Uxbridge', 'Whitby']);
  assert.deepEqual(places.children('toronto'), []);
  assert.deepEqual(places.children('missing'), []);
  for (const u of places.byTier('upper')) assert.ok(places.children(u.slug).length > 0, u.slug);
  assert.equal(places.byTier('lower').length, places.byTier('upper').reduce((n, u) => n + places.children(u.slug).length, 0));
});

test('colliding names resolve by tier', () => {
  assert.equal(places.bySlug('hamilton')?.tier, 'single');
  assert.equal(places.bySlug('hamilton-township')?.area, 'Northumberland');
  assert.equal(places.bySlug('peterborough')?.tier, 'single');
  assert.equal(places.bySlug('peterborough-county')?.tier, 'upper');
  assert.equal(places.bySlug('waterloo')?.tier, 'lower');
  assert.equal(places.bySlug('waterloo-region')?.tier, 'upper');
  assert.equal(places.bySlug('essex')?.csdType, 'Town');
});

test('names with accents and punctuation', () => {
  assert.equal(places.bySlug('mattice-val-cote')?.name, 'Mattice-Val Côté');
  assert.ok(places.bySlug('burks-falls'));
  assert.ok(places.bySlug('oconnor'));
  assert.ok(places.bySlug('st-charles'));
  assert.equal(places.bySlug('haldimand')?.csdType, 'County');
  assert.equal(places.bySlug('the-nation')?.name, 'The Nation');
});

test('facts from a named source fill in, near sorts and filters', () => {
  const set = createPlaces({
    ajax: { population: 1, lat: 43.85, lng: -79.02 },
    whitby: { lat: 43.88, lng: -78.94 },
    oshawa: { lat: 43.9, lng: -78.85 },
    toronto: { lat: 43.65, lng: -79.38 },
    brock: { lat: 44.2 }, // half a coordinate is dropped
  });
  assert.equal(set.bySlug('ajax')?.population, 1);
  assert.equal(set.bySlug('brock')?.lat, null);
  assert.equal(set.hasFacts('ajax'), true);
  assert.equal(set.hasFacts('whitby'), false);
  const n = set.near(43.86, -79.0, { radiusKm: 30 });
  assert.deepEqual(n.map((x) => x.place.slug), ['ajax', 'whitby', 'oshawa']);
  assert.ok(n[0]!.km < 3);
  assert.deepEqual(set.near(43.86, -79.0, { radiusKm: 30, limit: 1 }).length, 1);
  assert.deepEqual(set.near(43.86, -79.0, { radiusKm: 30, tier: 'single' }).length, 0);
  assert.throws(() => createPlaces({ nowhere: { lat: 1, lng: 1 } }));
});

test('source is recorded', () => {
  assert.match(SOURCE.page, /^https:\/\/www\.ontario\.ca\//);
  assert.match(SOURCE.file, /\.csv$/);
});
