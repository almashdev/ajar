import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetName, xlsx } from './xlsx.ts';

test('a workbook is a zip with one sheet per table, numbers as numbers and text escaped', () => {
  const b = Buffer.from(xlsx([{ name: 'Sales', rows: [['Month', 'Total'], ['2026-11', 1234.5], ['<b>&', '=1+1']] }, { name: 'Sales', rows: [] }]));
  assert.equal(b.readUInt32LE(0), 0x04034b50);
  const t = b.toString('utf8');
  assert.match(t, /<c r="B2"><v>1234\.5<\/v><\/c>/);
  assert.match(t, /&lt;b&gt;&amp;/);
  assert.match(t, /t="inlineStr"><is><t xml:space="preserve">=1\+1</);
  assert.match(t, /sheet name="Sales 2"/);
});
test('sheet names follow the spreadsheet rules', () => {
  const used = new Set<string>();
  assert.equal(sheetName('a/b:c', used), 'a b c');
  assert.equal(sheetName('x'.repeat(40), used).length, 31);
});
