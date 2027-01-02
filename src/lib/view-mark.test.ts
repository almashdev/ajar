import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookFields } from './view-mark.ts';

const look = { account_id: 'm', staff_id: 's', view: true };
test('a look that ended or could not be checked refuses every call for a member', () => {
  const ended = { account_id: '', staff_id: '', view: true, ended: true };
  for (const p of [{}, { account_id: 'm' }, { account_id: 'own' }, { token_hash: 'x' }]) assert.equal(lookFields(ended, p), null);
  assert.equal(lookFields({ ...ended, staffPage: true }, { account_id: 'm' }), null);
  assert.deepEqual(lookFields({ ...ended, staffPage: true }, { key: 'k' }), { key: 'k' }); // the staff portal goes on working
});
test('a look goes through the read-only gate, acting carries the Admin, nobody else is touched', () => {
  assert.deepEqual(lookFields(look, { q: 1 }), { q: 1, _view_as: 's', _view_account: 'm' });
  assert.deepEqual(lookFields({ ...look, staffPage: true }, { q: 1 }), { q: 1 });
  assert.deepEqual(lookFields({ account_id: 'm', staff_id: 's' }, { account_id: 'm' }), { account_id: 'm', _act_as: 's' });
  assert.deepEqual(lookFields({ account_id: 'm', staff_id: 's' }, { account_id: 'o' }), { account_id: 'o' });
  assert.deepEqual(lookFields(null, { a: 1 }), { a: 1 });
});
