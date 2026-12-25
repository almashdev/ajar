import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { smallPhoto } from './small-photo.ts';

test('a listing photo becomes a small square JPEG a widget can hold; a file that is no picture stays as it was', async () => {
  const noise = Buffer.from(Uint8Array.from({ length: 1600 * 1200 * 3 }, (_, i) => (i * 7919) % 251));
  const out = await smallPhoto('a', await sharp(noise, { raw: { width: 1600, height: 1200, channels: 3 } }).jpeg().toBuffer());
  const m = await sharp(out!).metadata();
  assert.deepEqual([m.format, m.width, m.height], ['jpeg', 256, 256]);
  assert.ok(out!.length < 30_000, `${out!.length} bytes`);
  assert.equal(await smallPhoto('b', Buffer.from('not a picture')), null);
});
