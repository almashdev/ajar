-- 0154: the account hand-over, sign-in options, shop invitations (rules, warm-up, stop, sender, tracking), prices and PEI.
select test.suite('trust and invites');
create or replace function pg_temp.tok(t text) returns text language sql as $$ select encode(sha256(t::bytea), 'hex') $$;
create or replace function pg_temp.link(p_account uuid, p_kind text, p_raw text) returns void language sql as $$ insert into app.account_token (token_hash, account_id, kind, expires_at) values (pg_temp.tok(p_raw), p_account, p_kind, now() + interval '1 hour') $$;
create or replace function pg_temp.fill(p_mail text) returns uuid language plpgsql as $$ -- an unconfirmed account with something of everything
declare v uuid := app.account_register(p_mail, 'first-password', 'Terry First'); l uuid;
begin
  update app.account set phone = '+15550100154', phone_verified_at = now(), bio = 'Hello', lister_answers = '{"a": "b"}', rental_terms = 'My terms', place_id = 'toronto', refund_to = 'wallet', birth_month = 1, birth_day = 2 where id = v;
  insert into app.account_session (token_hash, account_id, expires_at) values (pg_temp.tok(p_mail || 's'), v, now() + interval '1 day');
  insert into app.push_device (account_id, token, platform) values (v, 'tok-' || p_mail || '-long-enough', 'android');
  insert into app.payout_bank (party_id, account_holder, institution_no, transit_no, account_no, account_last4) values (v, 'Terry First', '004', '12345', 'v1.aaa.bbb', '4567');
  l := (app.api('listing_start', jsonb_build_object('account_id', v)) ->> 'id')::uuid;
  update app.listing set pickup_address = '1 Sample Street', pickup_postal = 'M5V 0A0' where id = l;
  insert into app.listing_ical (listing_id, token_sha256) values (l, pg_temp.tok('ical-' || p_mail));
  insert into app.notify_pref (account_id, type, email) select v, code, false from app.notify_type limit 1;
  with c as (insert into app.company (name, billing_email) values ('Sample Crew', p_mail) returning id) insert into app.company_member (company_id, account_id, role) select id, v, 'owner' from c;
  return v;
end $$;
create or replace function pg_temp.clean(p uuid) returns text language sql as $$ -- what is left of the first person
  select concat_ws(',', case when a.password_hash is not null then 'password' end, case when a.phone is not null or a.phone_verified_at is not null then 'phone' end, case when a.bio is not null then 'bio' end,
    case when a.lister_answers <> '{}'::jsonb then 'answers' end, case when a.rental_terms <> '' then 'terms' end, case when a.place_id is not null then 'place' end, case when a.refund_to <> 'card' then 'refund' end, case when a.birth_month is not null then 'birthday' end,
    case when exists (select 1 from app.account_session where account_id = p) then 'session' end, case when exists (select 1 from app.account_token where account_id = p and used_at is null) then 'link' end,
    case when exists (select 1 from app.push_device where account_id = p) then 'device' end, case when exists (select 1 from app.payout_bank where party_id = p and is_current) then 'bank' end,
    case when exists (select 1 from app.company_member where account_id = p) then 'team' end, case when exists (select 1 from app.notify_pref where account_id = p) then 'notices' end,
    case when exists (select 1 from app.listing where account_id = p and pickup_address is not null) then 'address' end, case when exists (select 1 from app.listing_ical i join app.listing l on l.id = i.listing_id where l.account_id = p) then 'calendar' end)
    from app.account a where a.id = p $$;

