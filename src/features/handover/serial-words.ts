// A serial number read from a barcode or a QR code: what was read, and what it is for certain. Nothing is looked up or filled in: a code
// that is not a serial number is said to be that, and no make or model is ever guessed from a number.
export interface SerialRead { /** the number to keep, or null when this code is no serial number */ value: string | null; words: string }
export const SERIAL = /^[A-Z0-9][A-Z0-9 ./_-]{2,39}$/; // the same rule as app.serial_clean (0294)
export const SERIAL_FORMATS = ['code_128', 'code_39', 'code_93', 'codabar', 'itf', 'data_matrix', 'qr_code', 'ean_13', 'ean_8', 'upc_a', 'upc_e'];
/** The check digit of an IMEI (3GPP TS 23.003, annex B): the same sum as on a card number. */
export function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) { let n = Number(digits[digits.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
  return sum % 10 === 0;
}
export function readSerial(raw: string, format: string): SerialRead {
  if (/^(ean|upc)_/.test(format)) return { value: null, words: 'This is the product barcode: every item of this model has the same one. Scan the barcode next to S/N, SN or IMEI.' };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw.trim())) return { value: null, words: 'This code holds a link, not a serial number.' };
  const v = raw.replace(/^\s*(?:S\/?N|SERIAL(?: (?:NO\.?|NUMBER))?|IMEI)\s*[:#]\s*/i, '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!SERIAL.test(v)) return { value: null, words: 'This code holds no serial number we can read.' };
  if (/^\d{15}$/.test(v) && luhn(v)) return { value: v, words: `Read: ${v}. 15 digits with the right check digit, like an IMEI, the number of one phone or tablet.` };
  return { value: v, words: `Read: ${v}. Check it against the label.` };
}
/** What a finished or open check says about the number. `same` is null when there is nothing to compare it with. */
export const serialWords = (c: { serial?: string | null; serial_read?: string | null; serial_same?: boolean | null }): string | null =>
  !c.serial ? null : `Serial number ${c.serial}, ${c.serial_read === 'camera' ? 'read by the camera' : 'typed'}.${c.serial_same === true ? ' It is the number we have for this item.' : c.serial_same === false ? ' It is not the number we have for this item. Look at the label again.' : ''}`;
