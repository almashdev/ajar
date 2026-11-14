import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STALE_BUILD, recoveryFor, reloadIfStale } from './recover.ts';

test('a page of an older deploy or a server render that failed reloads once a minute at most', () => {
  assert.equal(recoveryFor({ message: 'Server Action "abc" was not found on the server.' }, 0, 100_000), 'reload');
  assert.equal(recoveryFor({ message: 'ChunkLoadError: Loading chunk 12 failed.' }, 0, 100_000), 'reload');
  assert.equal(recoveryFor({ message: 'Minified React error #441' }, 0, 100_000), 'reload');
  assert.equal(recoveryFor({ message: 'Failed to find Server Action "x"' }, 90_000, 100_000), 'none');
  assert.equal(recoveryFor({ message: 'Cannot read properties of undefined' }, 0, 100_000), 'none');
});
test('outside the browser nothing reloads', () => {
  assert.ok(STALE_BUILD.test('UnrecognizedActionError'));
  assert.equal(reloadIfStale(new Error('Failed to find Server Action "x"')), false);
});
