import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, money } from './api.ts';

type Seen = { url: string; method: string; headers: Record<string, string>; body?: string };
const fake = (status: number, payload: unknown, seen: Seen[]) => async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => { seen.push({ url, ...init }); return { status, json: async () => payload }; };

test('a signed-in call carries the bearer token and the build, never a cookie', async () => {
  const seen: Seen[] = [];
  const api = createApi('https://ajar.rent/api/m/v1', 3, async () => 'T'.repeat(43), fake(200, { ok: true, data: { unread: 2 } }, seen));
  const r = await api.me();
  assert.deepEqual(r, { ok: true, data: { unread: 2 } });
  assert.equal(seen[0]!.url, 'https://ajar.rent/api/m/v1/me');
  assert.equal(seen[0]!.headers.authorization, `Bearer ${'T'.repeat(43)}`);
  assert.equal(seen[0]!.headers['x-ajar-build'], '3');
  assert.equal(seen[0]!.headers.cookie, undefined);
});

test('ids and queries are encoded, empty filters left out', async () => {
  const seen: Seen[] = [];
  const api = createApi('https://x.test', 1, async () => null, fake(200, { ok: true, data: {} }, seen));
  await api.listing('../me');
  await api.search({ q: 'tent & stove', category: '', lat: null });
  assert.equal(seen[0]!.url, 'https://x.test/listings/..%2Fme');
  assert.equal(seen[1]!.url, 'https://x.test/search?q=tent%20%26%20stove');
  assert.equal(seen[1]!.headers.authorization, undefined);
});

test('offline and odd answers become plain words', async () => {
  const api = createApi('https://x.test', 1, async () => null, async () => { throw new Error('net'); });
  assert.deepEqual(await api.meta(), { ok: false, code: 'offline', error: 'No connection. Check your signal and try again.' });
  const api2 = createApi('https://x.test', 1, async () => null, fake(502, '<html>', []));
  assert.equal((await api2.meta()).ok, false);
});

test('money reads like the site', () => { assert.equal(money(123456), '$1,234.56'); });
