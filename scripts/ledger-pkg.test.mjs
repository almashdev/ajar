import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { BEGIN, END, ledgerSql } from './ledger-params.mjs';

// Ajar's books run the package's SQL, not a copy that drifted: the newest migration that carries the package block
// must equal what the package renders today. A package change therefore needs a new migration here.
test('the installed ledger equals the @almash/ledger package', async () => {
  const dir = new URL('../db/migrations/', import.meta.url);
  const file = readdirSync(dir).sort().reverse().find((f) => readFileSync(new URL(f, dir), 'utf8').includes(BEGIN));
  assert.ok(file, 'a migration carries the package block');
  const text = readFileSync(new URL(file, dir), 'utf8');
  const block = text.slice(text.indexOf(BEGIN) + BEGIN.length, text.indexOf(END)).trim();
  const { sql } = await ledgerSql();
  assert.equal(block, sql.trim(), `${file} differs from the package: write a new migration with the rendered SQL`);
});