-- the account hand-over
select pg_temp.fill('ho-a@example.test') as a \gset
select test.eq('the fixture has everything', pg_temp.clean(:'a'), 'password,phone,bio,answers,terms,place,refund,birthday,session,device,bank,team,notices,address,calendar');
select pg_temp.link(:'a', 'verify', 'ho-a-v'); select pg_temp.link(:'a', 'reset', 'ho-a-r');
select app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('ho-a-v'), 'kind', 'verify', 'account_id', null)) as u \gset
select test.eq('confirmed on another browser, the account is handed over', :'u'::jsonb, jsonb_build_object('account_id', :'a', 'handed_over', true));
select test.eq('and nothing of the first person is left', pg_temp.clean(:'a'), '');
select test.ok('the address is confirmed and the audit log has it', (select email_verified_at is not null from app.account where id = :'a') and exists (select 1 from app.audit_log where action = 'account.hand_over' and subject = :'a'));
select test.throws('a link works once', format($$select app.api('token_use', '{"token_hash": "%s", "kind": "verify"}')$$, pg_temp.tok('ho-a-v')), 'expired');
select pg_temp.fill('ho-b@example.test') as b \gset
select pg_temp.link(:'b', 'verify', 'ho-b-v');
select test.eq('confirmed where that member is signed in, nothing is cleared', app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('ho-b-v'), 'kind', 'verify', 'account_id', :'b')) ->> 'handed_over', 'false');
select test.eq('all of it is still there', pg_temp.clean(:'b'), 'password,phone,bio,answers,terms,place,refund,birthday,session,device,bank,team,notices,address,calendar');
select pg_temp.link(:'b', 'link', 'ho-b-l');
select test.eq('a confirmed account keeps everything on a later link', app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('ho-b-l'), 'kind', 'link')) ->> 'handed_over' || pg_temp.clean(:'b'), 'false' || pg_temp.clean(:'a') || pg_temp.clean(:'b'));
select pg_temp.fill('ho-c@example.test') as c \gset
select pg_temp.link(:'c', 'verify', 'ho-c-v');
select test.eq('somebody else signed in on that browser: handed over', app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('ho-c-v'), 'kind', 'verify', 'account_id', :'b')) ->> 'handed_over', 'true');
select test.eq('the other member is untouched', pg_temp.clean(:'c') || '|' || (pg_temp.clean(:'b') like 'password,%')::text, '|true');
select pg_temp.fill('ho-d@example.test') as d \gset
select pg_temp.link(:'d', 'reset', 'ho-d-r');
select test.eq('a password link does the same', app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('ho-d-r'), 'kind', 'reset', 'account_id', :'d')) ->> 'handed_over' || pg_temp.clean(:'d'), 'true');

select pg_temp.fill('ho-g@example.test') as g \gset
select pg_temp.link(:'g', 'verify', 'ho-g-v');
select test.eq('the site before this version confirms as it did', app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('ho-g-v'), 'kind', 'verify')) ->> 'handed_over', 'false');
-- a rental under way keeps its card, and Support looks at it
select pg_temp.fill('ho-h@example.test') as h \gset
insert into app.payment_customer (party_id, customer_id) values (:'h', 'cus_ho_h');
select pg_temp.fill('ho-i@example.test') as i \gset
insert into app.payment_customer (party_id, customer_id) values (:'i', 'cus_ho_i');
select test.mk_listing((select id from app.account where email = 'ho-b@example.test'), 'Hand-over tent') as hl \gset
select app.listing_publish(:'hl');
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, price_day_cents, subtotal_cents, status) select :'hl', :'h', account_id, '2027-03-01', '2027-03-02', 1000, 2000, 'accepted' from app.listing where id = :'hl';
select pg_temp.link(:'h', 'link', 'ho-h-l'); select pg_temp.link(:'i', 'link', 'ho-i-l');
select app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('ho-h-l'), 'kind', 'link')), app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('ho-i-l'), 'kind', 'link'));
select test.eq('the card stays only for a rental under way', (select string_agg(customer_id, ',') from app.payment_customer where party_id in (:'h', :'i')), 'cus_ho_h');
select test.eq('and Support has a To do for it', (select count(*) from app.todo where subject in ('setup:' || :'h', 'setup:' || :'i') and done_at is null)::integer, 1);

