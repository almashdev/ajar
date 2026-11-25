import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPhotoRenders, type RenderDb } from '../../../packages/kit/src/photos/render.ts';

// The pipeline as the tick runs it (kit photos): with no provider nothing is claimed; a render the gate refuses goes
// back for another try and the real photo stays; one that passes is stored under listing/render/.
const png = (w: number, h: number): Uint8Array => { const b = new Uint8Array(3000); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0); b.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return b; };
function fakeDb(): RenderDb & { results: Array<Record<string, unknown>>; claims: number } {
  const o = { results: [] as Array<Record<string, unknown>>, claims: 0, async rpc<T>(fn: string, a: Record<string, unknown> = {}): Promise<T> {
    if (fn === 'photo_render_claim') { o.claims++; return [{ id: 'j1', source_key: 'listing/a/b.png', content_type: 'image/png', tries: 1, prompt: 'p', sensitive: false }] as T; }
    o.results.push(a.p as Record<string, unknown>); return undefined as T;
  } };
  return o;
}
const store = (put: Map<string, Uint8Array>) => ({ async get() { return png(1200, 800); }, async put(k: string, b: Uint8Array) { put.set(k, b); } });
const keyOf = (j: { id: string }, ext: string) => `listing/render/${j.id}.${ext}`;

test('no provider: nothing is claimed, nothing is spent', async () => {
  const db = fakeDb();
  const r = await runPhotoRenders(db, store(new Map()), [], { keyOf });
  assert.equal(db.claims, 0); assert.equal(r.claimed, 0);
});
test('a render too small is refused (another try), a good one is stored as listing/render/<id>', async () => {
  const db = fakeDb(); const put = new Map<string, Uint8Array>();
  await runPhotoRenders(db, store(put), [{ name: 'x', can: () => true, make: async () => ({ ok: true, bytes: png(100, 60), contentType: 'image/png' }) }], { keyOf, minSide: 600 });
  assert.equal(db.results[0]!.refused, true); assert.equal(put.size, 0);
  await runPhotoRenders(db, store(put), [{ name: 'x', can: () => true, make: async () => ({ ok: true, bytes: png(1200, 800), contentType: 'image/png' }) }], { keyOf, minSide: 600 });
  assert.equal(db.results[1]!.ok, true); assert.ok(put.has('listing/render/j1.png'));
});
