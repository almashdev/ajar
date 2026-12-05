import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gate, imageSize, renderChain, runPhotoRenders, type RenderProvider } from './render.ts';

// a PNG header of w x h, padded to n bytes
const png = (w: number, h: number, n = 4000) => { const b = new Uint8Array(n); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return b; };

test('size from the bytes, and the gate', async () => {
  assert.deepEqual(imageSize(png(1200, 800)), { type: 'image/png', w: 1200, h: 800 });
  assert.deepEqual(await gate(png(1200, 800), { w: 1500, h: 1000 }), { ok: true });
  assert.deepEqual(await gate(png(300, 200), null), { ok: false, reason: 'too_small' });
  assert.deepEqual(await gate(png(1000, 1000), { w: 1600, h: 800 }), { ok: false, reason: 'wrong_shape' });
  assert.deepEqual(await gate(png(1200, 800), null, { check: async () => ({ ok: false, reason: 'changed_the_item' }) }), { ok: false, reason: 'changed_the_item' });
});

test('the chain: a sensitive photo never goes outside; the first provider that answers wins', async () => {
  const outside: RenderProvider = { name: 'outside', can: (r) => r.images.some((i) => !i.sensitive), make: async () => ({ ok: true, bytes: png(1200, 800), contentType: 'image/png' }) };
  assert.equal((await renderChain([outside], { images: [{ bytes: png(10, 10), contentType: 'image/png', sensitive: true }], prompt: 'p', photoId: 'x' })).ok, false);
  const r = await renderChain([{ name: 'down', can: () => true, make: async () => { throw new Error('down'); } }, outside], { images: [{ bytes: png(10, 10), contentType: 'image/png' }], prompt: 'p', photoId: 'x' });
  assert.equal(r.ok && r.provider, 'outside');
});

test('the worker: claims, renders, gates, stores and records; no provider claims nothing', async () => {
  const calls: Array<[string, unknown]> = [];
  const db = { rpc: async <T>(fn: string, a?: Record<string, unknown>) => { calls.push([fn, a]); return (fn === 'photo_render_claim' ? [{ id: 'j1', source_key: 'listing/a.png', content_type: 'image/png', tries: 1, prompt: 'p', sensitive: false }] : null) as T; } };
  const saved: string[] = [];
  const store = { get: async () => png(1500, 1000), put: async (k: string) => { saved.push(k); } };
  assert.deepEqual(await runPhotoRenders(db, store, [], { keyOf: () => 'x' }), { claimed: 0, passed: 0, refused: 0, failed: 0 });
  assert.equal(calls.length, 0);
  const good: RenderProvider = { name: 'fake', can: () => true, make: async () => ({ ok: true, bytes: png(1200, 800), contentType: 'image/png' }) };
  const run = await runPhotoRenders(db, store, [good], { keyOf: (j, ext) => `renders/${j.id}.${ext}` });
  assert.deepEqual(run, { claimed: 1, passed: 1, refused: 0, failed: 0 });
  assert.deepEqual(saved, ['renders/j1.png']);
  assert.equal((calls.at(-1)![1] as { p: { ok: boolean } }).p.ok, true);
});
