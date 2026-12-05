import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { cmsSignedData, iconPng, issuerAndSerial, passJson, readTlv, signedAttrs, tlv, type PassFacts } from './pkpass.ts';
import { buildPass, walletReady } from './build.ts';

const facts: PassFacts = { serial: 'TR-1042', organization: 'Example Co', description: 'Project TR-1042', primary: { label: 'PROJECT', value: 'Token launch' },
  secondary: [{ key: 'start', label: 'START', value: '2026-11-05T15:00:00.000Z', date: true }], back: [{ key: 'manage', label: 'Your project', value: 'https://example.test/account/projects/TR-1042' }] };

// a fake certificate: SEQ { SEQ { [0] { INT 2 }, INT 0x2a, SEQ { NULL }, SEQ issuer } }
const issuer = tlv(0x30, tlv(0x31, tlv(0x30, tlv(0x06, new Uint8Array([85, 4, 3])), tlv(0x0c, new TextEncoder().encode('WWDR')))));
const cert = tlv(0x30, tlv(0x30, tlv(0xa0, tlv(0x02, new Uint8Array([2]))), tlv(0x02, new Uint8Array([42])), tlv(0x30, new Uint8Array([5, 0])), issuer));
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
const asPem = (label: string, u: Uint8Array) => `-----BEGIN ${label}-----\n${b64(u)}\n-----END ${label}-----`;

test('the pass carries the serial, the big line, the dated field and the back', () => {
  const p = passJson(facts, { passTypeId: 'pass.test.example', teamId: 'ABCDE12345' }) as { serialNumber: string; barcodes: Array<{ message: string }>; generic: Record<string, Array<Record<string, string>>> };
  assert.equal(p.serialNumber, 'TR-1042');
  assert.equal(p.barcodes[0]!.message, 'TR-1042');
  assert.equal(p.generic.primaryFields![0]!.value, 'Token launch');
  assert.equal(p.generic.secondaryFields![0]!.dateStyle, 'PKDateStyleMedium');
  assert.equal(p.generic.backFields![0]!.value, 'https://example.test/account/projects/TR-1042');
});
test('the icon is a PNG of the asked size', () => {
  const png = iconPng(29);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal((png[16]! << 24) | (png[17]! << 16) | (png[18]! << 8) | png[19]!, 29);
});
test('a certificate gives its issuer and serial; the CMS wraps signer, chain and signature', () => {
  const ias = issuerAndSerial(cert);
  assert.ok(Buffer.from(ias).includes(Buffer.from([2, 1, 42])));
  assert.equal(signedAttrs(new Uint8Array(32), new Date('2026-11-01T00:00:00Z'))[0], 0x31);
  const cms = cmsSignedData({ signerCert: cert, chain: [cert], digest: new Uint8Array(32), at: new Date('2026-11-01T00:00:00Z'), signature: new Uint8Array(256) });
  assert.equal(cms[0], 0x30);
  assert.equal(readTlv(cms, 0).end, cms.length);
});
test('no pass without all five setup values; with them a signed zip with every file in the manifest', async () => {
  assert.equal(walletReady({ cert: 'x' }), false);
  await assert.rejects(buildPass({}, facts), /not set up/);
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  const out = await buildPass({ cert: asPem('CERTIFICATE', cert), key, wwdr: asPem('CERTIFICATE', cert), passTypeId: 'pass.test.example', teamId: 'ABCDE12345' }, facts);
  assert.deepEqual([...out.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const text = Buffer.from(out).toString('latin1');
  for (const name of ['pass.json', 'icon.png', 'icon@2x.png', 'manifest.json', 'signature']) assert.ok(text.includes(name), name);
});
