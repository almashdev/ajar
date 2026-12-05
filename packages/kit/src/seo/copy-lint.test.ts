import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintSource, negativeHits, stripComments } from './copy-lint.ts';

test('the negative phrases are found, the positive ones pass', () => {
  for (const bad of ['This item is not available.', 'We don\u2019t have that size.', 'We do not offer leases.', 'No cars match this right now.', 'Sold out this week.', 'The catalog has no Kia models yet.']) assert.ok(negativeHits(bad).length > 0, bad);
  for (const good of ['Request this exact item and we look for one for your dates.', 'Similar items ready to order now.', 'No payment until we confirm.', 'We are not affiliated with the marketplaces.']) assert.equal(negativeHits(good).length, 0, good);
});

test('comments are skipped, text is not', () => {
  const src = "// we do not offer this\nconst a = 'x'; /* not available */\nconst b = `We do not offer it`;\n{/* sold out */}";
  assert.deepEqual(lintSource(src).map((h) => h.line), [3]);
  assert.equal(stripComments('url: "https://example.test/x"').includes('https://example.test/x'), true);
  assert.equal(lintSource("-- we do not offer\nselect 'fine';", true).length, 0);
});
