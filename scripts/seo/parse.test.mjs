import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePlaceLine, parseWorkLine, parseAuthorLine, parseRatingLine, parseWikidata } from './parse.mjs';

test('a world-places line becomes a place row and a bad line is skipped', () => {
  assert.deepEqual(parsePlaceLine('canada-ontario-toronto\tCA\t08\tcity\tToronto\t43.65333\t-79.38389\t2794356\t6167865'), { slug: 'canada-ontario-toronto', country: 'CA', admin1: '08', feature: 'city', name: 'Toronto', lat: 43.65333, lng: -79.38389, population: 2794356, geonameId: 6167865 });
  assert.deepEqual(parsePlaceLine('canada\tCA\t\tcountry\tCanada\t\t\t41651653\t6251999'), { slug: 'canada', country: 'CA', admin1: null, feature: 'country', name: 'Canada', lat: null, lng: null, population: 41651653, geonameId: 6251999 });
  assert.equal(parsePlaceLine('Bad Slug\tCA\t08\tcity\tX\t1\t2\t3\t4'), null);
  assert.equal(parsePlaceLine('x-y\tCA\t08\tstreet\tX\t1\t2\t3\t4'), null);
  assert.equal(parsePlaceLine('x-y\tCA\t08\tcity\tX\t95\t2\t3\t4'), null);
  assert.equal(parsePlaceLine('short'), null);
});
const work = (o) => ['/type/work', '/works/OL262758W', '1', '2020-01-01', JSON.stringify(o)].join('\t');
test('a work line becomes a book row with real facts only', () => {
  const b = parseWorkLine(work({ title: 'The Hobbit', authors: [{ author: { key: '/authors/OL26320A' } }], first_publish_date: 'September 21, 1937', subjects: ['Fantasy', 'Dragons'] }), { authors: new Map([['/authors/OL26320A', 'J. R. R. Tolkien']]) });
  assert.equal(b.slug, 'the-hobbit-ol262758w'); assert.deepEqual(b.facts, { author: 'J. R. R. Tolkien', first_published: 1937, subjects: ['Fantasy', 'Dragons'], open_library_id: 'OL262758W' });
  assert.equal(parseWorkLine(work({ title: 'x' })), null);
  assert.equal(parseWorkLine(work({ title: 'Quiet Book' }), { minRatings: 3, ratings: new Map([['OL262758W', 2]]) }), null);
  assert.equal(parseWorkLine('/type/edition\t/books/OL1M\t1\t2020\t{}'), null);
});
test('author, rating and wikidata lines', () => {
  assert.deepEqual(parseAuthorLine(['/type/author', '/authors/OL1A', '1', 'x', '{"name":"Ann Writer"}'].join('\t')), ['/authors/OL1A', 'Ann Writer']);
  assert.equal(parseRatingLine('/works/OL5W\t/books/OL1M\t5\t2020-01-01'), 'OL5W');
  const m = parseWikidata({ results: { bindings: [{ item: { value: 'http://www.wikidata.org/entity/Q42' }, itemLabel: { value: 'Alpha 7' }, mfrLabel: { value: 'Sony' }, date: { value: '2013-10-16T00:00:00Z' } }, { item: { value: 'http://www.wikidata.org/entity/Q43' }, itemLabel: { value: 'Q43' } }] } }, 'cameras-electronics');
  assert.equal(m.length, 1); assert.deepEqual([m[0].slug, m[0].brand, m[0].facts.released], ['alpha-7-q42', 'Sony', 2013]);
});
test('taxonomy leaves map by longest prefix and class pick needs an exact label and a subclass claim', async () => {
  const { parseTaxonomy, pickClass } = await import('./parse.mjs');
  const text = '1 - Hardware\n2 - Hardware > Tools\n3 - Hardware > Tools > Drills\n4 - Hardware > Tools > Saws\n5 - Sporting Goods\n6 - Sporting Goods > Exercise & Fitness\n7 - Sporting Goods > Exercise & Fitness > Treadmills\n8 - Food > Candy\n9 - Hardware > Tools > Saws';
  const out = parseTaxonomy(text, '# c\nHardware > Tools\ttools\nSporting Goods\tsports\nSporting Goods > Exercise & Fitness\tfitness-wellness');
  assert.deepEqual(out.map((r) => [r.slug, r.category, r.facts.group]), [['drills', 'tools', 'Hardware > Tools'], ['saws', 'tools', 'Hardware > Tools'], ['treadmills', 'fitness-wellness', 'Sporting Goods > Exercise & Fitness']]);
  const search = { search: [{ id: 'Q1', label: 'Tent Show' }, { id: 'Q2', label: 'tent' }] };
  const ents = { entities: { Q1: { labels: { en: { value: 'Tent Show' } }, claims: { P279: [{}] } }, Q2: { labels: { en: { value: 'tent' } }, claims: { P279: [{}] } } } };
  assert.deepEqual(pickClass('Tent', search, ents), { id: 'Q2', label: 'tent' });
  assert.equal(pickClass('tent', search, { entities: { Q2: { labels: { en: { value: 'tent' } }, claims: { P31: [{}] } } } }), null);
});
test('wikidata labels the table would refuse or that are not English are skipped', () => {
  const b = (id, l) => ({ item: { value: `http://www.wikidata.org/entity/${id}` }, itemLabel: { value: l } });
  const out = parseWikidata({ results: { bindings: [b('Q1', '坏'), b('Q2', 'A'), b('Q3', 'Drill 9'), b('Q4', '电钻')] } }, 'tools');
  assert.deepEqual(out.map((r) => r.name), ['Drill 9']);
});
test('the Shopify taxonomy file holds only rentable things with valid slugs, known categories and a licence line in the build script', async () => {
  const { gunzipSync } = await import('node:zlib');
  const { readFileSync } = await import('node:fs');
  const rows = gunzipSync(readFileSync(new URL('../../data/seo/shopify-rentable.tsv.gz', import.meta.url))).toString().trim().split('\n').slice(1).map((l) => l.split('\t'));
  assert.ok(rows.length > 3000, `${rows.length} rows`);
  const cats = new Set(['tools', 'cameras-electronics', 'party-events', 'outdoor-camping', 'sports', 'music-gear', 'home-garden', 'baby-kids', 'equipment-hire', 'vehicles-trailers', 'boats-watercraft', 'adventure-sports', 'books-media', 'games-toys', 'kitchen-appliances', 'furniture-decor', 'fashion-costumes', 'fitness-wellness']);
  assert.equal(new Set(rows.map((r) => r[0])).size, rows.length, 'slugs are unique');
  for (const r of rows) { assert.match(r[0], /^[a-z0-9][a-z0-9-]{1,119}$/); assert.ok(cats.has(r[1]), r[1]); assert.ok(r[2].length >= 2 && r[2].length <= 200); }
  assert.ok(!rows.some((r) => /\b(knif|replacement|filters?|refills?)\b/i.test(r[2])), 'no broken plurals, parts or consumables');
  assert.match(readFileSync(new URL('./build-shopify.mjs', import.meta.url), 'utf8'), /MIT licence/);
});
test('wikidata subclasses become type rows with rank, parent and other names, and codes, duplicates and taken slugs are handled', async () => {
  const { parseWikidataTypes } = await import('./parse.mjs');
  const b = (id, l, sl, parent, alts) => ({ item: { value: `http://www.wikidata.org/entity/${id}` }, itemLabel: { value: l }, sl: { value: String(sl) }, ...(parent ? { parent: { value: parent } } : {}), ...(alts ? { alts: { value: alts } } : {}) });
  const out = parseWikidataTypes({ results: { bindings: [b('Q1', 'Hammer drill', 40, 'drill', 'rotary hammer|Hammer drill|percussion drill'), b('Q2', 'Q12345', 9), b('Q3', 'EV', 12), b('Q4', 'Cordless drill', 25, 'drill'), b('Q5', 'Cordless drill', 3), b('Q6', 'Pillar drill', 18)] } }, 'tools', new Set(['pillar-drill']));
  assert.deepEqual(out.map((r) => r.slug), ['hammer-drill', 'cordless-drill', 'cordless-drill-q5', 'pillar-drill-q6']);
  assert.deepEqual([out[0].rank, out[0].facts.group, out[0].facts.also_called], [40, 'drill', ['rotary hammer', 'percussion drill']]);
  assert.equal(out[0].facts.wikidata_id, 'Q1');
});

test('names the taxonomy loader cut wrongly are repaired, and right ones are left alone', async () => {
  const { cleanName } = await import('./clean-name.mjs');
  for (const [a, b] of [['Golf Sho', 'Golf Shoe'], ['Touring Cano', 'Touring Canoe'], ['Camping Stof', 'Camping Stove'], ['City Buse', 'City Bus'], ['Fishing Maps & Chart', 'Fishing Maps & Charts'], ['Scrims, Skirts & Facade', 'Scrims, Skirts & Facades'], ['Bowling Towels & Shammy', 'Bowling Towels & Shammies'],
    ['DVD & VCR Combo Player', 'DVD & VCR Combo Player'], ['Masonry & Tile Saw', 'Masonry & Tile Saw'], ['Air Compressor', 'Air Compressor'], ['Live Insects & Larvae', 'Live Insects & Larvae']]) assert.equal(cleanName(a), b);
});
