-- 0291 People (REQ-150): phone numbers by role, View as, one account from several, lister documents, program terms, supplier quotes.
select test.suite('people gaps');
select encode(sha256('pg-any'), 'hex') as h1 \gset
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'rental_terms_required');
create function pg_temp.h(k text) returns text language sql as $$ select encode(sha256(convert_to(k, 'UTF8')), 'hex') $$;
create function pg_temp.mk(p_mail text, p_name text) returns uuid language plpgsql as $$
declare v uuid := (app.api('account_register', jsonb_build_object('email', p_mail, 'name', p_name, 'password_hash', 'hash-' || p_mail)) ->> 'id')::uuid;
begin update app.account set email_verified_at = now() where id = v; return v; end $$;
create function pg_temp.item(l uuid, p_title text) returns uuid language plpgsql as $$
declare v uuid := (app.api('listing_start', jsonb_build_object('account_id', l)) ->> 'id')::uuid; begin
  update app.listing set title = p_title, category_id = 'music-gear', place_id = 'toronto', price_day_cents = 5000, status = 'published', slug = 'pg-' || v where id = v; return v; end $$;
create function pg_temp.codes(j jsonb) returns text language sql as $$ select coalesce(string_agg(x ->> 'code', ' ' order by x ->> 'code'), '') from jsonb_array_elements(j -> 'notices') x $$;
select test.mk_staff('PgAdmin', 'admin') as adm \gset
select test.mk_staff('PgSup', 'support') as sup \gset
select test.mk_staff('PgFin', 'finance') as fin \gset
select test.mk_staff('PgMkt', 'marketing') as mkt \gset
select test.mk_staff('PgTs', 'trust_safety') as ts \gset

