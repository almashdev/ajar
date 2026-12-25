import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromOwnPage, turnstileOn } from './own-page.ts';
import { isProd } from './env.ts';

const h = (o: Record<string, string>) => new Headers(o);
test('a form is taken from our own page only', () => {
  assert.equal(fromOwnPage(h({ host: 'ajar.rent', origin: 'https://ajar.rent', 'sec-fetch-site': 'same-origin' })), true);
  assert.equal(fromOwnPage(h({ host: 'ajar.rent', origin: 'https://ajar.rent' })), true, 'an older browser');
  assert.equal(fromOwnPage(h({ host: 'app:3000', 'x-forwarded-host': 'sams.ajar.rent', origin: 'https://sams.ajar.rent' })), true, 'a store on its own host');
  assert.equal(fromOwnPage(h({ host: 'ajar.rent' })), false, 'a program with no origin');
  assert.equal(fromOwnPage(h({ host: 'ajar.rent', origin: 'null' })), false);
  assert.equal(fromOwnPage(h({ host: 'ajar.rent', origin: 'https://ajar.rent.example.test' })), false);
  assert.equal(fromOwnPage(h({ host: 'ajar.rent', origin: 'https://ajar.rent', 'sec-fetch-site': 'cross-site' })), false);
});
test('the robot check needs both keys', () => {
  const env = (o: Record<string, string>) => (k: string) => o[k];
  assert.equal(turnstileOn(env({ TURNSTILE_SECRET: 'a' })), false);
  assert.equal(turnstileOn(env({ TURNSTILE_SECRET: 'a', NEXT_PUBLIC_TURNSTILE_SITE_KEY: 'b' })), true);
});
test('a server that does not say what it is counts as live', () => {
  const was = { a: process.env.APP_ENV, n: process.env.NODE_ENV }, set = (k: string, v: string | undefined) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  for (const [a, n, live] of [['production', 'production', true], ['prodution', 'production', true], [undefined, 'production', true], ['test', 'production', false], ['staging', 'production', false], [undefined, 'test', false]] as const) {
    set('APP_ENV', a); set('NODE_ENV', n); assert.equal(isProd(), live, `${a} ${n}`);
  }
  set('APP_ENV', was.a); set('NODE_ENV', was.n);
});
