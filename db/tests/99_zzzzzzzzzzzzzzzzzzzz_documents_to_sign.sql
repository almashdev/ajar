-- Documents to sign. The rules and the evidence are the kit's own test; here is what Ajar adds: who sees what, whom each role
-- may pick, the limits of Settings, and what happens when an account is deleted.
select test.suite('documents_to_sign');
select test.mk_staff('Sue Sign', 'support') as sup, test.mk_staff('Tom Sign', 'trust_safety') as tru, test.mk_staff('Fay Sign', 'finance') as fin, test.mk_staff('Moe Sign', 'marketing') as mar, test.mk_staff('Ann Sign', 'admin') as adm \gset
select app.api('account_register', '{"email": "signer@example.test", "name": "Sid Signer", "password_hash": "x"}') ->> 'id' as acc \gset
insert into app.source_business (source, source_ref, name, place_id, account_id, slug, email) select 'fixture', 'sign-1', 'Sign Party Rentals', 'toronto', :'acc', 'sign-party-rentals', 'shop@sign.example.test' returning id as biz \gset
create function pg_temp.new(p_staff uuid, p_kind text, p_party text, p_email text) returns uuid language sql as $$
  select (app.door(p_staff, 'aal2', 'staff_do', 'sign_doc_new', jsonb_build_object('title', 'Listing agreement', 'file_key', 'sign/2026/12/' || gen_random_uuid() || '.pdf', 'file_sha256', repeat('a', 64), 'bytes', 1000, 'pages', 2,
    'signers', jsonb_build_array(jsonb_build_object('name', 'Sid Signer', 'email', p_email, 'party_kind', p_kind, 'party_id', p_party)))) ->> 'id')::uuid $$;
create function pg_temp.send(p_staff uuid, p_doc uuid) returns jsonb language plpgsql as $$
begin
  perform app.door(p_staff, 'aal2', 'staff_do', 'sign_doc_save', jsonb_build_object('id', p_doc, 'fields', jsonb_build_array(jsonb_build_object('id', 'a', 'kind', 'signature', 'who', 'signer', 'n', 0, 'page', 1, 'x', 0.1, 'y', 0.1, 'w', 0.3, 'h', 0.05))));
  return app.door(p_staff, 'aal2', 'staff_do', 'sign_doc_send', jsonb_build_object('id', p_doc, 'updated_at', app.door(p_staff, 'aal2', 'staff_read', 'sign_doc', jsonb_build_object('id', p_doc)) ->> 'updated_at', 'sent_key', 'sign/2026/12/' || gen_random_uuid() || '.pdf', 'sent_sha256', repeat('b', 64)));
end $$;
create function pg_temp.finds(p_staff uuid, p_q text) returns text language sql as $$ select string_agg(x ->> 'kind', ',' order by x ->> 'kind') from jsonb_array_elements(app.door(p_staff, 'aal2', 'staff_read', 'sign_people', jsonb_build_object('q', p_q))) x $$;

select test.eq('Support finds members and rental businesses', pg_temp.finds(:'sup', 'signer') || '|' || pg_temp.finds(:'sup', 'sign party'), 'account|business');
select test.eq('Finance finds members only', pg_temp.finds(:'fin', 'signer') || '|' || coalesce(pg_temp.finds(:'fin', 'sign party'), 'none'), 'account|none');
select test.eq('Marketing finds rental businesses only', coalesce(pg_temp.finds(:'mar', 'sid signer'), 'none') || '|' || pg_temp.finds(:'mar', 'sign party'), 'none|business');
select test.throws('and cannot send to a member by its id', format('select pg_temp.new(%L, ''account'', %L, ''signer@example.test'')', :'mar', :'acc'), 'Type their name');
select pg_temp.new(:'sup', 'account', :'acc', 'signer@example.test') as d1, pg_temp.new(:'fin', 'other', '', 'other@example.test') as d2, pg_temp.new(:'mar', 'business', :'biz', 'shop@sign.example.test') as d3 \gset
create function pg_temp.sees(p_staff uuid, variadic p uuid[]) returns bigint language sql as $$ select count(*) from jsonb_array_elements(app.door(p_staff, 'aal2', 'staff_read', 'sign_docs', '{}')) x where (x ->> 'id')::uuid = any (p) $$;
select test.eq('each desk sees its own, Support and Trust and Safety share, an Admin sees all', concat_ws(',', pg_temp.sees(:'sup', :'d1', :'d2', :'d3'), pg_temp.sees(:'tru', :'d1'), pg_temp.sees(:'fin', :'d1', :'d2', :'d3'), pg_temp.sees(:'mar', :'d1', :'d2', :'d3'), pg_temp.sees(:'adm', :'d1', :'d2', :'d3')), '1,1,1,1,3');
select test.throws('another desk cannot open it by its address', format('select app.door(%L, ''aal2'', ''staff_read'', ''sign_doc'', %L)', :'fin', jsonb_build_object('id', :'d1')), 'not found');

