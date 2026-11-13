import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowLines, scopeMatcher } from './crawl-scope.ts';

test('patterns: * is one segment, ** is the rest', () => {
  const out = scopeMatcher(['/t/**', '/items/*/*/*/*', '/places/*']);
  assert.equal(out('/t/anything/deep'), true); assert.equal(out('/items/a/b/c/d'), true); assert.equal(out('/items/a/b/c'), false);
  assert.equal(out('/places/toronto'), true); assert.equal(out('/places'), false); assert.equal(out('/'), false); assert.equal(out('/items/a/b/c/d/'), true);
});
test('allow lines are exact and sorted; odd paths are dropped', () => {
  assert.deepEqual(allowLines(['/services/b', '/services/a', '/bad path', '/x?y=1']), ['/services/a$', '/services/b$']);
});
