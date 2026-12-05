import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientErrorKind, DOM_GUARD_SCRIPT } from './index.ts';

const origin = 'https://shop.example.test';
test('each report gets its kind; only a crash of the site\'s own code is a crash', () => {
  assert.equal(clientErrorKind({ message: 'TypeError: Failed to fetch' }), 'network');
  assert.equal(clientErrorKind({ message: 'Transition was aborted because of invalid state' }), 'transition');
  assert.equal(clientErrorKind({ message: 'ChunkLoadError: Loading chunk 12 failed.' }), 'stale_build');
  assert.equal(clientErrorKind({ message: "NotFoundError: Failed to execute 'removeChild' on 'Node'" }), 'translation');
  assert.equal(clientErrorKind({ message: 'The object can not be found here.' }), 'translation');
  assert.equal(clientErrorKind({ message: 'Script error.' }), 'foreign');
  assert.equal(clientErrorKind({ message: 'x is undefined', filename: 'chrome-extension://abc/x.js' }), 'foreign');
  assert.equal(clientErrorKind({ message: 'Maximum call stack size exceeded', stack: 'at f (https://other.example.test/a.js:1:2)', origin }), 'foreign');
  assert.equal(clientErrorKind({ message: 'Maximum call stack size exceeded', stack: `at f (${origin}/_next/static/a.js:1:2)`, origin }), 'crash');
  assert.equal(clientErrorKind({ message: "Cannot read properties of undefined (reading 'id')", stack: `at g (${origin}/_next/static/b.js:3:4)`, origin }), 'crash');
});

test('the DOM guard forgives a node that moved, once installed', () => {
  class Node { parentNode: Node | null = null; kids: Node[] = [];
    removeChild(c: Node) { if (c.parentNode !== this) throw new Error('NotFoundError'); this.kids = this.kids.filter((k) => k !== c); c.parentNode = null; return c; }
    insertBefore(n: Node, r: Node | null) { if (r && r.parentNode !== this) throw new Error('NotFoundError'); n.parentNode = this; if (!r) this.kids.push(n); else this.kids.splice(this.kids.indexOf(r), 0, n); return n; } }
  const w: Record<string, unknown> = { Node };
  new Function('window', DOM_GUARD_SCRIPT)(w);
  const a = new Node(), b = new Node(), stray = new Node();
  a.removeChild(stray); a.insertBefore(b, stray);
  assert.equal(a.kids[0], b); assert.equal((w.__almashDomGuard as { rescued: number }).rescued, 2);
  new Function('window', DOM_GUARD_SCRIPT)(w); assert.equal((w.__almashDomGuard as { rescued: number }).rescued, 2);
});
