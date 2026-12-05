#!/usr/bin/env node
// Turns data/seo/seed-items.tsv into the insert statement a migration carries (usage: node scripts/seo/gen-seed-sql.mjs).
// The TSV stays the editable source; a later batch of items is a new migration made by this script, or the csv importer.
import { readFileSync } from 'node:fs';
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
export function seedRows(tsv) {
  const [head, ...rows] = tsv.trim().split('\n').map((l) => l.split('\t'));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
export function seedSql(tsv) {
  const v = seedRows(tsv).map((r) => {
    const uses = r.uses ? r.uses.split('|') : [], season = r.season ? r.season.split(',') : [];
    const facts = { uses, ...(r.tip ? { tip: r.tip } : {}), ...(season.length ? { season } : {}) };
    return `  (${q(r.slug)}, ${q(r.category)}, ${q(r.name)}, ${Number(r.buy) * 100}, ${r.popular === '1'}, ${q(JSON.stringify(facts))}::jsonb)`;
  });
  return `insert into app.seo_item (slug, category_id, name, buy_cents, popular, facts) values\n${v.join(',\n')};\n`;
}
if (import.meta.url === `file://${process.argv[1]}`) process.stdout.write(seedSql(readFileSync(new URL('../../data/seo/seed-items.tsv', import.meta.url), 'utf8')));
