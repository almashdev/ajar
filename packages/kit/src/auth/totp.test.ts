import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptedStep, checkCode, codeAt, matchRecoveryCode, newRecoveryCodes, newSecret, otpauthUri } from './totp.ts';

test('RFC 6238 test vector (SHA-1, secret "12345678901234567890")', () => {
  const secret = 'GEZDGNBV' + 'GY3TQOJQ' + 'GEZDGNBV' + 'GY3TQOJQ';
  assert.equal(codeAt(secret, 59_000), '287082');
  assert.equal(codeAt(secret, 1_111_111_109_000), '081804');
  assert.equal(codeAt(secret, 1_234_567_890_000), '005924');
});

test('codes are accepted one step either side, no more; single use via the accepted step', () => {
  const s = newSecret(); const t = 1_800_000_000_000;
  assert.match(s, /^[A-Z2-7]{32}$/);
  assert.ok(checkCode(s, codeAt(s, t), t)); assert.ok(checkCode(s, codeAt(s, t - 30_000), t)); assert.ok(checkCode(s, ` ${codeAt(s, t + 30_000).slice(0, 3)} ${codeAt(s, t + 30_000).slice(3)} `, t));
  assert.ok(!checkCode(s, codeAt(s, t - 90_000), t)); assert.ok(!checkCode(s, '12345', t)); assert.ok(!checkCode(s, 'abcdef', t));
  assert.equal(acceptedStep(s, codeAt(s, t), t), Math.floor(t / 30_000));
  assert.match(otpauthUri('ABC', 'pat@example.test', 'Almash Hub'), /^otpauth:\/\/totp\/Almash%20Hub%3Apat%40example\.test\?secret=ABC&issuer=Almash%20Hub/);
});

test('recovery codes: shown once, stored hashed, each works once', () => {
  const { codes, hashes } = newRecoveryCodes();
  assert.equal(codes.length, 10); assert.ok(codes.every((c) => /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/.test(c)));
  assert.ok(hashes.every((h) => /^[0-9a-f]{64}$/.test(h)) && !hashes.includes(codes[0]!));
  const i = matchRecoveryCode(codes[3]!.toUpperCase(), hashes); assert.equal(i, 3);
  assert.equal(matchRecoveryCode('nope-nope-nope', hashes), -1);
  hashes.splice(i, 1); assert.equal(matchRecoveryCode(codes[3]!, hashes), -1, 'a used code is gone');
});
