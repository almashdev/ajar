import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settle, settled } from './settle.ts';

test('a failed read gives its fallback and the others still load', async () => {
  const err = console.error; console.error = () => undefined;
  try {
    const [a, b] = await Promise.all([settle(Promise.resolve(1), 0), settle(Promise.reject(new Error('db down')), 0)]);
    assert.deepEqual([a, b], [1, 0]);
    assert.deepEqual(await settled(Promise.reject(new Error('x'))), { ok: false, value: null });
    assert.deepEqual(await settled(Promise.resolve('y')), { ok: true, value: 'y' });
  } finally { console.error = err; }
});
