import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lensSkip } from '@almash/kit/lens/model';
import { LENS_SKIP } from './lens-skip.ts';

// REQ-112: Lens never records a page opened by a private link. Every page under src/app with a [token] or [code] part must be on
// the skip list, so a new link page fails here until it is added.
const APP = new URL("../app", import.meta.url);
const open = (readdirSync(APP, { recursive: true }) as string[]).filter((f) => /(^|\/)page\.tsx$/.test(f) && /\[(\.\.\.)?\w*(token|code)\w*\]/.test(f))
  .map((f) => `/${f.split("/").slice(0, -1).filter((s) => !s.startsWith("(")).map((s) => (s.startsWith("[") ? "x1" : s)).join("/")}`);

test('no private link page can be recorded', () => {
  assert.ok(open.length > 2);
  assert.deepEqual(open.filter((p) => !lensSkip(p, LENS_SKIP)), []);
});
