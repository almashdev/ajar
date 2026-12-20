#!/usr/bin/env node
// REQ-053: docs/handoff/old-features.md lists every feature of the earlier build. Each row is Kept (with the current
// path that holds it, in backticks), Dropped (with the reason) or Planned (not ported yet: the BUILD_PLAN release that
// ports it). This check fails when a Kept path does not exist, a Kept row names no path, a Dropped or Planned row gives
// no reason, or a row has another status.
import { existsSync, readFileSync } from 'node:fs';

const file = 'docs/handoff/old-features.md';
if (!existsSync(file)) { console.log(`OLD FEATURES CHECK FAILED: ${file} is missing`); process.exit(1); }
const problems = [];
let kept = 0; let dropped = 0; let planned = 0;
for (const [i, line] of readFileSync(file, 'utf8').split('\n').entries()) {
  if (!line.startsWith('|')) continue;
  const cells = line.split('|').slice(1, -1).map((c) => c.trim());
  if (cells.length < 4 || /^:?-+:?$/.test(cells[0]) || cells[2] === 'Status') continue;
  const [item, , status, proof] = cells;
  const at = `${file}:${i + 1} (${item.replace(/`/g, '')})`;
  if (status === 'Kept') {
    kept++;
    const paths = [...proof.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    if (!paths.length) problems.push(`${at}: a Kept row names the current path in backticks`);
    for (const p of paths) if (!existsSync(p)) problems.push(`${at}: ${p} does not exist`);
  } else if (status === 'Dropped' || status === 'Planned') {
    if (status === 'Dropped') dropped++; else planned++;
    if (!proof) problems.push(`${at}: a ${status} row gives the reason`);
  } else problems.push(`${at}: status is "${status}"; use Kept, Dropped or Planned`);
}
if (problems.length) { console.log(problems.join('\n')); console.log(`OLD FEATURES CHECK FAILED: ${problems.length} problem(s)`); process.exit(1); }
console.log(`old features check passed: ${kept} kept, ${dropped} dropped, ${planned} planned`);