-- ---------- phone numbers by role
select test.eq('the usual spellings of a number are hidden, the last two digits stay', app.mask_phone_text('Call (416) 555-0123, +14165550145 or 416.555.0167.'), 'Call •••-•••-••23, •••-•••-••45 or •••-•••-••67.');
select test.eq('a number of another country too', app.mask_phone_text('Ring +44 20 7946 0958 now'), 'Ring •••-•••-••58 now');
select test.eq('a link to call is hidden with its number', app.mask_phone_text('tel:+14165550123'), 'tel:•••-•••-••23');
select test.eq('other signs between its parts: spaced, long dashes, strokes, a word or wa.me before it', app.mask_phone_text(E'416 - 555 - 0123, 416\u2013555\u20130145, 416 \u2014 555 \u2014 0167, 416/555/0189, Tel.4165550123, wa.me/14165550145, (416) / 555-0167, 416-555-0189-call me'), '•••-•••-••23, •••-•••-••45, •••-•••-••67, •••-•••-••89, Tel.•••-•••-••23, wa.me/•••-•••-••45, •••-•••-••67, •••-•••-••89-call me');
select test.eq('also inside a field', app.mask_phones(jsonb_build_object('body', E'Ring 416 \u2013 555 \u2013 0123')) ->> 'body', 'Ring •••-•••-••23');
select test.eq('ids, keys, dates, money and booking numbers stay', app.mask_phone_text('AJ-10001 2026-05-02T10:00:00Z $1,250.00 7b1c4165-5501-4165-8550-416555012345 listing/4165550123.jpg x4165550123'), 'AJ-10001 2026-05-02T10:00:00Z $1,250.00 7b1c4165-5501-4165-8550-416555012345 listing/4165550123.jpg x4165550123');
select test.eq('a number inside a list inside a field is found', app.mask_phones('{"id": "4165550123", "n": 4165550123, "a": [{"phone": "+14165550123"}]}'), '{"id": "4165550123", "n": 4165550123, "a": [{"phone": "•••-•••-••23"}]}'::jsonb);
select pg_temp.mk('pgphone@example.test', 'Pia Phone') as ph \gset
update app.account set phone = '+14165550123' where id = :'ph';
select pg_temp.mk('pglist@example.test', 'Lia Lister') as li \gset
update app.account set phone = '+14165550188' where id = :'li';
select pg_temp.item(:'li', 'Pg guitar') as it \gset
select (app.api('request_create', jsonb_build_object('slug', 'pg-' || :'it', 'account_id', :'ph', 'start', app.toronto_today() + 5, 'end', app.toronto_today() + 6, 'message', 'My number is 416 555 0123')) ->> 'id') as rq \gset
insert into app.lead (name, email, phone, message, source, form, owner_id) values ('Lee Lead', 'pglead@example.test', '+14165550199', 'Call me on 416-555-0199', 'website', 'contact', :'mkt') returning id as ld \gset
create function pg_temp.sees(s uuid, n text, p jsonb, k text) returns boolean language sql as $$ select app.door(s, 'aal2', 'staff_read', n, p)::text ~ ('416.?555.?' || k) $$;
select test.ok('Support and Trust and Safety see the number of a member', pg_temp.sees(:'sup', 'account', jsonb_build_object('id', :'ph'), '0123') and pg_temp.sees(:'ts', 'account', jsonb_build_object('id', :'ph'), '0123'));
select test.ok('Finance does not: on the account, the list, the rental and the list of rentals', not pg_temp.sees(:'fin', 'account', jsonb_build_object('id', :'ph'), '0123') and not pg_temp.sees(:'fin', 'accounts', '{}', '0123') and not pg_temp.sees(:'fin', 'request', jsonb_build_object('id', :'rq'), '0(123|188)') and not pg_temp.sees(:'fin', 'requests', '{}', '0(123|188)'));
select test.ok('it reads the last two digits instead', app.door(:'fin', 'aal2', 'staff_read', 'account', jsonb_build_object('id', :'ph')) ->> 'phone' = '•••-•••-••23');
select test.ok('Marketing does not see the number of a lead, also not in the message', not pg_temp.sees(:'mkt', 'lead', jsonb_build_object('id', :'ld'), '0199') and not pg_temp.sees(:'mkt', 'leads', '{}', '0199') and pg_temp.sees(:'sup', 'lead', jsonb_build_object('id', :'ld'), '0199'));
-- every read of the door, for the two roles that see less: none of the numbers above comes out of any of them
create temp table pg_reads as select d.name, s.id as staff, null::text as out from app.door_allow d cross join (values (:'fin'::uuid), (:'mkt'::uuid)) s(id) where d.call = 'staff_read' and d.name not in ('call_target', 'quotes_board', 'drafts');
create function pg_temp.try(s uuid, n text, p jsonb) returns text language plpgsql as $$ begin return app.door(s, 'aal2', 'staff_read', n, p)::text; exception when others then return null; end $$;
update pg_reads set out = concat_ws(' ', pg_temp.try(staff, name, '{}'), pg_temp.try(staff, name, jsonb_build_object('id', :'ph')), pg_temp.try(staff, name, jsonb_build_object('id', :'rq')), pg_temp.try(staff, name, jsonb_build_object('id', :'ld')), pg_temp.try(staff, name, jsonb_build_object('q', '4165550123')), pg_temp.try(staff, name, '{"what": "list"}')) where name is not null;
select test.eq('no read of the staff door gives Finance or Marketing one of these numbers', (select coalesce(string_agg(distinct name, ', '), '') from pg_reads where out ~ '416.?555.?0(123|188|199)'), '');
select test.ok('and the check looked at real answers', (select count(distinct name) from pg_reads where length(out) > 20) > 40);
update app.setting set value = '"trust_safety"' where key = 'phone_full_roles';
insert into app.chat_conversation (name, phone, status) values ('Cam Chat', '4165550177', 'human') returning id as ch \gset
insert into app.chat_message (conversation_id, sender, body) values (:'ch', 'visitor', 'Ring me: 416 555 0177');
select test.ok('live chat goes by the same setting, in the list and in the conversation', app.chat_inbox(:'sup', '{"status": "human"}')::text !~ '416.?555.?0177' and app.chat_thread(:'sup', jsonb_build_object('id', :'ch'))::text !~ '416.?555.?0177' and app.chat_thread(:'adm', jsonb_build_object('id', :'ch'))::text ~ '4165550177');
select test.ok('what agents did is read the same way', pg_get_functiondef('app.agent_overview(uuid)'::regprocedure) ~ 'phones_seen\(p_staff');
update app.setting set value = '"support, trust_safety"' where key = 'phone_full_roles';
select test.eq('Show number gives one number', app.door(:'mkt', 'aal2', 'staff_do', 'phone_show', jsonb_build_object('kind', 'lead', 'id', :'ld')) ->> 'phone', '+14165550199');
select test.ok('and writes who opened which', exists (select 1 from app.audit_log where actor = :'mkt' and action = 'phone.show' and subject = :'ld' and detail ->> 'kind' = 'lead'));
select test.throws('a role that cannot open accounts cannot open their number', format('select app.door(%L, ''aal2'', ''staff_do'', ''phone_show'', %L)', :'mkt', jsonb_build_object('kind', 'account', 'id', :'ph')), 'Your role cannot do this.');
select test.throws('and cannot call them from there', format('select app.door(%L, ''aal2'', ''staff_read'', ''call_target'', %L)', :'mkt', jsonb_build_object('kind', 'account', 'id', :'ph')), 'Your role cannot do this.');
-- Marketing opens Rent requests (0289), so it calls the two people of one through the shared line, and the page shows the end of the number
select test.ok('a role that opens a rent request calls its people and does not read the number', app.door(:'mkt', 'aal2', 'staff_read', 'call_target', jsonb_build_object('kind', 'request', 'id', :'rq', 'side', 'renter')) ->> 'phone' = '+14165550123' and not pg_temp.sees(:'mkt', 'request', jsonb_build_object('id', :'rq'), '0(123|188)'));
-- a part of a hidden number finds nobody, so its digits cannot be tried one by one
create function pg_temp.found(s uuid, q text) returns boolean language plpgsql as $$ begin perform set_config('app.staff_id', s::text, true); return exists (select 1 from app._inbox_find(q) f where f.label = 'Lee Lead'); end $$;
select test.ok('a part of a number finds its owner only for who sees numbers', not pg_temp.found(:'mkt', '0199') and not pg_temp.found(:'mkt', '416555019') and pg_temp.found(:'mkt', '(416) 555-0199') and pg_temp.found(:'mkt', 'lee lead') and pg_temp.found(:'sup', '0199'));
create function pg_temp.desk(s uuid, q text) returns boolean language sql as $$ select app.door(s, 'aal2', 'staff_read', 'desk_search', jsonb_build_object('q', q))::text like '%Pia Phone%' $$;
select test.ok('also in the search of the menu', not pg_temp.desk(:'fin', '0123') and pg_temp.desk(:'fin', '4165550123') and pg_temp.desk(:'sup', '0123'));
create function pg_temp.listed(s uuid, q text) returns boolean language plpgsql as $$ declare r app.inbox_at[]; begin perform set_config('app.staff_id', s::text, true); select array_agg(a) into r from app._inbox_all() a; return app._inbox_list(s, 'all', q, 0, r)::text like '%Lee Lead%'; end $$;
select test.ok('and in the list of the inbox, also when the number stands in the words', not pg_temp.listed(:'mkt', '5550199') and not pg_temp.listed(:'mkt', '555-019') and pg_temp.listed(:'mkt', '4165550199') and pg_temp.listed(:'mkt', 'lee lead') and pg_temp.listed(:'sup', '5550199'));
select test.eq('Finance calls through the site: our server gets the number, the page does not', app.door(:'fin', 'aal2', 'staff_read', 'call_target', jsonb_build_object('kind', 'account', 'id', :'ph')) ->> 'phone', '+14165550123');
update app.setting set value = '1' where key = 'phone_show_daily';
select test.throws('a day has a limit', format('select app.door(%L, ''aal2'', ''staff_do'', ''phone_show'', %L)', :'mkt', jsonb_build_object('kind', 'lead', 'id', :'ld')), null);
select test.ok('the limit is not for who sees numbers anyway', app.door(:'sup', 'aal2', 'staff_do', 'phone_show', jsonb_build_object('kind', 'lead', 'id', :'ld')) ? 'phone' and app.door(:'sup', 'aal2', 'staff_do', 'phone_show', jsonb_build_object('kind', 'lead', 'id', :'ld')) ? 'phone');

