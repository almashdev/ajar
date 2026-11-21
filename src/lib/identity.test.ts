import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp, foldIdentity, signupEmailProblem } from './identity.ts';

const H = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
test('NFKC and case fold make look-alike forms one address', () => {
  assert.equal(foldIdentity('ＡＤＡ@Example.TEST'), 'ada@example.test');
  assert.equal(foldIdentity(' Ada@Example.test '), 'ada@example.test');
  assert.equal(foldIdentity(null), '');
});
test('a sign-up address with another script is refused in plain words', () => {
  assert.equal(signupEmailProblem('ada@example.test'), null);
  assert.match(signupEmailProblem('аda@example.test')!, /plain letters/);
});
test('only CF-Connecting-IP is trusted, never X-Forwarded-For', () => {
  assert.equal(clientIp(H({ 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '1.1.1.1' })), '203.0.113.9');
  assert.equal(clientIp(H({ 'x-forwarded-for': '1.1.1.1' })), 'unknown');
  assert.equal(clientIp(H({ 'cf-connecting-ip': '2001:db8::1' })), '2001:db8::1');
  assert.equal(clientIp(H({ 'cf-connecting-ip': '<script>' })), 'unknown');
  assert.equal(clientIp(H({ 'cf-connecting-ip': '999.1.1.1' })), 'unknown');
});
