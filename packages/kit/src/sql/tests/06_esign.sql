-- kit e-signature: versions never change, a signature is for the exact text shown, evidence is append only and chained.
select test.suite('kit esign');
select test.mk_staff('SignAdmin', 'admin'), test.mk_staff('SignClerk', 'clerk');
create temp table sv (k text primary key, v text);
grant all on sv to public;
set role service_role;
select test.throws('the server role cannot write a signature directly', $$insert into app.signature (sign_request_id, method, signed_name, consent_text, content_sha256, evidence_sha256) values (gen_random_uuid(), 'typed', 'Pat Lee', 'I agree to sign', repeat('a', 64), repeat('a', 64))$$, 'permission denied');
reset role;
select test.throws('only an administrator publishes an agreement', $$select app.agreement_publish(test.id('staff:SignClerk'), '{"kind": "service_terms", "title": "Terms", "body": "One."}')$$, 'administrators');
select test.eq('the first version is 1', app.agreement_publish(test.id('staff:SignAdmin'), '{"kind": "service_terms", "title": "Terms", "body": "One."}') ->> 'version', '1');
select test.eq('the same text publishes nothing', app.agreement_publish(test.id('staff:SignAdmin'), '{"kind": "service_terms", "title": "Terms", "body": "One."}') ->> 'unchanged', 'true');
select test.eq('a changed text is version 2', app.agreement_publish(test.id('staff:SignAdmin'), '{"kind": "service_terms", "title": "Terms", "body": "One. Two."}') ->> 'version', '2');
select test.eq('the hash is the SHA-256 of the text', app.agreement_current('service_terms') ->> 'sha256', encode(sha256('One. Two.'::bytea), 'hex'));
select test.throws('a published version cannot be edited, even by the owner of the table', $$update app.agreement_version set body = 'Other.' where version = 1$$, 'cannot be changed');

insert into sv select 'q1', app.sign_request_create(test.id('staff:SignClerk'), jsonb_build_object('token_sha256', repeat('1', 64), 'kind', 'service_terms', 'subject', 'ORD-1', 'signer_name', 'Pat Lee', 'signer_email', 'Pat@Example.test',
  'fields', '{"price": "$380.00"}'::jsonb, 'content_sha256', repeat('c', 64)))::text;
