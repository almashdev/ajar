import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deviceWords } from './device.ts';
import { laterAt } from './dates.ts';

test('a device in plain words, with the names that hide in other names told apart', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
  assert.equal(deviceWords(chrome, false), 'Chrome on Windows');
  assert.equal(deviceWords(`${chrome} Edg/130.0`, false), 'Edge on Windows');
  assert.equal(deviceWords('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1 Version/18.0 Mobile/15E148 Safari/604.1', false), 'Safari on an iPhone');
  assert.equal(deviceWords('Ajar/1.4 CFNetwork/1568 Darwin/24.0', true), 'The Ajar app on an iPhone');
  assert.equal(deviceWords('okhttp/4.12', true), 'The Ajar app on an Android phone');
  assert.equal(deviceWords('', false), 'A browser');
});
test('a later return is read in Toronto time, and nonsense is nothing', () => {
  assert.equal(laterAt('2027-01-08', '18:00'), '2027-01-08T23:00:00.000Z');
  assert.equal(laterAt('2027-07-08', '9:30'), '2027-07-08T13:30:00.000Z');
  for (const [d, t] of [['', '18:00'], ['2027-01-08', '25:00'], ['2027-01-08', 'evening']]) assert.equal(laterAt(d, t), null);
});
