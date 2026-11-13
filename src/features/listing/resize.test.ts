import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize } from './resize.ts';

test('photos keep their shape and never exceed the longest side', () => {
  assert.deepEqual(fitSize(4000, 3000), { w: 1600, h: 1200 });
  assert.deepEqual(fitSize(3000, 4000), { w: 1200, h: 1600 });
  assert.deepEqual(fitSize(800, 600), { w: 800, h: 600 });
});