-- the Almash login: hidden while the setting is off, the same hand-over when on
select pg_temp.fill('ho-e@example.test') as e \gset
select test.eq('no button while the setting is off', app.api('signin_options'), '{"almash": false}'::jsonb);
select test.throws('and so is the way in', $$select app.api('almash_signin', '{"email": "ho-e@example.test"}')$$, 'not available');
update app.setting set value = 'true' where key = 'almash_login_on';
select test.eq('an Admin turns it on', app.api('signin_options'), '{"almash": true}'::jsonb);
select app.api('almash_signin', '{"email": "ho-e@example.test"}');
select test.eq('it clears the same things', pg_temp.clean(:'e'), '');
update app.setting set value = 'false' where key = 'almash_login_on';

-- a bank account waits for the confirmed address
select app.account_register('ho-f@example.test', 'x', 'Fay First') as f \gset
select format($$select app.api('bank_save', jsonb_build_object('account_id', %L, 'account_holder', 'Fay First', 'institution_no', '004', 'transit_no', '12345', 'account_no', 'v1.aaa.bbb', 'account_last4', '4567'))$$, :'f') as bank \gset
select test.throws('no bank account before the address is confirmed', :'bank', 'Confirm your email address first');
update app.account set email_verified_at = now() where id = :'f';
select app.api('bank_save', jsonb_build_object('account_id', :'f', 'account_holder', 'Fay First', 'institution_no', '004', 'transit_no', '12345', 'account_no', 'v1.aaa.bbb', 'account_last4', '4567'));
select test.ok('and then it saves', exists (select 1 from app.payout_bank where party_id = :'f' and is_current));

-- invitations: eight sample shops, each with its own reason
update app.setting set value = 'false' where key = 'sourced_claim_email_on';
select app.api('source_import', jsonb_build_object('place_id', 'ottawa', 'source', 'fixture', 'data', (select jsonb_build_object('elements', jsonb_agg(jsonb_build_object('type', 'node', 'id', 15400 + n, 'lat', 45.4215 + n * 0.0005, 'lon', -75.697, 'tags',
  jsonb_build_object('name', 'Sample Invite ' || chr(64 + n), 'shop', 'rental', 'rental', 'canoe', 'website', 'https://inv' || n || '.example.test/', 'email', 'info-inv' || n || '@example.test')))) from generate_series(1, 8) n)));
create or replace function pg_temp.shop(n integer) returns uuid language sql as $$ select id from app.source_business where source_ref = 'node/' || (15400 + n) $$;
create or replace function pg_temp.why(n integer) returns text language sql as $$ select app.invite_block(m) from app.source_claim_mail m where m.business_id = pg_temp.shop(n) $$;
update app.source_claim_mail set status = 'opted_out' where status = 'held' and business_id not in (select pg_temp.shop(n) from generate_series(1, 8) n); -- other suites' shops stay out of the counts
select test.eq('an address nobody read on the shop''s own page is held', pg_temp.why(1), 'no public page with the address on record');
select app.source_mail_fact(pg_temp.shop(n), 'info-inv' || n || '@example.test', 'https://inv' || n || '.example.test/contact', false) from generate_series(1, 8) n;
select test.eq('read on a page where a visitor may have written it, it is held', pg_temp.why(1), 'the page may show the address of somebody else');
update app.source_claim_mail set page_sure = page_email where business_id in (select pg_temp.shop(n) from generate_series(1, 8) n);
select test.eq('read on its page it is ready', pg_temp.why(1), null);
update app.source_claim_mail set to_email = 'jane.doe@example.test', page_email = 'jane.doe@example.test', page_sure = 'jane.doe@example.test' where business_id = pg_temp.shop(1);
select test.eq('an address that may be one person''s is held', pg_temp.why(1), 'the address may be one person''s');
update app.source_claim_mail set to_email = 'info@other.example.test', page_email = 'info@other.example.test', page_sure = 'info@other.example.test' where business_id = pg_temp.shop(1);
select test.eq('and so is a mailbox somewhere else', pg_temp.why(1), 'not an address at the shop''s own website');
update app.source_claim_mail set to_email = 'info-inv1@example.test', page_email = 'info-inv1@example.test', page_sure = 'info-inv1@example.test' where business_id = pg_temp.shop(1);
update app.source_business set site_read_at = now() - interval '61 days' where id = pg_temp.shop(1);
select test.eq('a page read long ago proves nothing', pg_temp.why(1), 'the page was read more than 60 days ago');
update app.source_business set site_read_at = now() where id = pg_temp.shop(1);
update app.place set region = 'QC' where id = 'ottawa';
select test.eq('Quebec waits for an invitation in French', pg_temp.why(1), 'Quebec: the invitation is not in French yet');
update app.place set region = 'ON' where id = 'ottawa';
select test.eq('mailboxes of a business and of a person', (select string_agg(app.is_shared_mailbox(x)::text, ',' order by o) from unnest(array['info@example.test', 'rentals.north@example.test', 'northtents@northtents.example.test', 'infosam@example.test', 'sam@example.test', null]) with ordinality u(x, o)), 'true,true,true,false,false,false');
select app.source_mail_fact(pg_temp.shop(2), 'info-inv2@example.test', 'https://inv2.example.test/contact', true);
select test.eq('a note against commercial email holds it', pg_temp.why(2), 'the page asks for no commercial email');
update app.source_claim_mail set to_email = 'map@example.test' where business_id = pg_temp.shop(3);
select test.eq('another address than the page shows is held', pg_temp.why(3), 'no public page with the address on record');
select app.email_suppress('info-inv4@example.test', 'unsubscribe');
select test.eq('an address that asked for no email is held', pg_temp.why(4), 'the address asked for no email');
update app.source_business set no_solicit = true where id = pg_temp.shop(5);
select test.eq('so is a site with the note', pg_temp.why(5), 'the page asks for no commercial email');