select pg_temp.send(:'sup', :'d1') as sent \gset
select substr(:'sent'::jsonb -> 'mail' -> 0 -> 'vars' ->> 'path', 7) as token \gset
select test.eq('the email goes to the signer, with a link', (:'sent'::jsonb -> 'mail' -> 0 ->> 'to') || ' ' || length(:'token'), 'signer@example.test 64');
select test.eq('the activity list has it, with who did it', (select actor_staff_id::text from app.activity where object_id = :'d1' and summary like '%sent to be signed'), :'sup');
set role service_role;
select test.eq('the server opens the page by the link, through the gateway', app.api('sign_page', jsonb_build_object('p_token', :'token')) ->> 'status', 'open');
select test.eq('a wrong link shows nothing', app.api('sign_page', jsonb_build_object('p_token', repeat('0', 64))), null::jsonb);
select test.eq('the server role reads no table of it', test.visible('select 1 from app.sign_doc_signer') + test.visible('select 1 from app.sign_doc_signature'), -2::bigint);
select test.throws('nor calls its functions past the door', $$select app.sign_docs_door('sign_docs', '{}', null, 'admin')$$, 'permission denied');
reset role;
select test.ok('the member''s own copy of their data names it', (app.privacy_export(:'acc') -> 'documents_to_sign')::text like '%Listing agreement%');

-- signed by the member, with what we asked for afterwards as a To do of the desk
select app.door(:'sup', 'aal2', 'staff_do', 'sign_doc_save', jsonb_build_object('id', pg_temp.new(:'sup', 'account', :'acc', 'signer@example.test'), 'after_note', 'Switch the store on')) is not null;
select id as d4 from app.sign_doc where after_note = 'Switch the store on' \gset
select substr(pg_temp.send(:'sup', :'d4') -> 'mail' -> 0 -> 'vars' ->> 'path', 7) as t4 \gset
select app.api('sign_sign', jsonb_build_object('p_token', :'t4', 'p', jsonb_build_object('method', 'typed', 'signed_name', 'Sid Signer', 'consent', true, 'consent_text', 'I agree to sign electronically.', 'file_sha256', repeat('b', 64), 'values', '{}'::jsonb)));
select test.eq('it is signed, at the time of the database', (select status || ' ' || (signed_at > now() - interval '1 minute') from app.sign_doc where id = :'d4'), 'signed true');
select test.eq('the desk has its To do', (select role || '|' || url from app.todo where subject = 'sign_doc:' || :'d4' and title like '%Switch the store on'), 'support|/staff/documents/' || :'d4');
select test.throws('a signed one cannot be withdrawn', format('select app.door(%L, ''aal2'', ''staff_do'', ''sign_doc_act'', %L)', :'adm', jsonb_build_object('id', :'d4', 'what', 'withdraw', 'note', 'Wrong')), 'signed');

