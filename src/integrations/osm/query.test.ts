import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overpassQuery } from './query.ts';

test('the Overpass query asks for rental businesses around the point, with the radius kept in bounds', () => {
  const q = overpassQuery(45.4215, -75.6972, 25_000);
  assert.match(q, /^\[out:json\]/);
  assert.match(q, /nwr\["shop"="rental"\]\(around:25000,45\.42150,-75\.69720\)/);
  assert.match(q, /bicycle_rental\|boat_rental\|car_rental\|ski_rental/);
  assert.match(q, /out center tags 500;$/);
  assert.match(overpassQuery(45, -75, 999_999), /around:50000,/);
  assert.match(overpassQuery(45, -75, 1), /around:500,/);
  assert.throws(() => overpassQuery(Number.NaN, 0, 1000));
});
