import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serverErrorRow } from './server.ts';

test('a server error becomes a row without the query string', () => {
  assert.deepEqual(serverErrorRow(Object.assign(new Error('boom'), { digest: '123' }), { path: '/jobs/1?token=x' }), { kind: 'server', path: '/jobs/1', message: 'boom', digest: '123' });
});
test('not-found and redirect signals are left out', () => {
  assert.equal(serverErrorRow({ message: 'NEXT_NOT_FOUND', digest: 'NEXT_NOT_FOUND' }, { path: '/x' }), null);
  assert.equal(serverErrorRow({ message: 'NEXT_REDIRECT', digest: 'NEXT_REDIRECT;replace;/a;307;' }, { path: '/x' }), null);
});
