import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { zip } from './zip.ts';

test('zip holds each file with its name and checksum', () => {
  const z = Buffer.from(zip([{ name: 'profile.json', data: '{"a":1}' }, { name: 'rentals.json', data: '[]' }]));
  assert.equal(z.readUInt32LE(0), 0x04034b50);
  assert.equal(z.readUInt32LE(14), crc32(Buffer.from('{"a":1}')));
  const end = z.length - 22;
  assert.equal(z.readUInt32LE(end), 0x06054b50);
  assert.equal(z.readUInt16LE(end + 10), 2);
  assert.ok(z.includes(Buffer.from('rentals.json')));
});
