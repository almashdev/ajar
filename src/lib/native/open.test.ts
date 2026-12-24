import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, openPath } from './open.ts';

test('only a path on this site is opened', () => {
  assert.equal(openPath('/account/requests/1?a=b&c=d'), '/account/requests/1?a=b&c=d');
  for (const bad of [null, '', 'https://evil.test', '//evil.test', '/\\evil.test', '/a"><script>', '/a b', '/api/app-links/open?to=/x']) assert.equal(openPath(bad), null);
  assert.match(openPage('/a?b=1&c=2'), /content="0;url=\/a\?b=1&amp;c=2"/);
});
