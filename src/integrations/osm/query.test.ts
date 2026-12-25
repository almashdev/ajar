import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overpassError, overpassQuery, plainSites } from './query.ts';

test('the Overpass query asks for rental businesses in one box around the point, with the radius kept in bounds', () => {
  const q = overpassQuery(45.4215, -75.6972, 25_000);
  assert.match(q, /^\[out:json\]\[timeout:35\]\[bbox:45\.1969,-76\.0172,45\.6461,-75\.3772\];/);
  assert.match(q, /nwr\["shop"="rental"\];/);
  assert.match(q, /bicycle_rental\|boat_rental\|car_rental\|ski_rental/);
  assert.match(q, /out center tags 500;$/);
  assert.equal(overpassQuery(45, -75, 999_999), overpassQuery(45, -75, 50_000));
  assert.equal(overpassQuery(45, -75, 1), overpassQuery(45, -75, 500));
  assert.throws(() => overpassQuery(Number.NaN, 0, 1000));
});

test('an error page becomes one short line', () => {
  assert.equal(overpassError('<?xml version="1.0"?><html><head><title>OSM3S</title></head><body><p><strong>Error</strong>: runtime error: open64: 0 Success /osm3s_osm_base Dispatcher_Client::request_read_and_idx::timeout. The server is probably too busy.</p></body></html>'),
    'runtime error: open64: 0 Success /osm3s_osm_base Dispatcher_Client::request_read_and_idx::timeout'.slice(0, 90));
  assert.equal(overpassError(''), 'not JSON');
});

test('a website that hides another host is left out of the answer, the business stays', () => {
  const at = (tags: Record<string, string>) => (plainSites([{ type: 'node', id: 1, tags }])[0] as { tags: Record<string, string> }).tags;
  assert.deepEqual(at({ name: 'Pine', website: 'https://pine.example.test:x@evil.example.test/' }), { name: 'Pine' });
  assert.deepEqual(at({ name: 'Pine', 'contact:website': 'https://pine.example.test@evil.example.test/' }), { name: 'Pine' });
  assert.deepEqual(at({ name: 'Pine', website: 'https://pine.example.test/a' }), { name: 'Pine', website: 'https://pine.example.test/a' });
  assert.deepEqual(plainSites([null, { id: 2 }]), [null, { id: 2 }]);
});