-- a business that asked us not to write again, the daily limit, an Admin's own work, a deleted account
update app.source_business set opted_out_at = now() where id = :'biz';
select test.eq('a business that opted out is not on the list', coalesce(pg_temp.finds(:'mar', 'sign party'), 'none'), 'none');
update app.setting set value = '1' where key = 'sign_daily_emails';
select pg_temp.send(:'fin', :'d2') is not null;
select test.throws('the daily limit of Settings holds', format('select pg_temp.send(%L, pg_temp.new(%L, ''other'', '''', ''more@example.test''))', :'fin', :'fin'), 'limit');
update app.setting set value = '60' where key = 'sign_daily_emails';
select app.sign_doc_todo(pg_temp.new(:'adm', 'other', '', 'admin-only@example.test'), 'An Admin document', 'admin');
select test.eq('the To do of an Admin''s own document says why it is an Admin''s', (select role from app.todo where title = 'An Admin document'), 'admin');
select app.account_erase(:'acc');
select test.eq('a deleted account: the unsigned one is withdrawn, the signed one stays', (select string_agg(status, ',' order by status) from app.sign_doc where id in (:'d1', :'d4')), 'signed,withdrawn');
select test.eq('and its link opens nothing', app.api('sign_page', jsonb_build_object('p_token', :'token')), null::jsonb);
select test.eq('the chain of signatures is whole', app.sign_docs_chain_check(), null::bigint);

-- the emails: an address that bounced is not counted as on its way, and the outbox forgets the link once it is
select app.email_suppress('bounced@example.test', 'bounce');
create function pg_temp.tell(p_to text, p_category text default 'transactional') returns text language sql as $$ select app.api('notify', jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('to', p_to, 'subject', 'Sign', 'html', '<a href="/sign/secret">Sign</a>', 'text', '/sign/secret', 'category', p_category, 'code', 'document_to_sign')))) ->> 'queued' $$;
select test.eq('a blocked address is not on its way', pg_temp.tell('bounced@example.test') || pg_temp.tell('works@example.test'), '01');
select app.api('outbox_result', jsonb_build_object('results', (select jsonb_agg(jsonb_build_object('id', id, 'status', 'retry')) from app.notification_outbox where to_address = 'works@example.test')));
select test.eq('a try that failed keeps the email', (select body_text from app.notification_outbox where to_address = 'works@example.test'), '/sign/secret');
select app.api('outbox_result', jsonb_build_object('results', (select jsonb_agg(jsonb_build_object('id', id, 'status', 'sent')) from app.notification_outbox where to_address = 'works@example.test')));
select test.eq('a sent one keeps no link', (select html || body_text || status from app.notification_outbox where to_address = 'works@example.test'), 'sent');
select test.eq('the activity list of every desk does not say who signed', (select count(*) filter (where summary ~ '^DOC-[0-9]+: signed$') > 0 and count(*) filter (where summary ~ 'DOC-[0-9]+: (signed|opened) by') = 0 from app.activity), true);

-- gaps closed: an email that was stopped, or failed a day ago, keeps no link either; one that just failed can still be sent again
insert into app.notification_outbox (to_address, subject, html, body_text, category, template) values ('stop-gap@example.test', 'Sign', '/sign/secret', '/sign/secret', 'transactional', 'document_to_sign'), ('fail-gap@example.test', 'Sign', '/sign/secret', '/sign/secret', 'transactional', 'document_to_sign'), ('old-gap@example.test', 'Sign', '/sign/secret', '/sign/secret', 'transactional', 'document_to_sign');
update app.notification_outbox set status = 'suppressed' where to_address = 'stop-gap@example.test';
update app.notification_outbox set status = 'failed', last_error = 'timeout' where to_address in ('fail-gap@example.test', 'old-gap@example.test');
update app.notification_outbox set created_at = now() - interval '25 hours' where to_address = 'old-gap@example.test';
select app.sign_notices_take(1) is not null;
create function pg_temp.links() returns text language sql as $$ select string_agg(split_part(to_address, '@', 1) || ' ' || (to_jsonb(o)::text like '%secret%'), ', ' order by to_address) from app.notification_outbox o where to_address like '%-gap@example.test' $$;
select test.eq('only the email that may go out again keeps its link', pg_temp.links(), 'fail-gap true, old-gap false, stop-gap false');
update app.notification_outbox set status = 'queued' where to_address = 'fail-gap@example.test'; update app.notification_outbox set status = 'sent' where to_address = 'fail-gap@example.test';
select test.eq('and loses it when it is sent', pg_temp.links(), 'fail-gap false, old-gap false, stop-gap false');

-- a deleted account: what waited for the same address under a typed name goes too, but only when the address is proved
select app.api('account_register', '{"email": "gone1@example.test", "name": "Gia Gone", "password_hash": "x"}') ->> 'id' as g_1 \gset
select app.api('account_register', '{"email": "gone2@example.test", "name": "Gia Gone", "password_hash": "x"}') ->> 'id' as g_2 \gset
update app.account set email_verified_at = now() where id = :'g_1'; update app.account set email_verified_at = null where id = :'g_2';
select pg_temp.new(:'fin', 'other', '', 'gone1@example.test') as w1, pg_temp.new(:'fin', 'other', '', 'gone2@example.test') as w2 \gset
select app.account_erase(:'g_1'); select app.account_erase(:'g_2');
select test.eq('the proved address: withdrawn and cleared; the one nobody proved: untouched', (select string_agg(d.status || ' ' || s.email, ', ' order by d.id = :'w2') from app.sign_doc d join app.sign_doc_signer s on s.doc_id = d.id where d.id in (:'w1', :'w2')), 'withdrawn deleted@example.test, draft gone2@example.test');

-- the activity list: a link for the desk of the document, an Admin and an owner; only the words for the others
create function pg_temp.act(p_staff uuid, p_doc uuid) returns text language sql as $$ select string_agg(distinct coalesce(x ->> 'url', 'no link'), ',') from jsonb_array_elements(app.door(p_staff, 'aal2', 'staff_read', 'activity', '{}')) x where x ->> 'summary' like (select number from app.sign_doc where id = p_doc) || ':%' $$;
select test.eq('the desk and an Admin have the link, another desk does not', concat_ws('|', pg_temp.act(:'fin', :'w2') = '/staff/documents/' || :'w2', pg_temp.act(:'adm', :'w2') = '/staff/documents/' || :'w2', pg_temp.act(:'sup', :'w2')), 't|t|no link');
update app.staff set owner = true where id = :'sup';
select test.eq('an owner has it, whatever their role', pg_temp.act(:'sup', :'w2'), '/staff/documents/' || :'w2');
