import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, passwordProblem } from './password.ts';

test('a password verifies against its own hash only', async () => {
  const h = await hashPassword('correct horse battery');
  assert.match(h, /^scrypt\$16384\$/);
  assert.equal(await verifyPassword('correct horse battery', h), true);
  assert.equal(await verifyPassword('wrong horse battery', h), false);
  assert.equal(await verifyPassword('x', null), false);
  assert.notEqual(h, await hashPassword('correct horse battery'));
});
test('weak passwords are named in plain words', () => {
  assert.match(passwordProblem('short')!, /at least 10/); assert.match(passwordProblem('aaaaaaaaaaaa')!, /harder to guess/); assert.equal(passwordProblem('a long enough phrase'), null);
});
