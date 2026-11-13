#!/usr/bin/env node
// Release notes from the change records (ported in purpose from the source platform's gen-release-notes and
// check-release-notes). Each release note (docs/releases/rN.md) carries a "## Change records" section listing the
// records in docs/changes/ that belong to it; this script writes that section and checks the set is whole:
//   node scripts/release-notes.mjs r2 0015 0019     writes or refreshes the section of docs/releases/r2.md for migrations 0015 to 0019
//   node scripts/release-notes.mjs --check          every migration has a change record, every record is listed in one release note
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CH = join(ROOT, 'docs', 'changes'), REL = join(ROOT, 'docs', 'releases'), MIG = join(ROOT, 'db', 'migrations');
/** The migration numbers a change record covers: 0007_x.md is 7; 0001_0006_x.md is 1 to 6. */
export function covers(file) {
  const m = /^(\d{4})(?:_(\d{4}))?_/.exec(file);
  if (!m) return [];
  const a = Number(m[1]), b = Number(m[2] ?? m[1]);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}
export const titleOf = (text) => (/^#\s+(.+)$/m.exec(text)?.[1] ?? '').trim();
export function section(records) {
  return `## Change records\n\n${records.map((r) => `- \`docs/changes/${r.file}\`: ${r.title.replace(/^\d{4}(_\d{4})?_[a-z0-9_]+:\s*/, '')}`).join('\n')}\n`;
}
const records = () => readdirSync(CH).filter((f) => f.endsWith('.md')).sort().map((file) => ({ file, title: titleOf(readFileSync(join(CH, file), 'utf8')), nums: covers(file) }));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const recs = records();
  if (process.argv.includes('--check')) {
    const problems = [];
    const have = new Set(recs.flatMap((r) => r.nums));
    for (const f of readdirSync(MIG).filter((x) => /^\d{4}_.*\.sql$/.test(x))) if (!have.has(Number(f.slice(0, 4)))) problems.push(`${f}: no change record in docs/changes/`);
    const notes = readdirSync(REL).filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(REL, f), 'utf8')).join('\n');
    for (const r of recs) { if (!r.title) problems.push(`${r.file}: no title line`); if (!notes.includes(`docs/changes/${r.file}`)) problems.push(`${r.file}: not listed in a release note (run node scripts/release-notes.mjs rN FROM TO)`); }
    if (problems.length) { console.log(problems.join('\n')); console.log(`RELEASE NOTES CHECK FAILED: ${problems.length}`); process.exit(1); }
    console.log(`release notes ok: ${recs.length} change records, every migration covered`);
  } else {
    const [rel, from, to] = process.argv.slice(2);
    if (!/^r\d+[a-z]?$/.test(rel ?? '') || !/^\d{4}$/.test(from ?? '') || !/^\d{4}$/.test(to ?? '')) { console.error('usage: release-notes.mjs rN FROM TO   or   --check'); process.exit(2); }
    const mine = recs.filter((r) => r.nums.some((n) => n >= Number(from) && n <= Number(to)));
    const file = join(REL, `${rel}.md`);
    const old = existsSync(file) ? readFileSync(file, 'utf8') : `# ${rel.toUpperCase()}\n`;
    const body = old.replace(/\n## Change records\n[\s\S]*?(?=\n## |$)/, '').trimEnd();
    writeFileSync(file, `${body}\n\n${section(mine)}`);
    console.log(`${rel}: ${mine.length} change records listed`);
  }
}
