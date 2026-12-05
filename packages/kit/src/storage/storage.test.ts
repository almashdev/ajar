import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore, putChecked, s3Store, safeKey } from './s3.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
test('keys are plain paths', () => { assert.equal(safeKey('a/b/c.png'), 'a/b/c.png'); for (const k of ['', '/a', 'a/../b', 'a//b', 'a\\b', './a']) assert.throws(() => safeKey(k)); });
test('files are checked against their bytes before they are stored', async () => {
  const s = new MemoryStore();
  assert.deepEqual(await putChecked(s, 'x/a.png', PNG, 'image/png'), { ok: true }); assert.equal((await s.get('x/a.png'))!.contentType, 'image/png');
  assert.equal((await putChecked(s, 'x/b.png', new TextEncoder().encode('<script>alert(1)</script>'), 'image/png')).ok, false);
  assert.equal((await putChecked(s, 'x/c.pdf', PNG, 'application/pdf')).ok, false);
});
test('the S3 adapter signs requests (authorization, x-amz-date) and maps 404 to null', async () => {
  const seen: Array<{ url: string; h: Record<string, string>; m: string }> = [];
  const f = (async (url: string, init: RequestInit) => { seen.push({ url, h: init.headers as Record<string, string>, m: String(init.method) }); return init.method === 'GET' ? new Response('', { status: 404 }) : new Response('', { status: 200 }); }) as unknown as typeof fetch;
  const st = s3Store({ endpoint: 'https://acct.r2.example.test', bucket: 'b', accessKeyId: 'AK', secretAccessKey: 'SK' }, f);
  await st.put('a/b c.png', PNG, 'image/png'); assert.equal(await st.get('a/missing'), null); await st.delete('a/b c.png');
  assert.equal(seen[0]!.url, 'https://acct.r2.example.test/b/a/b%20c.png'); assert.match(seen[0]!.h.authorization!, /^AWS4-HMAC-SHA256 Credential=AK\//); assert.ok(seen[0]!.h['x-amz-date']);
});
