import test from 'node:test';
import assert from 'node:assert/strict';
import { inRing, makeIndex, parseCensus, populationOf } from '../../scripts/neighbourhood-facts.mjs';

const square = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
test('a point is inside a ring or not', () => {
  assert.equal(inRing(0.5, 0.5, square), true);
  assert.equal(inRing(1.5, 0.5, square), false);
});
test('population sums the census areas inside and is null when none is', () => {
  const pts = parseCensus('DAUID,DARPLAT,DARPLONG,DAPOP_2021\n1,0.5,0.5,400\n2,0.2,0.2,250\n3,5,5,900\n');
  const q = makeIndex(pts);
  assert.equal(populationOf([square], q), 650);
  assert.equal(populationOf([[[10, 10], [11, 10], [11, 11], [10, 10]]], q), null);
});
test('an unknown census header stops the run', () => {
  assert.throws(() => parseCensus('A,B,C\n1,2,3\n'));
});
