import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heatLine } from './heat.ts';

test('the heat of a lead reads as one line, and a lead that is over says nothing', () => {
  assert.equal(heatLine({ score: 65, level: 'hot', why: ['just came in', 'called us'] }), 'Hot: just came in, called us');
  assert.equal(heatLine({ score: 5, level: 'cool', why: ['left a phone number'] }), 'Can wait: left a phone number');
  assert.equal(heatLine({ score: 0, level: 'cool', why: [] }), '');
});
