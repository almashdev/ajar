import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annotate } from './owner-steps.mjs';
import { covers, section, titleOf } from './release-notes.mjs';

test('owner steps: one warning naming every open step, a notice when none is open', () => {
  const a = annotate([{ key: 'dns', feature: 'Point the domain', step: 'Cloudflare, DNS' }, { key: 'ses', feature: 'Email', step: 'Verify the domain' }]);
  assert.equal(a.level, 'warning');
  assert.ok(a.line.startsWith('::warning title=owner steps (2 waiting)::- Point the domain: Cloudflare, DNS%0A- Email'));
  assert.ok(a.summary.includes('## Waiting on an owner step (2)'));
  assert.equal(annotate([]).level, 'notice');
});
test('release notes: a change record covers its migration numbers and is listed by its title', () => {
  assert.deepEqual(covers('0007_settings_catalogue.md'), [7]);
  assert.deepEqual(covers('0001_0006_platform.md'), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(covers('notes.md'), []);
  assert.equal(titleOf('# 0014_kit_grants_upgrade: kit grants\n\ntext'), '0014_kit_grants_upgrade: kit grants');
  assert.equal(section([{ file: '0014_kit_grants_upgrade.md', title: '0014_kit_grants_upgrade: kit grants' }]), '## Change records\n\n- `docs/changes/0014_kit_grants_upgrade.md`: kit grants\n');
});

// BIMI: the mark mailbox providers show beside Ajar's email must stay an SVG Tiny PS file (the profile they accept).
import { readFileSync as readBimi } from 'node:fs';
import { test as bimiTest } from 'node:test';
import bimiAssert from 'node:assert/strict';
bimiTest('the BIMI mark is SVG Tiny PS: square, titled, self-contained, small', () => {
  const svg = readBimi(new URL('../public/brand/ajar-bimi.svg', import.meta.url), 'utf8');
  bimiAssert.match(svg, /baseProfile="tiny-ps"/); bimiAssert.match(svg, /version="1\.2"/); bimiAssert.match(svg, /<title>Ajar<\/title>/);
  bimiAssert.match(svg, /viewBox="0 0 64 64"/);
  bimiAssert.ok(!/<script|<image|href=|<foreignObject|<animate|\sx="|\sy="/.test(svg), 'nothing a mailbox provider refuses');
  bimiAssert.ok(Buffer.byteLength(svg) < 32 * 1024);
});
