import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, listingRows, parseCsv, titleFromFile, toCsv } from './csv.ts';

test('quotes, doubled quotes, line breaks and pasted tabs are read', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\r\n'), [['a', 'b'], ['x, y', 'say "hi"\nthere']]);
  assert.deepEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a;b;c\n1,5;2;3'), [['a', 'b', 'c'], ['1,5', '2', '3']]);
});
test('a cell that a spreadsheet would run stays text, a negative number stays a number', () => {
  assert.equal(csvCell('=1+1'), "'=1+1"); assert.equal(csvCell('-12.50'), '-12.50'); assert.equal(csvCell('-cmd'), "'-cmd");
  assert.equal(toCsv([['a', 'b,c']]), 'a,"b,c"\r\n');
});
test('listing rows: any column order, other names, unknown columns said, prices cleaned', () => {
  const r = listingRows('Quantity,Name,Price per day (CAD),Colour\n3,Drill,"$1,012.50",red\n', 100);
  assert.deepEqual(r.rows, [{ units: '3', title: 'Drill', price_day: '1012.50' }]);
  assert.deepEqual(r.unknown, ['Colour']);
  assert.equal(listingRows('title;price\nDrill;12,50', 100).rows[0]?.price_day, '12.50'); // the cents, not 1,250 (platform REQ-120)
});
test('listing rows: no title column, no rows and too many rows each say so', () => {
  assert.match(listingRows('price\n5', 100).error ?? '', /title/);
  assert.match(listingRows('title', 100).error ?? '', /one line per item/);
  assert.match(listingRows('title\na\nb\nc', 2).error ?? '', /up to 2/);
});
test('a title from a file name, never from a camera number', () => {
  assert.equal(titleFromFile('cordless-drill_2.jpg'), 'Cordless drill');
  for (const n of ['IMG_4821.jpg', 'DSC00012.JPG', 'PXL_20260101_101010.jpg', 'photo.png']) assert.equal(titleFromFile(n), '');
});
