#!/usr/bin/env node
// almash-learn: guides, academy and investor deck content of a business repository (kit learn). Run from the
// repository root with Node's type stripping, as the npm scripts do:
//
//   node --experimental-strip-types --no-warnings packages/kit/bin/learn.mjs <command>
//
//   build       docs/guides/src/*.md -> docs/guides/content/*.json, and docs/releases -> the investor updates file
//   migration   a new numbered content migration when the guides or the academy changed since the last one
//   check       sources parse, generated files and the last content migration are current, the academy and the deck
//               are valid, and every **bold label** of a guide is on a screen (exit 1 on any problem)
//   sql         prints sql/learn.sql.tmpl filled from learn.config.json (the tables migration, written once)
//
// Configuration: learn.config.json at the repository root. The how-to: docs/kit/guides-academy-deck.md (platform repo).
import { check, generate, learnSql, loadConfig, writeMigration } from '../src/learn/build.ts';

const root = process.cwd();
const cmd = process.argv[2];
const c = loadConfig(root);
if (cmd === 'build') {
  const changed = generate(root, c);
  console.log(changed.length ? `learn build: wrote ${changed.join(', ')}` : 'learn build: everything current');
} else if (cmd === 'migration') {
  generate(root, c);
  const name = writeMigration(root, c);
  console.log(name ? `learn migration: wrote ${c.migrations}/${name}` : 'learn migration: the last content migration is current');
} else if (cmd === 'check') {
  const { problems, notices } = await check(root, c);
  for (const n of notices) console.log(`notice: ${n}`);
  if (problems.length) { console.log(problems.join('\n')); console.log(`LEARN CHECK FAILED: ${problems.length} problem(s)`); process.exit(1); }
  console.log('learn check passed');
} else if (cmd === 'sql') {
  process.stdout.write(learnSql(c));
} else {
  console.log('usage: learn.mjs build | migration | check | sql');
  process.exit(2);
}
