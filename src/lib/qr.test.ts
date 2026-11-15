import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qrMatrix, qrSvg } from './qr.ts';

// Decoded with an independent reader while this was written (versions 1 to 6); here the shape is pinned.
test('a label link is a version 3 code with its three finder patterns', () => {
  const m = qrMatrix('https://ajar.rent/u/ABCD2345');
  assert.equal(m.length, 29);
  const at = (x: number, y: number) => m[y]?.[x];
  for (const [x, y] of [[0, 0], [22, 0], [0, 22]] as const) {
    assert.equal(at(x, y), true); assert.equal(at(x + 1, y + 1), false); assert.equal(at(x + 3, y + 3), true);
  }
  assert.equal(at(8, 29 - 8), true, 'the dark module');
});
test('text too long for a label is refused, and the SVG is square', () => {
  assert.throws(() => qrMatrix('x'.repeat(200)));
  assert.match(qrSvg('AJ'), /viewBox="0 0 29 29"/);
});
