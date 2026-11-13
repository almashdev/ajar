import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRepo, DbError } from '../db/repo.ts';
import { postgresClient } from '../db/postgres.ts';
import { MemoryStore } from '../storage/s3.ts';
import { isPdf } from '../security/file-sniff.ts';
import { sha256Hex } from './content.ts';
import { completeSignature, createSignRequest, esignDb, runPdfJobs, signedCopyHandler, signPage } from './flow.ts';

// Signing end to end against sql/esign.sql.tmpl through the real driver, with files in memory. Runs when
// KIT_TEST_PGURL points at a database that has the kit templates (npm run test:sql runs it); skipped otherwise.
const url = process.env.KIT_TEST_PGURL;
test('ask, show, sign, file the signed copy, verify it', { skip: !url && 'KIT_TEST_PGURL is not set' }, async (t) => {
  const sql = await postgresClient(url!, { max: 2, onnotice: () => {} });
  try {
    if (!(await sql.query<{ ok: boolean }>(`select to_regclass('app.sign_request') is not null as ok`))[0]!.ok) { t.skip('the database has no kit templates'); return; }
    const db = esignDb(createRepo(sql)), store = new MemoryStore();
    const run = randomUUID().slice(0, 8), kind = `flow_terms_${run}`, admin = randomUUID();
    await sql.query(`insert into app.staff (id, email, name, role, owner) values ($1, $2, 'Sign Tester', 'admin', true)`, [admin, `sign-${run}@example.test`]);
    await db.rpc('agreement_publish', { p_staff: admin, p: { kind, title: 'Service agreement', body: '# Service agreement\n\nThe price is {{price}}.\n\n- Return it clean' } });
    await assert.rejects(() => createSignRequest(db, { kind, subject: `ORD-${run}`, signerName: 'Pat Lee' }), /needs a value for: price/);
    await assert.rejects(() => createSignRequest(db, { kind: 'no_such_kind', subject: 'x', signerName: 'Pat Lee' }), /no published agreement/);
    const req = await createSignRequest(db, { staffId: admin, kind, subject: `ORD-${run}`, signerName: 'Pat Lee', signerEmail: 'pat@example.test', fields: { price: '$380.00' } });

    assert.equal(await signPage(db, 'not-a-token'), null); assert.equal(await signPage(db, 'A'.repeat(43)), null);
    const page = (await signPage(db, req.token))!;
    assert.deepEqual([page.status, page.content_sha256, page.blocks[1]], ['open', req.contentSha256, { t: 'p', text: 'The price is $380.00.' }]);
    assert.equal((await completeSignature(db, req.token, page, { method: 'typed', signedName: 'Somebody Else', consent: true, contentSha256: page.content_sha256 })).ok, false);
    // the page was showing another text than the request's: the database refuses it
    await assert.rejects(() => completeSignature(db, req.token, page, { method: 'typed', signedName: 'Pat Lee', consent: true, contentSha256: 'f'.repeat(64) }), (e: unknown) => e instanceof DbError && /has changed/.test(e.message));
    assert.deepEqual(await runPdfJobs(db, { signed_copy: signedCopyHandler(db, store) }, 50).then((r) => r.errors.filter((x) => /has not been signed/.test(x.error)).length), 0);
    const signed = await completeSignature(db, req.token, page, { method: 'typed', signedName: 'Pat Lee', consent: true, contentSha256: page.content_sha256, ip: '203.0.113.9', userAgent: 'Test/1' });
    assert.equal(signed.ok, true);

    // the signed copy is made by the job, not while the person waits; a job with no handler fails and is retried later
    assert.equal(store.files.size, 0);
    const first = await runPdfJobs(db, {}, 50);
    assert.ok(first.failed >= 1 && first.errors.some((e) => /No handler/.test(e.error)));
    await sql.query(`update app.pdf_job set run_after = now() where ref = $1`, [req.id]);
    const second = await runPdfJobs(db, { signed_copy: signedCopyHandler(db, store, { verifyUrl: 'https://example.test/verify' }) }, 50);
    assert.ok(second.done >= 1, JSON.stringify(second));
    const doc = (await sql.query<{ storage_key: string; sha256: string; bytes: string; status: string }>(
      `select d.storage_key, d.sha256, d.bytes::text, j.status from app.sign_request q join app.document d on d.id = q.document_id join app.pdf_job j on j.ref = q.id::text where q.id = $1`, [req.id]))[0]!;
    const file = (await store.get(doc.storage_key))!;
    assert.ok(isPdf(file.body)); assert.equal(await sha256Hex(file.body), doc.sha256); assert.equal(String(file.body.length), doc.bytes); assert.equal(doc.status, 'done');
    assert.deepEqual(await db.rpc<{ known: boolean; signed: boolean }>('document_verify', { p_sha256: doc.sha256 }).then((v) => [v.known, v.signed]), [true, true]);
    assert.equal(await db.rpc('document_verify', { p_sha256: 'a'.repeat(64) }), null);
    assert.equal((await signPage(db, req.token))!.status, 'signed');
    assert.equal(await db.rpc('signature_chain_check'), null);
  } finally { await sql.end(); }
});
