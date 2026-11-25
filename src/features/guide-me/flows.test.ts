import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { checkFlows } from '../../../packages/kit/src/guide-me/check.ts';
import type { Flow } from '../../../packages/kit/src/guide-me/engine.ts';

// Guide me step files (0082): whole, only Ajar's roles, people and portals, and every element a step names is on a
// live screen (a data-guide="..." in the code; kit check.ts, as the Almash site's flows.test.ts).
const SRC = join(import.meta.dirname, '..', '..');
const code = (d: string): string => readdirSync(d).map((f) => { const p = join(d, f); return statSync(p).isDirectory() ? code(p) : /\.tsx?$/.test(f) ? readFileSync(p, 'utf8') : ''; }).join('\n');
const flows = readdirSync(join(import.meta.dirname, 'flows')).map((f) => JSON.parse(readFileSync(join(import.meta.dirname, 'flows', f), 'utf8')) as Flow);

test('Guide me step files: whole, and every element they name is on a live screen', () => {
  assert.deepEqual(checkFlows(flows, { who: ['admin', 'support', 'trust_safety', 'finance', 'marketing', 'member'], portals: ['staff', 'account'], code: code(SRC) + code(join(SRC, '..', 'packages', 'kit', 'src', 'bug-report')), bases: { staff: '', account: '' } }), []);
  assert.ok(flows.length >= 5);
});
