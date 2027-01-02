import test from 'node:test';
import assert from 'node:assert/strict';
import { luhn, readSerial, serialWords } from './serial-words.ts';

test('a serial number is kept as it is printed, in capitals, without its label', () => {
  assert.equal(readSerial('c02xk1abjgh5', 'code_128').value, 'C02XK1ABJGH5');
  assert.equal(readSerial('S/N: 4711-22 A', 'qr_code').value, '4711-22 A');
  assert.equal(readSerial('SN4711', 'code_39').value, 'SN4711'); // no colon: it may be part of the number
});
test('a product barcode and a link are no serial number, and it is said', () => {
  assert.deepEqual([readSerial('0885909950805', 'ean_13').value, readSerial('https://example.test/x', 'qr_code').value], [null, null]);
  assert.match(readSerial('0885909950805', 'ean_13').words, /product barcode/);
});
test('an IMEI is named only when its check digit is right', () => {
  assert.ok(luhn('490154203237518'));
  assert.match(readSerial('490154203237518', 'code_128').words, /IMEI/);
  assert.doesNotMatch(readSerial('490154203237517', 'code_128').words, /IMEI/);
});
test('the check says whether the number is the one we have, and nothing when there is none to compare', () => {
  assert.equal(serialWords({ serial: null }), null);
  assert.equal(serialWords({ serial: 'A1B', serial_read: 'camera', serial_same: null }), 'Serial number A1B, read by the camera.');
  assert.match(serialWords({ serial: 'A1B', serial_read: 'typed', serial_same: false })!, /is not the number/);
});