update app.setting set value = 'true', updated_at = now() where key = 'sourced_claim_email_on';
update app.setting set value = '""' where key in ('invite_mail_address', 'mail_events_at');
select test.eq('no mailing address: refused', app.api('source_claim_release') ->> 'stopped', 'the mailing address is empty');
update app.setting set value = '"100 Sample Street, Toronto, Ontario M5V 0A0"' where key = 'invite_mail_address';
select test.eq('no bounce reports: refused', app.api('source_claim_release') ->> 'stopped', 'bounce and complaint reports are not connected');
select app.api('mail_event', '{"connected": true}');
select test.eq('the site may read the mailing address', app.api('site_boot') #>> '{settings,invite_mail_address}', '100 Sample Street, Toronto, Ontario M5V 0A0');
select test.ok('the invitation settings stay private', app.api('site_boot') #> '{settings,invite_contact}' is null);

select pg_get_functiondef('app.invite_turn(text,boolean,date)'::regprocedure) as real_turn \gset
create or replace function app.invite_turn(p_email text, p_second boolean, p_day date) returns boolean language sql immutable set search_path = app, pg_temp as 'select true'; -- 0209: every day is a turn here
-- the warm-up
update app.setting set value = case key when 'invite_from_hour' then '0' else '24' end::jsonb where key in ('invite_from_hour', 'invite_to_hour');
update app.source_claim_mail set invited_at = null where invited_at is not null and business_id not in (select pg_temp.shop(n) from generate_series(1, 8) n);
create temp table sent_kept as select business_id, sent_at from app.source_claim_mail where sent_at is not null; update app.source_claim_mail set sent_at = null where sent_at is not null;
select test.eq('25 on the first day (0218)', app.invite_room_today(), 25);
update app.source_claim_mail set sent_at = now() where business_id = pg_temp.shop(2);
select test.eq('today itself changes nothing', app.invite_room_today(), 25);
update app.source_claim_mail set sent_at = now() - interval '20 days' where business_id in (pg_temp.shop(2), pg_temp.shop(3));
select test.eq('50 after one day with invitations, however long ago', app.invite_room_today(), 50);
update app.source_claim_mail set sent_at = now() - interval '9 days' where business_id = pg_temp.shop(3);
select test.eq('100 after two', app.invite_room_today(), 100);
update app.source_claim_mail set sent_at = now() - interval '5 days' where business_id = pg_temp.shop(4); update app.source_claim_mail set sent_at = now() - interval '4 days' where business_id = pg_temp.shop(5);
select test.eq('and never above the limit', app.invite_room_today(), 200);
update app.source_claim_mail m set sent_at = (select sent_at from sent_kept k where k.business_id = m.business_id) where m.sent_at is not null or exists (select 1 from sent_kept k where k.business_id = m.business_id);
update app.setting set value = '2' where key = 'invite_warm_start';
update app.setting set value = '0' where key = 'invite_to_hour';
select test.eq('outside the hours nothing goes out (0218)', app.api('source_claim_release') ->> 'stopped', 'outside the hours for invitations');
update app.setting set value = '24' where key = 'invite_to_hour';
select app.api('source_claim_release') as r1 \gset
select test.eq('today''s number holds, also when the job runs again', jsonb_array_length(:'r1'::jsonb -> 'notices') || '/' || jsonb_array_length(app.api('source_claim_release') -> 'notices'), '2/0');
select test.ok('an invitation carries the address and the contact', :'r1'::jsonb #>> '{notices,0,data,address}' like '100 Sample%' and :'r1'::jsonb #>> '{notices,0,data,contact}' = (app.setting('support_email') #>> '{}'));
update app.setting set value = '25' where key = 'invite_warm_start';
update app.source_claim_mail set to_email = page_email where business_id = pg_temp.shop(3);
update app.source_claim_mail set to_email = 'info-inv1@example.test', page_email = 'info-inv1@example.test', page_sure = 'info-inv1@example.test' where business_id = pg_temp.shop(8);
select app.api('source_claim_release') as r2 \gset
select test.ok('invited once: the same address on another shop is not written to again', pg_temp.why(8) = 'the address was invited already' and (select count(*) from jsonb_array_elements((:'r1'::jsonb -> 'notices') || (:'r2'::jsonb -> 'notices')) n where n #>> '{to,0}' = 'info-inv1@example.test') = 1);
select test.eq('each with the proof kept (0200)', (select count(*) from app.source_claim_mail where invited_at is not null and business_id in (select pg_temp.shop(n) from generate_series(1, 8) n) and proof ->> 'address' = to_email and proof ->> 'page' = found_url)::integer, 4);
select test.eq('shops 1, 3, 6 and 7 got one each', (select string_agg(n #>> '{to,0}', ',' order by n #>> '{to,0}') from jsonb_array_elements((:'r1'::jsonb -> 'notices') || (:'r2'::jsonb -> 'notices')) n), 'info-inv1@example.test,info-inv3@example.test,info-inv6@example.test,info-inv7@example.test');

-- the queue: its own sender, replies to the desk, recorded as sent by SES, held while the switch is off
select app.api('notify', jsonb_build_object('rows', jsonb_agg(jsonb_build_object('to', n #>> '{to,0}', 'subject', 'Sample', 'html', '<p>Sample</p>', 'text', 'Sample', 'category', 'marketing', 'unsubscribe_url', 'https://ajar.rent/api/unsubscribe/business?t=x', 'code', 'business_claim_invite', 'note', '', 'link', null, 'sms', null)))) from jsonb_array_elements((:'r1'::jsonb -> 'notices') || (:'r2'::jsonb -> 'notices')) n;
select test.eq('sent from its own address, replies go to the desk', (select string_agg(distinct from_address || ' ' || reply_to, ',') from app.notification_outbox where template = 'business_claim_invite' and to_address like 'info-inv_@example.test'), 'hello@listings.ajar.rent ' || (app.setting('support_email') #>> '{}'));
select test.ok('another email keeps the usual sender', not exists (select 1 from app.notification_outbox where template is distinct from 'business_claim_invite' and (from_address is not null or reply_to is not null)));
create or replace function pg_temp.due() returns bigint language sql as $$ select count(*) from jsonb_array_elements(app.api('outbox_due', '{"limit": 1000}') -> 'rows') r where r ->> 'fromAddress' = 'hello@listings.ajar.rent' $$;
update app.setting set value = 'false' where key = 'sourced_claim_email_on';
select test.eq('switched off, what is queued waits too', pg_temp.due(), 0::bigint);
update app.setting set value = 'true', updated_at = now() where key = 'sourced_claim_email_on';
update app.notification_outbox set status = 'sent' where status = 'queued' and template is distinct from 'business_claim_invite';
select test.ok('switched on, it is due', pg_temp.due() >= 1);
update app.notification_outbox set status = 'queued' where template = 'business_claim_invite';
-- 0218: not sent on its day, so never: held again, and it may be released again
create temp table late as select id, to_address, status, created_at from app.notification_outbox where template = 'business_claim_invite' and to_address = 'info-inv3@example.test';
create temp table late_mail as select business_id, status, released_at, invited_at from app.source_claim_mail where to_email = 'info-inv3@example.test' and invited_at is not null;
update app.notification_outbox set created_at = now() - interval '1 day' where id in (select id from late);
select test.ok('yesterday''s is not due today', not exists (select 1 from jsonb_array_elements(app.api('outbox_due', '{"limit": 1000}') -> 'rows') r where (r ->> 'id')::uuid in (select id from late)));
select app.invite_take_back();
select test.eq('it is held again and its email is closed', (select m.status || ' ' || (m.invited_at is null) || ' ' || o.status from app.source_claim_mail m, late_mail l, app.notification_outbox o, late where m.business_id = l.business_id and o.id = late.id), 'held true suppressed');
select test.eq('today''s stay in the queue', (select count(*) from app.source_claim_mail where status = 'queued' and invited_at is not null and to_email in ('info-inv1@example.test', 'info-inv6@example.test')), 2::bigint);
update app.notification_outbox o set status = l.status, created_at = l.created_at from late l where l.id = o.id;
update app.source_claim_mail m set status = l.status, released_at = l.released_at, invited_at = l.invited_at from late_mail l where l.business_id = m.business_id;
select app.api('outbox_result', jsonb_build_object('results', (select jsonb_agg(jsonb_build_object('id', id, 'status', 'sent', 'provider', 'ses', 'message_id', 'm-' || id)) from app.notification_outbox where template = 'business_claim_invite' and to_address like 'info-inv_@example.test')));
select test.eq('and counted as sent', (app.invite_counts() ->> 'sent')::integer, 4);

-- what happens to them: opened, claimed, unsubscribed, bounced, unwanted
select n #>> '{data,token}' as t1, n #>> '{data,remove}' as k1 from jsonb_array_elements((:'r1'::jsonb -> 'notices') || (:'r2'::jsonb -> 'notices')) n where n #>> '{to,0}' = 'info-inv1@example.test' \gset
select n #>> '{data,remove}' as k3 from jsonb_array_elements((:'r1'::jsonb -> 'notices') || (:'r2'::jsonb -> 'notices')) n where n #>> '{to,0}' = 'info-inv3@example.test' \gset
select app.api('source_claim_peek', jsonb_build_object('token', :'t1'));
select test.eq('reading the page alone counts nothing', (app.invite_counts() ->> 'opened')::integer, 0);
select app.api('source_claim_seen', jsonb_build_object('token', :'t1')); select app.api('source_claim_seen', jsonb_build_object('token', :'t1'));
select app.api('source_claim', jsonb_build_object('token', :'t1'));
select app.api('source_opt_out', jsonb_build_object('token', :'k3'));
select app.api('mail_event', '{"events": [{"kind": "bounce", "email": "INFO-INV6@example.test"}, {"kind": "open", "email": "info-inv7@example.test"}]}') as e1 \gset
select test.eq('Admin sees every number', (select string_agg((app.invite_counts() ->> k), ',' order by o) from unnest(array['sent', 'opened', 'claimed', 'unsubscribed', 'bounced', 'complained']) with ordinality x(k, o)), '4,1,1,1,1,0');
select test.ok('an address that bounced gets no more email', exists (select 1 from app.email_suppression where address = 'info-inv6@example.test'));
select test.eq('one bounce does not stop it', (:'e1'::jsonb ->> 'n') || coalesce(:'e1'::jsonb ->> 'stopped', ''), '1');
update app.source_claim_mail set sent_at = now(), bounced_at = now() where business_id = pg_temp.shop(2);
select test.eq('two do not either, however few were sent (0218)', app.invite_stop(), null);
update app.source_claim_mail set sent_at = now(), bounced_at = now() where business_id = pg_temp.shop(5);
select test.ok('three of a few do', app.invite_stop() like 'more than 3 in 100%');
insert into app.account (email, name, place_id, lister_status, lister_type, marketing_email) select 'stop-' || n || '@sourced.example.test', 'stop-' || n, 'ottawa', 'approved', 'business', false from generate_series(1, 100) n;
insert into app.source_business (source, source_ref, name, place_id, account_id, listed, slug) select 'fixture', a.name, a.name, 'ottawa', a.id, false, a.name from app.account a where a.email like 'stop-%@sourced.example.test';
insert into app.source_claim_mail (business_id, to_email, status, sent_at) select id, source_ref || '@example.test', 'queued', now() - interval '1 minute' from app.source_business where source_ref like 'stop-%';
update app.setting set updated_at = now() - interval '5 minutes' where key = 'sourced_claim_email_on';
select test.eq('three of 100 do not (0218)', app.invite_stop(), null);
update app.source_claim_mail set bounced_at = now() where business_id in (select id from app.source_business where source_ref in ('stop-1', 'stop-2'));
update app.source_claim_mail set sent_at = now() - interval '2 hours' where bounced_at is not null and sent_at is not null;
update app.setting set updated_at = now() - interval '3 hours' where key = 'sourced_claim_email_on';
select test.ok('those that came back late count too', app.invite_stop() like 'more than 3 in 100%');
update app.setting set updated_at = now() - interval '1 minute' where key = 'sourced_claim_email_on';
delete from app.source_business where source_ref like 'stop-%'; delete from app.account where email like 'stop-%@sourced.example.test';
select test.eq('the next run turns the switch off and says why', app.api('source_claim_release') ->> 'stopped', 'more than 3 in 100 invitations came back');
select test.eq('it is off', app.setting('sourced_claim_email_on') #>> '{}', 'false');
select test.ok('with a To do for the Admin', exists (select 1 from app.todo where subject = 'invite-stop' and done_at is null and role = 'admin'));
select pg_sleep(0.01); update app.setting set value = 'true', updated_at = clock_timestamp() where key = 'sourced_claim_email_on';
select test.eq('an Admin who turns it on again starts a new count', app.invite_stop(), null);
select test.eq('one complaint stops it at once', app.api('mail_event', '{"events": [{"kind": "complaint", "email": "info-inv7@example.test"}]}') ->> 'stopped', 'a shop marked an invitation as unwanted');
select test.eq('the switch is off', app.setting('sourced_claim_email_on') #>> '{}', 'false');
update app.todo set done_at = now() where subject = 'invite-stop' and done_at is null;
update app.setting set value = '""' where key in ('invite_mail_address', 'mail_events_at');
update app.setting set value = '100' where key = 'invite_daily_cap';
delete from app.notification_outbox where template = 'business_claim_invite' and to_address like 'info-inv_@example.test';

:real_turn;
-- a claim gives an unconfirmed member account at the same address the same hand-over
select pg_temp.fill('info-inv8@example.test') as g \gset
update app.source_business set claimed_at = null, listed = true, claim_token_hash = app.token_hash('claim-raw-token-154'), claim_token_expires_at = now() + interval '1 day' where id = pg_temp.shop(8);
update app.source_claim_mail set to_email = 'info-inv8@example.test' where business_id = pg_temp.shop(8);
select app.api('source_claim', '{"token": "claim-raw-token-154"}');
select test.eq('the claim clears what the first person set', pg_temp.clean(:'g'), '');
delete from app.source_business where id in (select pg_temp.shop(n) from generate_series(1, 8) n); -- the next suites count their own shops

-- what the migration did to the website prices holds for what is stored
select test.eq('no price of a dollar or less is left, but for linen, party things and kitchenware', (select count(*) from app.source_item where ref is not null and tag not in ('linen', 'party', 'kitchen') and least(price_day_cents, price_weekend_cents, price_week_cents, price_flat_cents) <= 100), 0::bigint);
