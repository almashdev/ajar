import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCountries, parseAdmin1, parsePlaces, regionRows, parseWorkLine, parseAuthorLine, parseRatingLine, parseWikidata } from './parse.mjs';

const admin1 = parseAdmin1('CA.08\tOntario\tOntario\t6093943\nCA.10\tQuebec\tQuebec\t6115047\nFR.A8\tÎle-de-France\tIle-de-France\t3012874\nbad line');
test('admin1 and countries parse', () => {
  assert.equal(admin1.size, 3);
  assert.deepEqual(parseCountries('#c\nCA\tCAN\t124\tCA\tCanada\tOttawa\nFR\tFRA\t250\tFR\tFrance\tParis\nxx').map((c) => c.name), ['Canada', 'France']);
});
const row = (id, name, cls, code, adm, pop) => [id, name, name, '', '43.65', '-79.38', cls, code, 'CA', '', adm, '', '', '', pop].join('\t');
test('places keep populated places only and name neighbourhoods', () => {
  const t = [row(1, 'Toronto', 'P', 'PPLA', '08', 2731571), row(2, 'The Annex', 'P', 'PPLX', '08', 0), row(3, 'Lake Ontario', 'H', 'LK', '08', 0), row(4, 'Nowhere', 'P', 'PPL', '99', 5), row(5, 'Annex', 'P', 'PPLX', '08', 0), row(6, 'Annex', 'P', 'PPLX', '08', 0)].join('\n');
  const p = parsePlaces(t, admin1);
  assert.deepEqual(p.map((x) => [x.name, x.feature, x.admin1]), [['Toronto', 'city', 'ON'], ['The Annex', 'neighbourhood', 'ON'], ['Annex', 'neighbourhood', 'ON'], ['Annex', 'neighbourhood', 'ON']]);
  assert.deepEqual(p.map((x) => x.slug), ['ca-on-toronto', 'ca-on-the-annex', 'ca-on-annex', 'ca-on-annex-6']);
});
test('regions: Canada gets letters, others the GeoNames code', () => {
  assert.deepEqual(regionRows(admin1).map((r) => `${r.country}-${r.admin1}`), ['CA-ON', 'CA-QC', 'FR-A8']);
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
