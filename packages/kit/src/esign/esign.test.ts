import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentKey, mergeFields, prepareContent, sha256Hex, signatureCheck, toBlocks } from './content.ts';
import { agreementPdf, appendCertificate } from './pdf.ts';
import { checkFileUrl, signFileUrl } from '../storage/links.ts';
import { isPdf } from '../security/file-sniff.ts';

const BODY = '# Service agreement\n\n## 1. Price\nThe price is {{price}} for {{ service }}.\nIt is due on booking.\n\n- No smoking\n- Return it clean\n';
test('fields are filled, a missing one is refused, and the text becomes blocks', () => {
  assert.equal(mergeFields('Hi {{name}}, {{ name }}.', { name: 'Pat' }), 'Hi Pat, Pat.');
  assert.throws(() => mergeFields(BODY, { price: '$380.00' }), /needs a value for: service/);
  assert.throws(() => mergeFields(BODY, { price: ' ', service: 'x' }), /price/);
  assert.deepEqual(toBlocks(mergeFields(BODY, { price: '$380.00', service: 'a weekend' })), [
    { t: 'title', text: 'Service agreement' }, { t: 'h', text: '1. Price' }, { t: 'p', text: 'The price is $380.00 for a weekend. It is due on booking.' }, { t: 'li', text: 'No smoking' }, { t: 'li', text: 'Return it clean' }]);
});
test('the content key changes with the text, the values, the version and the footer, and with nothing else', async () => {
  const a = { title: 'Service agreement', version: 2, body: BODY };
  const k = (await prepareContent(a, { price: '$380.00', service: 'a weekend' })).contentSha256;
  assert.match(k, /^[0-9a-f]{64}$/);
  assert.equal((await prepareContent(a, { service: 'a weekend', price: '$380.00' })).contentSha256, k);
  assert.notEqual((await prepareContent(a, { price: '$381.00', service: 'a weekend' })).contentSha256, k);
  assert.notEqual((await prepareContent({ ...a, version: 3 }, { price: '$380.00', service: 'a weekend' })).contentSha256, k);
  assert.notEqual((await prepareContent(a, { price: '$380.00', service: 'a weekend' }, 'Footer')).contentSha256, k);
  assert.equal(await contentKey([{ t: 'p', text: 'x' }], { title: 't', version: 1 }), await contentKey([{ t: 'p', text: 'x' }], { title: 't', version: 1, footer: '' }));
  await assert.rejects(() => prepareContent({ title: 't', version: 1, body: '  \n ' }), /no text/);
});
test('a signature is typed or drawn, with consent, in the signer\'s own name', () => {
  const ok = { method: 'typed', signedName: ' pat  LEE ', signerName: 'Pat Lee', consent: true };
  assert.deepEqual(signatureCheck(ok), { ok: true });
  assert.equal(signatureCheck({ ...ok, method: 'paper' }).ok, false); assert.equal(signatureCheck({ ...ok, consent: false }).ok, false);
  assert.equal(signatureCheck({ ...ok, signedName: 'Pat' }).ok, false); assert.equal(signatureCheck({ ...ok, signedName: '' }).ok, false);
  assert.equal(signatureCheck({ ...ok, method: 'drawn' }).ok, false); assert.equal(signatureCheck({ ...ok, method: 'drawn', drawnKey: 'signatures/x.png' }).ok, true);
});
// pdf-lib is an optional peer: an app that vendors the kit without it skips this one test
const hasPdfLib = await import('pdf-lib').then(() => true, () => false);
test('the PDF is a PDF, the same input gives the same bytes, and the certificate is added after it', { skip: !hasPdfLib && 'pdf-lib is not installed' }, async () => {
  const blocks = toBlocks(mergeFields(BODY + '\n' + 'A long paragraph of terms. '.repeat(400), { price: '$380.00', service: 'a weekend \u201caway\u201d \u2014 na\u00efve caf\u00e9 \u65e5\u672c' }));
  const o = { title: 'Service agreement, signed', createdAt: new Date('2026-11-13T15:00:00Z'), footer: 'Service agreement, version 2' };
  const sig = [{ party: 'Signed by', name: 'Pat Lee', signature: 'Typed: Pat Lee', when: '2026-11-13 15:00:00 UTC' }];
  const a = await agreementPdf(blocks, o, sig), b = await agreementPdf(blocks, o, sig);
  assert.ok(isPdf(a)); assert.equal(await sha256Hex(a), await sha256Hex(b));
  assert.notEqual(await sha256Hex(await agreementPdf(blocks, { ...o, createdAt: new Date('2026-11-14T15:00:00Z') }, sig)), await sha256Hex(a));
  const pages = (pdf: Uint8Array) => (new TextDecoder('latin1').decode(pdf).match(/\/Type\s*\/Page\b/g) ?? []).length;
  assert.ok(pages(a) >= 2, 'long text runs onto more pages');
  const cert = { document: 'Service agreement (version 2), ORD-1', contentSha256: 'c'.repeat(64), verifyUrl: 'https://example.test/verify', at: o.createdAt,
    signers: [{ name: 'Pat Lee', email: 'pat@example.test', method: 'typed', signedAt: '2026-11-13 15:00:00 UTC', ip: '203.0.113.9', userAgent: 'Test/1', consentText: 'I agree to sign electronically.', evidenceSha256: 'e'.repeat(64) }] };
  const c1 = await appendCertificate(a, cert), c2 = await appendCertificate(a, cert);
  assert.ok(isPdf(c1)); assert.equal(pages(c1), pages(a) + 1); assert.equal(await sha256Hex(c1), await sha256Hex(c2));
});
test('signed file links: one file, one verb, one name, until they expire; no secret means no', async () => {
  const secret = 's'.repeat(40), now = Date.UTC(2026, 10, 13);
  const url = await signFileUrl(secret, 'GET', 'documents/signed/a b/x.pdf', { now, filename: 'agreement.pdf' });
  const u = new URL(url, 'https://example.test');
  assert.equal(u.pathname, '/api/files/documents/signed/a%20b/x.pdf');
  const check = (key: string, q = u.searchParams, method = 'GET', at = now) => checkFileUrl(secret, method, key, q, '', at);
  assert.equal(await check('documents/signed/a b/x.pdf'), true);
  assert.equal(await check('documents/signed/a b/y.pdf'), false); assert.equal(await check('documents/signed/a b/x.pdf', u.searchParams, 'PUT'), false);
  assert.equal(await check('documents/signed/a b/x.pdf', u.searchParams, 'GET', now + 301_000), false);
  const renamed = new URLSearchParams(u.searchParams); renamed.set('fn', 'other.exe'); assert.equal(await check('documents/signed/a b/x.pdf', renamed), false);
  const later = new URLSearchParams(u.searchParams); later.set('exp', String(Number(later.get('exp')) + 3600)); assert.equal(await check('documents/signed/a b/x.pdf', later), false);
  assert.equal(await checkFileUrl(undefined, 'GET', 'documents/signed/a b/x.pdf', u.searchParams, '', now), false); assert.equal(await checkFileUrl('short', 'GET', 'k', u.searchParams, '', now), false);
  await assert.rejects(() => signFileUrl('short', 'GET', 'k'), /secret/);
  const put = new URL(await signFileUrl(secret, 'PUT', 'up/a.png', { now, contentType: 'image/png' }), 'https://example.test');
  assert.equal(await checkFileUrl(secret, 'PUT', 'up/a.png', put.searchParams, 'image/png', now), true); assert.equal(await checkFileUrl(secret, 'PUT', 'up/a.png', put.searchParams, 'text/html', now), false);
});