-- ---------- View as
select test.throws('only an Admin looks at an account', format('select app.door(%L, ''aal2'', ''admin_do'', ''act_as_start'', %L)', :'sup', jsonb_build_object('account_id', :'ph', 'reason', 'Look', 'mode', 'view', 'token_hash', pg_temp.h('v0'))), null);
select test.throws('with a reason', format('select app.door(%L, ''aal2'', ''admin_do'', ''act_as_start'', %L)', :'adm', jsonb_build_object('account_id', :'ph', 'reason', '', 'mode', 'view', 'token_hash', pg_temp.h('v0'))), null);
select app.door(:'adm', 'aal2', 'admin_do', 'act_as_start', jsonb_build_object('account_id', :'ph', 'reason', 'A member cannot find a rental', 'mode', 'view', 'token_hash', pg_temp.h('v1'))) as vs \gset
select test.ok('it lasts 15 minutes', :'vs'::jsonb ->> 'mode' = 'view' and (select expires_at between now() + interval '14 minutes' and now() + interval '16 minutes' from app.act_as where id = (:'vs'::jsonb ->> 'id')::uuid));
select test.eq('the site hears that it only looks', app.api('act_as_get', jsonb_build_object('token_hash', pg_temp.h('v1'), 'staff_id', :'adm')) ->> 'mode', 'view');
create function pg_temp.v(a uuid, s uuid, p jsonb) returns jsonb language sql as $$ select p || jsonb_build_object('_view_as', s, '_view_account', a, 'account_id', a) $$;
-- each call of the site is a transaction of its own, so it is here
\set vp '{"_view_as": "' :adm '", "_view_account": "' :ph '", "account_id": "' :ph '"}'
select app.api('updates', :'vp'::jsonb || '{"mark_read": false}') ? 'rows' as x \gset
select test.eq('a page opens as the member sees it', :'x', 't');
select app.api('updates', :'vp'::jsonb || '{"mark_read": false}') ? 'rows' as x \gset
select test.ok('each kind of page is in the log once for a visit', (select count(*) = 1 from app.audit_log where actor = :'adm' and action = 'view_as.updates' and subject = :'ph'));
select test.throws('a change is refused in plain words', format('select app.api(''saved_toggle'', %L)', :'vp'::jsonb || jsonb_build_object('listing_id', :'it', 'slug', 'pg-' || :'it')), 'only looking at this account');
-- EVERY call of the site, by name: none of them leaves a trace while an Admin looks. Each runs alone, with fields that fit most of them;
-- what changed is read from every table before and after.
create function pg_temp.sum(t oid) returns text language plpgsql as $$ declare v text; begin execute format('select md5(coalesce(string_agg(x::text, '','' order by x::text), '''')) from %s x', t::regclass) into v; return v; end $$;
create function pg_temp.look(p_name text, p jsonb) returns text language plpgsql as $$ begin perform app.api(p_name, p); return 'answered'; exception when others then return sqlstate; end $$;
create temp table pg_look (name text, got text);
insert into pg_look select name from app.api_allow where name not like 'act\_as\_%';
create temp table pg_sum as select c.oid as relid, pg_temp.sum(c.oid) as s from pg_class c where c.relnamespace = 'app'::regnamespace and c.relkind = 'r' and c.oid not in ('app.audit_log'::regclass, 'app.act_as'::regclass);
\set full '{"id": "' :rq '", "listing_id": "' :it '", "slug": "pg-' :it '", "name": "Changed name", "phone": "+14165550100", "email": "pgnew@example.test", "password_hash": "x", "token_hash": "' :h1 '", "body": "Hello there", "message": "Hello there", "reason": "Because", "key": "k/x.jpg", "content_type": "image/jpeg", "bytes": "10", "doc": "insurance", "doc_kind": "passport", "fields": {"title": "New"}, "action": "accept", "mark_read": true, "kind": "link", "minutes": "5", "days": "5", "topics": [], "on": "true", "rating": "5", "start": "2030-01-01", "end": "2030-01-02"}'
select format('select pg_temp.look(%L, %L::jsonb)', name, :'full'::jsonb || :'vp'::jsonb) from pg_look order by name
\gexec
select test.eq('none of the calls of the site changes a row while an Admin looks', (select coalesce(string_agg(relid::regclass::text, ', '), '') from pg_sum where s <> pg_temp.sum(relid)), '');
select test.ok('and they did run', (select count(distinct action) > 100 from app.audit_log where actor = :'adm' and action like 'view\_as.%'), (select count(distinct action)::text from app.audit_log where actor = :'adm' and action like 'view\_as.%'));
select test.throws('a window that looks does not act', format('select app.api(''updates'', %L)', jsonb_build_object('account_id', :'ph', '_act_as', :'adm')), 'has ended');
select test.throws('it opens one account only', format('select app.api(''updates'', %L)', :'vp'::jsonb || jsonb_build_object('_view_account', :'li')), 'has ended');
select test.ok('the account page of staff says who looked, and why', (select x ->> 'mode' = 'view' and (x ->> 'pages')::integer > 100 and x ->> 'reason' = 'A member cannot find a rental' from jsonb_array_elements(app.door(:'adm', 'aal2', 'admin_read', 'act_as_log', jsonb_build_object('account_id', :'ph'))) x limit 1));
update app.act_as set expires_at = now() where staff_id = :'adm';
select test.throws('after its time it is over', format('select app.api(''updates'', %L)', :'vp'::jsonb), 'has ended');

-- ---------- a second sign-in address, a changed one
select pg_temp.mk('pgone@example.test', 'Una One') as a \gset
select pg_temp.mk('pgtwo@example.test', 'Una One') as b \gset
select pg_temp.mk('pgthird@example.test', 'Theo Third') as c \gset
create function pg_temp.ask(p uuid, m text, t text) returns jsonb language sql as $$ select app.api('email_ask', jsonb_build_object('account_id', p, 'email', m, 'token_hash', pg_temp.h(t))) $$;
create function pg_temp.use(p uuid, t text, how text) returns jsonb language sql as $$ select app.api('email_use', jsonb_build_object('account_id', p, 'token_hash', pg_temp.h(t), 'how', how)) $$;
create function pg_temp.peek(p uuid, t text) returns jsonb language sql as $$ select app.api('email_look', jsonb_build_object('account_id', p, 'token_hash', pg_temp.h(t))) $$;
create function pg_temp.who(m text) returns text language sql as $$ select app.api('account_lookup', jsonb_build_object('email', m)) ->> 'id' $$;
select test.eq('asking for an address nobody has and for one that has an account answers the same', pg_temp.ask(:'a', 'pgfresh@example.test', 't1') - 'email', pg_temp.ask(:'a', 'pgtwo@example.test', 't2') - 'email');
select test.throws('only the last link works', format('select pg_temp.use(%L, ''t1'', ''main'')', :'a'), 'expired');
select pg_temp.ask(:'a', 'pgfresh@example.test', 't3');
select test.eq('a link is for the account that asked', pg_temp.peek(:'c', 't3') ->> 'ok', 'false');
select test.throws('another account cannot use it', format('select pg_temp.use(%L, ''t3'', ''main'')', :'c'), 'expired');
select test.ok('the page says that this address is new', (pg_temp.peek(:'a', 't3') -> 'other') = 'null' and (pg_temp.peek(:'a', 't3') ->> 'email') = 'pgfresh@example.test');
select pg_temp.use(:'a', 't3', 'main') as u \gset
select test.eq('both addresses hear about the change', :'u'::jsonb #>> '{notices,0,to}', '["pgone@example.test", "pgfresh@example.test"]');
select test.ok('the new address signs in, and the old one still does', pg_temp.who('pgfresh@example.test') = :'a' and pg_temp.who('pgone@example.test') = :'a' and (select email from app.account where id = :'a') = 'pgfresh@example.test');
select test.throws('a link works once', format('select pg_temp.use(%L, ''t3'', ''main'')', :'a'), 'expired');
select test.throws('nobody can make an account with the old address', 'select app.api(''account_register'', ''{"email": "pgone@example.test", "name": "X", "password_hash": "x"}'')', 'already exists');
select test.throws('the old address stays for a week', format('select app.api(''email_remove'', %L)', jsonb_build_object('account_id', :'a', 'email', 'pgone@example.test')), 'You can remove this address from');
select app.api('password_set', jsonb_build_object('account_id', :'a', 'password_hash', 'new'));
select test.eq('a new password is the password of every address', app.api('account_lookup', '{"email": "pgone@example.test"}') ->> 'password_hash', 'new');

-- ---------- two accounts of one person. b is a lister with a rental, money, documents and the same saved listing as a
select pg_temp.item(:'b', 'Pg cello') as ib \gset
select (app.api('request_create', jsonb_build_object('slug', 'pg-' || :'ib', 'account_id', :'c', 'start', app.toronto_today() + 9, 'end', app.toronto_today() + 10)) ->> 'id') as rb \gset
insert into app.saved_listing (account_id, listing_id) values (:'a', :'it'), (:'b', :'it'), (:'b', :'ib');
insert into app.wallet_entry (account_id, amount_cents, kind, note) values (:'a', 500, 'gift', 'Hello'), (:'b', 1250, 'refund', 'From a rental');
insert into app.ad_ledger (account_id, kind, amount_cents) values (:'b', 'grant', 3000), (:'b', 'click', -400);
insert into app.payout_bank (party_id, account_holder, institution_no, transit_no, account_no, account_last4) values (:'a', 'Una One', '001', '00011', 'x', '1111'), (:'b', 'Una One', '001', '00011', 'y', '2222');
insert into app.payment_customer (party_id, customer_id) values (:'b', 'cus_pgb');
insert into app.terms_ack (notice_id, who) select id, 'a:' || :'b' from app.terms_notice limit 1;
select app.ledger_post('pg-test-1', 'adjust', app.toronto_today(), null, 'Owed to a lister', jsonb_build_array(jsonb_build_object('a', '1000', 'cents', 7000), jsonb_build_object('a', '2000', 'party', :'b', 'cents', -7000)));
insert into app.account_session (token_hash, account_id, expires_at) values (pg_temp.h('sb'), :'b', now() + interval '1 day');
create function pg_temp.owed(p uuid) returns bigint language sql as $$ select coalesce(sum(credit_cents - debit_cents), 0)::bigint from app.journal_line where party_id = p and account_code = '2000' $$;
-- what one person has in the inbox, in text columns
insert into app.inbound_mail (message_id, from_address, to_address, subject, body, received_at, proven, known, status, person, how) values ('<pg-1@example.test>', 'pgtwo@example.test', 'support@example.test', 'My cello', 'Where is it', now(), true, true, 'filed', :'b', 'address');
insert into app.inbox_state (conv, link_to, answered_at) values ('mail:' || md5('pgother@example.test'), :'b', null), (:'b', null, now());
insert into app.lead_email_sent (lead_id, subject, body_hash) values ('inbox:' || :'b', 'About your cello', 'pg');
-- both find leads; b brought one
insert into app.lead_finder (account_id, fee_cents) values (:'a', 2000), (:'b', 3000);
insert into app.finder_lead (account_id, lead_id, business, fee_cents) values (:'b', :'ld', 'Pg Drums', 3000);
-- both have statements: a for two months back and one back, b for two back; and a draft of b
create function pg_temp.mon(n integer) returns date language sql as $$ select (date_trunc('month', app.toronto_today()) - make_interval(months => n))::date $$;
insert into app.statement (id, account_id, month, currency, status, carried_cents, net_cents, sent_at) values (md5('pgs1')::uuid, :'a', pg_temp.mon(3), 'CAD', 'sent', 0, 700, now()), (md5('pgs2')::uuid, :'a', pg_temp.mon(2), 'CAD', 'sent', 700, 900, now()), (md5('pgs3')::uuid, :'b', pg_temp.mon(3), 'CAD', 'sent', 100, 5100, now()), (md5('pgs4')::uuid, :'b', pg_temp.mon(1), 'CAD', 'draft', 5100, 9999, null);
insert into app.statement_line (statement_id, kind, ref, title, on_day, cents, before) values (md5('pgs1')::uuid, 'rental', 'PG-1', 'One', pg_temp.mon(3), 700, false), (md5('pgs2')::uuid, 'rental', 'PG-2', 'Two', pg_temp.mon(2), 200, false),
  (md5('pgs3')::uuid, 'rental', 'PG-0', 'Before', pg_temp.mon(4), 100, true), (md5('pgs3')::uuid, 'rental', 'PG-3', 'Three', pg_temp.mon(3), 5000, false);
create temp table pg_total as select (select count(*) from app.listing) as listings, (select count(*) from app.saved_listing) as saved, (select sum(amount_cents) from app.wallet_entry) as wallet, (select sum(amount_cents) from app.ad_ledger) as ads, (select sum(debit_cents) - sum(credit_cents) from app.journal_line) as books;
select pg_temp.ask(:'a', 'pgtwo@example.test', 'j1');
select test.ok('the page shows what the other account has', (pg_temp.peek(:'a', 'j1') #>> '{other,has,listings}') = '1' and (pg_temp.peek(:'a', 'j1') #>> '{other,has,wallet_cents}') = '1250' and pg_temp.peek(:'a', 'j1') ->> 'stop' is null);
select test.throws('an address with an account is not taken over, only joined', format('select pg_temp.use(%L, ''j1'', ''main'')', :'a'), 'has an account of its own');
select test.throws('an Admin who acts as the member cannot join', format('select app.api(''email_use'', %L)', jsonb_build_object('account_id', :'a', 'token_hash', pg_temp.h('j1'), 'how', 'join', '_act_as', :'adm')), null);
select pg_temp.use(:'a', 'j1', 'join') as j \gset
select test.ok('the listing, the rental and the money are with the kept account', (select account_id::text from app.listing where id = :'ib') = :'a' and (select lister_id::text from app.rent_request where id = :'rb') = :'a' and app.wallet_balance(:'a') = 1750 and app.ad_balance(:'a') = 2600);
select test.ok('what Ajar owes the lister moved in the books, with an entry of its own', pg_temp.owed(:'a') = 7000 and pg_temp.owed(:'b') = 0);
select test.ok('nothing was lost: the totals are the same', (select (listings, saved, wallet, ads, books) = ((select count(*) from app.listing), (select count(*) from app.saved_listing), (select sum(amount_cents) from app.wallet_entry), (select sum(amount_cents) from app.ad_ledger), (select sum(debit_cents) - sum(credit_cents) from app.journal_line)) from pg_total));
select test.ok('the listing saved by both stays on the closed account and is counted', :'j'::jsonb #>> '{stayed,saved_listing.account_id}' = '1' and (select count(*) from app.saved_listing where account_id = :'a') = 2);
select test.eq('the bank account of the kept account is the one that is paid', (select string_agg(account_last4, ',') from app.payout_bank where party_id = :'a' and is_current), '1111');
select test.eq('the other bank account is kept, not in use', (select count(*) from app.payout_bank where party_id = :'a'), 2::bigint);
select test.ok('the saved card came along', exists (select 1 from app.payment_customer where party_id = :'a' and customer_id = 'cus_pgb'));
select test.ok('every address signs in to the one account, each with its own password', pg_temp.who('pgtwo@example.test') = :'a' and app.api('account_lookup', '{"email": "pgtwo@example.test"}') ->> 'password_hash' = 'hash-pgtwo@example.test' and pg_temp.who('pgfresh@example.test') = :'a');
select test.ok('the closed account has no session, no address and no password', not exists (select 1 from app.account_session where account_id = :'b') and (select email like 'joined-%.invalid' and password_hash is null and deleted_at is not null and merged_into = :'a' from app.account where id = :'b'));
select test.eq('both addresses hear about it', :'j'::jsonb #>> '{notices,0,code}' || ' ' || (:'j'::jsonb #>> '{notices,0,to}'), 'account_joined ["pgfresh@example.test", "pgtwo@example.test"]');
select test.ok('it is in the log with what moved', exists (select 1 from app.audit_log where action = 'account.join' and subject = :'a' and detail ->> 'by' = 'member' and detail -> 'moved' ? 'listing.account_id'));
select test.ok('the emails, the links and the answers of the closed account are in the conversation of the kept one', (select person from app.inbound_mail where message_id = '<pg-1@example.test>') = :'a' and (select link_to from app.inbox_state where conv = 'mail:' || md5('pgother@example.test')) = :'a'
  and exists (select 1 from app.inbox_state where conv = :'a' and answered_at is not null) and exists (select 1 from app.lead_email_sent where lead_id = 'inbox:' || :'a') and (select full_at is null from app.inbox_sync));
select test.ok('the inbox shows one thread of this person', (select count(*) filter (where x.key = :'a') >= 2 and count(*) filter (where x.key = :'b') = 0 from app._inbox_all() x));
select test.ok('what they brought as a lead finder is with the kept account, at the fee of then', (select account_id::text || fee_cents from app.finder_lead where business = 'Pg Drums') = :'a' || '3000' and not (select active from app.lead_finder where account_id = :'b'));
select test.ok('both sent statements of one month are there to read, also the one of the closed account', (select count(*) = 3 and count(*) filter (where x ->> 'month' = pg_temp.mon(3)::text) = 2 from jsonb_array_elements(app.api('statements', jsonb_build_object('account_id', :'a'))) x) and app.api('statement', jsonb_build_object('account_id', :'a', 'id', md5('pgs3')::uuid)) ->> 'net_cents' = '5100');
-- the items above are made up, so the next one takes them back; what is carried is the 900 and the 5100, and the end is the true total: what the items say
select app.statement_draft(:'a', pg_temp.mon(1), null);
select test.ok('the next statement carries both, and ends at the true total', (select s.carried_cents = 6000 and s.net_cents = (select coalesce(sum(i.cents), 0) from app.statement_items(:'a') i where i.currency = 'CAD' and i.on_day < pg_temp.mon(0)) from app.statement s where s.account_id = :'a' and s.month = pg_temp.mon(1)), (select s.carried_cents || ' ' || s.net_cents from app.statement s where s.account_id = :'a' and s.month = pg_temp.mon(1)));
select test.ok('the draft of the closed account is not sent', not exists (select 1 from app.statement where account_id = :'b' and status = 'draft'));
update app.statement set status = 'sent', sent_at = now() where account_id = :'a' and month = pg_temp.mon(1);
select app.statement_draft(:'a', pg_temp.mon(0), null);
select test.eq('and it is carried once, not again a month later', (select count(*) from app.statement where account_id = :'a' and month = pg_temp.mon(0) and carried_cents <> 0), 0::bigint);
-- whatever still points at the closed account is named here on purpose
do $$ declare c record; v bigint; v_left text := ''; b uuid := (select id from app.account where merged_into is not null limit 1); begin
  for c in select f.conrelid::regclass::text as tab, a.attname::text as col from pg_constraint f join pg_attribute a on a.attrelid = f.conrelid and a.attnum = f.conkey[1] where f.confrelid = 'app.account'::regclass and f.contype = 'f' union all select 'app.' || tab, col from app.account_soft_refs() loop
    execute format('select count(*) from %s where %I = $1', c.tab, c.col) into v using b;
    if v > 0 then v_left := v_left || ' ' || c.tab || '.' || c.col || '=' || v; end if;
  end loop;
  perform test.eq('only the record of the join, the double saved listing, its sent statement and its own finder row point at the closed account', (select string_agg(x, ' ' order by x) from unnest(string_to_array(btrim(v_left), ' ')) x), 'app.account_merge.other_id=1 app.lead_finder.account_id=1 app.saved_listing.account_id=1 app.statement.account_id=1');
  -- and every text column of every table, whatever its name
  v_left := '';
  for c in select format('%I.%I', k.table_schema, k.table_name) as tab, k.column_name::text as col from information_schema.columns k join information_schema.tables t using (table_schema, table_name) where k.table_schema = 'app' and t.table_type = 'BASE TABLE' and k.data_type = 'text' and k.table_name not in ('audit_log', 'activity') order by 1, 2 loop
    execute format('select count(*) from %s where %I like $1', c.tab, c.col) into v using '%' || b || '%';
    if v > 0 then v_left := v_left || ' ' || c.tab || '.' || c.col; end if;
  end loop;
  perform test.eq('no text column holds the closed account, except the log of what happened', btrim(v_left), '');
end $$;
select test.eq('a new text column for a person is moved by app.account_join, or named here with why not', (select coalesce(string_agg(c.table_name || '.' || c.column_name, ', ' order by c.table_name, c.column_name), '') from information_schema.columns c join information_schema.tables t using (table_schema, table_name) where c.table_schema = 'app' and t.table_type = 'BASE TABLE' and c.data_type = 'text' and c.column_name in ('person', 'who', 'conv', 'link_to', 'owner', 'lead_id', 'person_ref', 'member', 'customer')
  and c.table_name || '.' || c.column_name not in ('inbound_mail.person', 'inbox_state.conv', 'inbox_state.link_to', 'lead_email_sent.lead_id', 'push_pref.who', 'terms_ack.who', 'glance_phone.who',
    -- a hash of an address or a chat; rows made again by the next look; staff; receipts of an upload, gone in two weeks
    'inbound_mail.conv', 'agent_person_only.conv', 'inbox_row.conv', 'inbox_sig.conv', 'list_sort.person', 'upload_receipt.owner')), '');
-- a new column that holds a person is named in app.account_soft_refs, or here with why not
select test.eq('no column with a person in it is forgotten by a join', (select coalesce(string_agg(c.table_name || '.' || c.column_name, ', ' order by 1), '') from information_schema.columns c join pg_class k on k.relnamespace = 'app'::regnamespace and k.relname = c.table_name and k.relkind = 'r'
   where c.table_schema = 'app' and c.data_type = 'uuid' and c.column_name ~ '(party|person|subject|account|member|owner|lister|renter|buyer|author|asker)' and not exists (select 1 from pg_constraint f join pg_attribute a on a.attrelid = f.conrelid and a.attnum = any (f.conkey) where f.contype = 'f' and f.conrelid = k.oid and a.attname = c.column_name)
     and (c.table_name || '.' || c.column_name) not in (select tab || '.' || col from app.account_soft_refs())
     -- posted lines never change (a join posts its own entry); a price seen belongs to a listing
     and c.table_name || '.' || c.column_name not in ('journal_line.party_id', 'low_price_seen.subject')), '');
-- refusals
select pg_temp.ask(:'a', 'pgthird@example.test', 'j2');
select test.throws('two people who rented from each other stay apart', format('select pg_temp.use(%L, ''j2'', ''join'')', :'a'), 'stay apart');
select test.ok('and the page says so before the button', pg_temp.peek(:'a', 'j2') is not null and (select count(*) from app.account_join_stops(:'a', :'c')) = 1);
select pg_temp.mk('pgfee1@example.test', 'Fee One') as f1 \gset
select pg_temp.mk('pgfee2@example.test', 'Fee Two') as f2 \gset
update app.account set commission_bps = 500 where id = :'f2';
select pg_temp.ask(:'f1', 'pgfee2@example.test', 'j3');
select test.throws('different fees: our team does it', format('select pg_temp.use(%L, ''j3'', ''join'')', :'f1'), 'different fees');
create function pg_temp.adm(s uuid, p jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'admin_do', 'account_join', p) $$;
select test.throws('Support cannot join accounts', format('select pg_temp.adm(%L, %L)', :'sup', jsonb_build_object('id', :'f1', 'other', :'f2', 'reason', 'Same person, asked by phone')), 'administrators');
select test.throws('an Admin says how they know', format('select pg_temp.adm(%L, %L)', :'adm', jsonb_build_object('id', :'f1', 'other', :'f2', 'reason', 'ok')), 'belong to one person');
select test.ok('an Admin sees what the other account has, and that the fees differ', (select x ->> 'found' = 'true' and (x ->> 'fees')::boolean and x ->> 'stop' is null from app.door(:'adm', 'aal2', 'admin_read', 'account_join_look', jsonb_build_object('id', :'f1', 'other', 'pgfee2@example.test')) x));
select pg_temp.adm(:'adm', jsonb_build_object('id', :'f1', 'other', :'f2', 'reason', 'Same person, both addresses answered our email'));
select test.ok('with a reason it is done, and the record says who', (select by_staff::text = :'adm' and before ->> 'commission_bps' = '500' from app.account_merge where other_id = :'f2'));
select test.throws('a closed account cannot be joined again', format('select pg_temp.adm(%L, %L)', :'adm', jsonb_build_object('id', :'f1', 'other', :'f2', 'reason', 'Same person, both addresses answered our email')), 'closed');
-- an account somebody made with an address that is not theirs: the owner of the address joins it, and what that person had put in it is gone
select pg_temp.mk('pgreal@example.test', 'Real Owner') as r1 \gset
select (app.api('account_register', '{"email": "pgsquat@example.test", "name": "Somebody Else", "password_hash": "theirs"}') ->> 'id') as r2 \gset
insert into app.payout_bank (party_id, account_holder, institution_no, transit_no, account_no, account_last4) values (:'r2', 'Somebody Else', '001', '00011', 'z', '3333');
update app.account set last_sign_in_at = now() where id = :'r2';
select pg_temp.ask(:'r1', 'pgsquat@example.test', 'j4'); select pg_temp.use(:'r1', 'j4', 'join');
select test.ok('their password and their bank account do not come along', (select password_hash is null from app.account_alias where email = 'pgsquat@example.test') and not exists (select 1 from app.payout_bank where party_id = :'r1' and is_current));
-- an Almash sign-in with a second address
update app.setting set value = 'true' where key = 'almash_login_on';
select test.eq('the Almash login with a second address opens the one account', app.api('almash_signin', '{"email": "pgtwo@example.test"}') ->> 'id', :'a');
select test.ok('the copy of a member''s data names the addresses', app.privacy_export(:'a') #>> '{other_sign_in_addresses,1,email}' is not null);

-- ---------- documents of a lister
update app.account set lister_status = 'approved' where id = :'a';
create function pg_temp.doc(p uuid, k text, d text, until text) returns uuid language sql as $$ select (app.api('lister_document_add', jsonb_build_object('account_id', p, 'doc', d, 'key', k, 'content_type', 'application/pdf', 'bytes', 100, 'until', until)) #>> '{document,id}')::uuid $$;
select test.throws('documents are for listers', format('select pg_temp.doc(%L, ''listerdoc/x.pdf'', ''insurance'', '''')', :'ph'), 'for listers');
select test.throws('one that has run out is refused', format('select pg_temp.doc(%L, ''listerdoc/x.pdf'', ''insurance'', ''2020-01-01'')', :'a'), 'run out');
select pg_temp.doc(:'a', 'listerdoc/1.pdf', 'insurance', '') as d1 \gset
select test.ok('Support gets a To do', exists (select 1 from app.todo where subject = 'lister-doc:' || :'d1' and done_at is null and role = 'support'));
select test.throws('Finance does not open documents', format('select app.door(%L, ''aal2'', ''staff_do'', ''lister_document_file'', %L)', :'fin', jsonb_build_object('id', :'d1')), 'Your role cannot do this.');
select test.eq('Trust and Safety opens it', app.door(:'ts', 'aal2', 'staff_do', 'lister_document_file', jsonb_build_object('id', :'d1')) ->> 'key', 'listerdoc/1.pdf');
select test.ok('each opening is in the log', exists (select 1 from app.audit_log where action = 'lister_document.open' and actor = :'ts' and subject = :'d1'));
select test.eq('another member gets nothing', app.api('lister_document_file', jsonb_build_object('account_id', :'c', 'id', :'d1')), null::jsonb);
create function pg_temp.dec(s uuid, p jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'lister_document_decide', p) $$;
select test.throws('insurance needs its last day', format('select pg_temp.dec(%L, %L)', :'sup', jsonb_build_object('id', :'d1', 'action', 'approve')), 'last day');
select test.throws('sending back needs a reason', format('select pg_temp.dec(%L, %L)', :'sup', jsonb_build_object('id', :'d1', 'action', 'return')), 'Say what to change');
select test.eq('sent back: the lister hears what to change', pg_temp.dec(:'sup', jsonb_build_object('id', :'d1', 'action', 'return', 'reason', 'The second page is missing')) #>> '{notices,0,data,reason}', 'The second page is missing');
select test.throws('decided once', format('select pg_temp.dec(%L, %L)', :'sup', jsonb_build_object('id', :'d1', 'action', 'approve', 'until', '2030-01-01')), 'not waiting');
select pg_temp.doc(:'a', 'listerdoc/2.pdf', 'insurance', (app.toronto_today() + 20)::text) as d2 \gset
select test.eq('approved with the day the lister gave', pg_temp.codes(pg_temp.dec(:'sup', jsonb_build_object('id', :'d2', 'action', 'approve'))), 'lister_document_approved');
\set noon '((app.toronto_today() + 1) + time \'12:00\') at time zone \'America/Toronto\''
select test.eq('no reminder while the switch is off', app.people_rounds(:noon)::text, '[]');
update app.setting set value = 'true' where key = 'lister_document_reminders';
select test.ok('with the switch on the lister is reminded once before the last day', (select jsonb_array_length(app.people_rounds(:noon)) = 1) and app.people_rounds(:noon) = '[]'::jsonb);
update app.lister_document set expires_on = app.toronto_today() - 1 where id = :'d2';
select test.ok('and once when it ran out; the page says expired', app.people_rounds(:noon) #>> '{0,data,over}' = 'true' and app.people_rounds(:noon) = '[]'::jsonb and app.api('lister_documents', jsonb_build_object('account_id', :'a')) @> '[{"status": "expired"}]');
select app.api('lister_document_withdraw', jsonb_build_object('account_id', :'a', 'id', :'d1'));
select test.ok('taken back: the file is on the list to be deleted, then off it', app.api('lister_document_purge', '{}') = '["listerdoc/1.pdf"]'::jsonb and app.api('lister_document_purge', '{"done": ["listerdoc/1.pdf"]}') = '[]'::jsonb);

-- ---------- the program terms
select test.ok('on the day of the release nobody is asked to sign', (select value = 'false' from app.setting where key = 'lister_terms_on') and (app.api('program_terms', jsonb_build_object('account_id', :'a')) ->> 'asked') = 'false');
select test.throws('and nobody can', format('select app.api(''program_terms_begin'', %L)', jsonb_build_object('account_id', :'a')), 'nothing to sign');
update app.setting set value = 'true' where key = 'lister_terms_on';
select test.ok('switched on, an approved lister is asked and others are not', (app.api('program_terms', jsonb_build_object('account_id', :'a')) ->> 'asked')::boolean and not (app.api('program_terms', jsonb_build_object('account_id', :'ph')) ->> 'asked')::boolean);
select test.eq('no email while the reminders are off', app.people_rounds(:noon)::text, '[]');
create function pg_temp.sign(p uuid, t text) returns void language plpgsql as $$ declare b jsonb := app.api('program_terms_begin', jsonb_build_object('account_id', p)); begin
  perform app.sign_request_create(null, jsonb_build_object('token_sha256', pg_temp.h(t), 'kind', 'lister_terms', 'subject', b ->> 'subject', 'party_id', b ->> 'party_id', 'signer_name', b ->> 'signer_name', 'signer_email', b ->> 'signer_email', 'fields', b -> 'fields', 'content_sha256', pg_temp.h('text')));
  perform app.sign_complete(pg_temp.h(t), jsonb_build_object('method', 'typed', 'signed_name', b ->> 'signer_name', 'consent', true, 'consent_text', 'I agree to sign electronically', 'content_sha256', pg_temp.h('text'))); end $$;
select pg_temp.sign(:'a', 'sg1');
select test.eq('signed: nothing more is asked', app.api('program_terms', jsonb_build_object('account_id', :'a')) ->> 'state' || ' ' || (app.api('program_terms', jsonb_build_object('account_id', :'a')) ->> 'asked'), 'signed false');
select test.throws('only an Admin writes a new version', format('select app.door(%L, ''aal2'', ''admin_do'', ''program_terms_publish'', ''{}'')', :'sup'), null);
select test.throws('a field nobody fills is refused', format('select app.door(%L, ''aal2'', ''admin_do'', ''program_terms_publish'', %L)', :'adm', jsonb_build_object('body', '# Terms {{fee_percent}} ' || repeat('words and words ', 20))), 'not known: fee_percent');
select app.door(:'adm', 'aal2', 'admin_do', 'program_terms_publish', jsonb_build_object('body', '# Terms for {{lister_name}}' || E'\n\n' || repeat('Words that changed. ', 20)));
select test.eq('a new version asks for a new signature', app.api('program_terms', jsonb_build_object('account_id', :'a')) ->> 'state', 'again');
select test.ok('the Admin page counts who signed', (select x #>> '{counts,again}' = '1' and x #>> '{current,version}' = '2' and x #>> '{versions,1,signed}' = '1' from app.door(:'adm', 'aal2', 'admin_read', 'program_terms', '{}') x));
update app.setting set value = 'true' where key = 'lister_terms_reminders';
-- a round writes to 100 listers at most and the next hour goes on, so one day here is as many rounds as it takes; the hour differs from day to day
create function pg_temp.r(n integer) returns integer language plpgsql as $$ declare v jsonb; c integer := 0; begin
  loop
    v := app.people_rounds(((app.toronto_today() + n) + make_interval(hours => 9 + (n * 7) % 10)) at time zone 'America/Toronto'); exit when v = '[]'::jsonb;
    c := c + (select count(*) from jsonb_array_elements(v) x where x -> 'to' ->> 0 = 'pgfresh@example.test' and x ->> 'code' = 'lister_terms_reminder');
  end loop;
  return c; end $$;
select test.eq('reminded every seven days, three times, then no more', concat(pg_temp.r(1), pg_temp.r(2), pg_temp.r(8), pg_temp.r(9), pg_temp.r(15), pg_temp.r(22), pg_temp.r(40)), '1010100');
insert into app.document (kind, subject, storage_key, sha256, bytes) values ('signed_lister_terms', 'lister-terms:' || :'a', 'documents/signed/pg.pdf', pg_temp.h('pdf'), 10) returning id as dc \gset
update app.sign_request set document_id = :'dc' where party_id = :'a' and subject like 'lister-terms:%';
select test.ok('the lister opens the signed copy, nobody else does', app.api('document_access', jsonb_build_object('id', :'dc', 'account_id', :'a')) ->> 'ok' = 'true' and app.api('document_access', jsonb_build_object('id', :'dc', 'account_id', :'c')) ->> 'ok' = 'false');

-- ---------- supplier quotes
create function pg_temp.sq(s uuid, n text, p jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', n, p) $$;
select test.throws('Finance does not work on supplier quotes', format('select app.door(%L, ''aal2'', ''staff_read'', ''quotes_board'', ''{}'')', :'fin'), 'Your role cannot do this.');
select pg_temp.sq(:'mkt', 'sourcing_item_save', jsonb_build_object('title', 'Party tent, 20 by 20', 'work', false, 'quantity', 1, 'about_kind', 'lead', 'about_ref', :'ld')) ->> 'id' as qi \gset
select pg_temp.sq(:'mkt', 'sourcing_quote_save', jsonb_build_object('item_id', :'qi', 'supplier', 'Tents A', 'kind', 'shop', 'unit_price', '300', 'currency', 'CAD', 'price_terms', 'all_in')) ->> 'id' as q1 \gset
select pg_temp.sq(:'mkt', 'sourcing_quote_save', jsonb_build_object('item_id', :'qi', 'supplier', 'Tents B', 'kind', 'shop', 'asked', '["unit_price"]'::jsonb)) ->> 'id' as q2 \gset
select pg_temp.sq(:'sup', 'sourcing_quote_confirm', jsonb_build_object('id', :'q1', 'unit_price', '300', 'currency', 'CAD', 'price_terms', 'all_in'));
select test.ok('two suppliers side by side, the confirmed price is the lowest, and the item opens its lead', (select x #>> '{items,0,quotes,0,best}' = 'true' and jsonb_array_length(x #> '{items,0,quotes}') = 2 and x #>> '{items,0,about,href}' = '/staff/leads/' || :'ld' from app.door(:'mkt', 'aal2', 'staff_read', 'quotes_board', '{}') x));
select app.sourcing_remind();
select test.ok('no To do while the supplier still has time', not exists (select 1 from app.todo where source = 'supplier_quotes'));
update app.sourcing_quote set created_at = now() - interval '3 days' where id = :'q2';
select pg_temp.sq(:'mkt', 'sourcing_supplier_save', jsonb_build_object('id', (select id from app.sourcing_supplier where name = 'Tents A'), 'next_action', 'Ask for the setup price', 'next_action_on', app.toronto_today()));
select app.sourcing_remind(); select app.sourcing_remind();
select test.eq('two days without an answer and a next step that is due: one To do each', (select string_agg(title, '; ' order by title) from app.todo where source = 'supplier_quotes' and done_at is null), 'Tents A: Ask for the setup price; Tents B: No answer about Party tent, 20 by 20');
select test.eq('the page lists them on top', (select jsonb_array_length(x -> 'due') from app.door(:'mkt', 'aal2', 'staff_read', 'quotes_board', '{}') x), 2);
select pg_temp.sq(:'mkt', 'sourcing_quote_save', jsonb_build_object('item_id', :'qi', 'supplier', 'Tents B', 'kind', 'shop', 'unit_price', '280', 'currency', 'CAD', 'price_terms', 'all_in'));
select app.sourcing_remind();
select test.ok('the answer closes its To do', (select done_at is not null from app.todo where subject = 'quote-reply:' || :'q2'));
select test.ok('the phone number of a supplier is not hidden, and never saved back hidden', app.door(:'mkt', 'aal2', 'staff_do', 'sourcing_supplier_save', jsonb_build_object('name', 'Tents C', 'kind', 'shop', 'contact_phone', '416 555 0111')) ? 'id' and app.door(:'mkt', 'aal2', 'staff_read', 'quotes_board', '{}')::text ~ '416 555 0111');

-- ---------- a member who is erased takes all of this along
insert into app.shop (account_id, handle, name, bio, tagline) values (:'a', 'pg-una', 'Una Shop', 'I am Una', 'Una lends'), (:'b', 'pg-una-two', 'Una Two', 'Also Una', 'Una again')
  on conflict (account_id) do update set name = excluded.name, bio = excluded.bio, tagline = excluded.tagline;
insert into app.promo_mail (subject, body, send_on) values ('Pg news', 'Hello to everybody who lends', app.toronto_today()) returning id as pm \gset
insert into app.promo_mail_send (mail_id, email) values (:'pm', 'pgone@example.test'), (:'pm', 'pgtwo@example.test'), (:'pm', 'pgfresh@example.test');
select app.account_erase(:'a');
select test.ok('nobody reads who they were: the shop of both accounts, and the emails to everybody at each address', (select count(*) = 2 and bool_and(name = 'Deleted member' and bio = '' and tagline is null) from app.shop where account_id in (:'a', :'b')) and not exists (select 1 from app.promo_mail_send where email in ('pgone@example.test', 'pgtwo@example.test', 'pgfresh@example.test')));
select test.ok('the second addresses, the record of who they were and the documents go too', not exists (select 1 from app.account_alias where account_id = :'a') and (select before = '{}' from app.account_merge where keep_id = :'a') and not exists (select 1 from app.lister_document where account_id = :'a' and purge_after is null));