select test.eq('the sign page reads the request by its token hash, with the current version', app.sign_request_facts(repeat('1', 64)) #>> '{agreement,version}', '2');
select test.eq('an unknown token finds nothing', app.sign_request_facts(repeat('9', 64)), null::jsonb);
select test.throws('consent is required', $$select app.sign_complete(repeat('1', 64), jsonb_build_object('method', 'typed', 'signed_name', 'Pat Lee', 'content_sha256', repeat('c', 64)))$$, 'Tick the box');
select test.throws('the text signed must be the text shown', $$select app.sign_complete(repeat('1', 64), jsonb_build_object('method', 'typed', 'signed_name', 'Pat Lee', 'consent', true, 'consent_text', 'I agree to sign electronically.', 'content_sha256', repeat('d', 64)))$$, 'has changed');
select test.throws('the name typed must be the signer''s', $$select app.sign_complete(repeat('1', 64), jsonb_build_object('method', 'typed', 'signed_name', 'Someone Else', 'consent', true, 'consent_text', 'I agree to sign electronically.', 'content_sha256', repeat('c', 64)))$$, 'Type your full name');
select test.throws('there is no paper signature', $$select app.sign_complete(repeat('1', 64), jsonb_build_object('method', 'paper', 'signed_name', 'Pat Lee', 'consent', true, 'consent_text', 'I agree to sign electronically.', 'content_sha256', repeat('c', 64)))$$, 'typing your name or drawing');
select test.throws('a drawn signature needs its drawing', $$select app.sign_complete(repeat('1', 64), jsonb_build_object('method', 'drawn', 'signed_name', 'Pat Lee', 'consent', true, 'consent_text', 'I agree to sign electronically.', 'content_sha256', repeat('c', 64)))$$, 'Draw your signature');
insert into sv select 's1', app.sign_complete(repeat('1', 64), jsonb_build_object('method', 'typed', 'signed_name', ' pat  LEE ', 'consent', true, 'consent_text', 'I agree to sign electronically.', 'content_sha256', repeat('c', 64), 'ip', '203.0.113.9', 'user_agent', 'Test/1')) ->> 'signature_id';
select test.eq('signed', (select status from app.sign_request where id = (select v::uuid from sv where k = 'q1')), 'signed');
select test.eq('signing again is the same signature', app.sign_complete(repeat('1', 64), '{}') ->> 'signature_id', (select v from sv where k = 's1'));
select test.eq('the signed copy is queued once', (select count(*) || ':' || max(kind) from app.pdf_job where ref = (select v from sv where k = 'q1')), '1:signed_copy');
select test.throws('a signed request cannot be voided', $$select app.sign_request_close(test.id('staff:SignClerk'), (select v::uuid from sv where k = 'q1'))$$, 'not open');
select test.eq('the certificate has the signature and the text', (select (c #>> '{signature,signed_name}') || '|' || (c #>> '{agreement,body}') || '|' || (c #>> '{signature,ip}') from app.sign_certificate((select v::uuid from sv where k = 'q1')) c), 'pat  LEE|One. Two.|203.0.113.9');

-- one live link per subject, kind and signer; expiry; decline
insert into sv select 'q2', app.sign_request_create(null, jsonb_build_object('token_sha256', repeat('2', 64), 'kind', 'service_terms', 'subject', 'ORD-2', 'signer_name', 'Sam Roy', 'content_sha256', repeat('e', 64)))::text;
insert into sv select 'q3', app.sign_request_create(null, jsonb_build_object('token_sha256', repeat('3', 64), 'kind', 'service_terms', 'subject', 'ORD-2', 'signer_name', 'sam roy', 'content_sha256', repeat('e', 64)))::text;
select test.eq('a new request voids the open one before it', (select status || ':' || closed_reason from app.sign_request where id = (select v::uuid from sv where k = 'q2')), 'void:replaced');
select test.throws('the voided link does not sign', $$select app.sign_complete(repeat('2', 64), jsonb_build_object('method', 'typed', 'signed_name', 'Sam Roy', 'consent', true, 'consent_text', 'I agree to sign electronically.', 'content_sha256', repeat('e', 64)))$$, 'not open');
select test.lives('the second person signs, drawn', $$select app.sign_complete(repeat('3', 64), jsonb_build_object('method', 'drawn', 'drawn_key', 'signatures/x.png', 'signed_name', 'Sam Roy', 'consent', true, 'consent_text', 'I agree to sign electronically.', 'content_sha256', repeat('e', 64)))$$);
select app.sign_request_create(null, jsonb_build_object('token_sha256', repeat('4', 64), 'kind', 'service_terms', 'subject', 'ORD-3', 'signer_name', 'Old Link', 'content_sha256', repeat('e', 64), 'expires_in', '-1 minute'));
select test.eq('a request past its time reads expired', app.sign_request_facts(repeat('4', 64)) ->> 'status', 'expired');
select test.throws('and does not sign', $$select app.sign_complete(repeat('4', 64), jsonb_build_object('method', 'typed', 'signed_name', 'Old Link', 'consent', true, 'consent_text', 'I agree to sign electronically.', 'content_sha256', repeat('e', 64)))$$, 'not open');
select test.throws('no such agreement', $$select app.sign_request_create(null, jsonb_build_object('token_sha256', repeat('5', 64), 'kind', 'nothing', 'subject', 'x', 'signer_name', 'A B', 'content_sha256', repeat('e', 64)))$$, 'no such agreement');

-- evidence: append only, chained
select test.eq('the chain holds', app.signature_chain_check(), null::uuid);
select test.eq('each signature carries the one before', (select count(*) from app.signature s where s.previous_sha256 = (select evidence_sha256 from app.signature where id = (select v::uuid from sv where k = 's1'))), 1::bigint);
select test.throws('a signature cannot be edited, even by the owner of the table', $$update app.signature set signed_name = 'Forged'$$, 'cannot be changed');
select test.throws('nor deleted', $$delete from app.signature$$, 'cannot be changed');
-- a row forged around the trigger is found by the chain check
alter table app.signature disable trigger signature_no_update;
update app.signature set signed_name = 'Forged Name' where id = (select v::uuid from sv where k = 's1');
select test.eq('a signature changed behind the trigger breaks the chain at that row', app.signature_chain_check()::text, (select v from sv where k = 's1'));
update app.signature set signed_name = ' pat  LEE ' where id = (select v::uuid from sv where k = 's1');
update app.signature set signed_name = 'pat  LEE' where id = (select v::uuid from sv where k = 's1');
alter table app.signature enable trigger signature_no_update;
select test.eq('put back, the chain holds again', app.signature_chain_check(), null::uuid);

-- documents and PDF jobs
insert into sv select 'j', app.pdf_job_claim(5)::text;
select test.eq('due jobs are claimed', (select jsonb_array_length(v::jsonb) from sv where k = 'j'), 2);
select test.eq('and not claimed twice', jsonb_array_length(app.pdf_job_claim(5)), 0);
insert into sv select 'd1', app.document_add(jsonb_build_object('kind', 'signed_copy', 'subject', 'ORD-1', 'storage_key', 'documents/signed_copy/ORD-1/abc.pdf', 'sha256', repeat('ab', 32), 'bytes', 1234, 'sign_request_id', (select v from sv where k = 'q1')))::text;
select test.eq('the same file again is the same document', app.document_add(jsonb_build_object('kind', 'signed_copy', 'subject', 'ORD-1', 'storage_key', 'documents/signed_copy/ORD-1/abc.pdf', 'sha256', repeat('ab', 32), 'bytes', 1234))::text, (select v from sv where k = 'd1'));
select test.throws('another file under the same key is refused', $$select app.document_add(jsonb_build_object('kind', 'signed_copy', 'subject', 'ORD-1', 'storage_key', 'documents/signed_copy/ORD-1/abc.pdf', 'sha256', repeat('cd', 32), 'bytes', 99))$$, 'already stored');
select test.eq('the request points at its signed copy', (select document_id::text from app.sign_request where id = (select v::uuid from sv where k = 'q1')), (select v from sv where k = 'd1'));
select test.eq('a filed document verifies by its hash, with no personal detail', app.document_verify(upper(repeat('ab', 32))) - 'filed_at', '{"kind": "signed_copy", "known": true, "signed": true}'::jsonb);
select test.eq('an unknown hash does not', app.document_verify(repeat('ef', 32)), null::jsonb);
select app.pdf_job_done((select (v::jsonb -> 0 ->> 'id')::uuid from sv where k = 'j'), (select v::uuid from sv where k = 'd1'));
select test.eq('a failed job is queued again a minute later', app.pdf_job_failed((select (v::jsonb -> 1 ->> 'id')::uuid from sv where k = 'j'), 'render failed'), 'queued');
select test.eq('not before its time', jsonb_array_length(app.pdf_job_claim(5)), 0);
select test.eq('one done, one waiting', (select string_agg(status, ',' order by status) from app.pdf_job), 'done,queued');
