-- 0154: account set-up is finished by the owner of the address. The owner comes in by a sign-in link, a reset link, the
-- confirm link, the Almash login or a business claim: settings made before start afresh, records stay. A confirmed account, and the
-- person who confirms while signed in to that account, keep everything.
select test.suite('account_setup');
create or replace function pg_temp.tok(t text) returns text language sql as $$ select encode(sha256(t::bytea), 'hex') $$;

-- an account with every kind of setting on it, and records: a draft listing, a rental under way with its payment, a message
create function pg_temp.full_account(p_tag text, p_confirmed boolean) returns uuid language plpgsql as $$
declare v uuid; v_other uuid; l uuid; q uuid; s uuid; b uuid;
begin
  v := (app.api('account_register', jsonb_build_object('email', p_tag || '@example.test', 'name', 'Sam Setup', 'password_hash', 'first')) ->> 'id')::uuid;
  v_other := (app.api('account_register', jsonb_build_object('email', p_tag || '-other@example.test', 'name', 'Olga Other', 'password_hash', 'x')) ->> 'id')::uuid;
  perform app.api('session_create', jsonb_build_object('account_id', v, 'token_hash', pg_temp.tok(p_tag || '-s')));
  perform app.api('token_create', jsonb_build_object('account_id', v, 'kind', 'reset', 'token_hash', pg_temp.tok(p_tag || '-older'), 'minutes', 60));
  perform app.api('push_register', jsonb_build_object('account_id', v, 'platform', 'android', 'token', 'device-token-' || p_tag || '-0123456789'));
  insert into app.push_pref (who, topics) values ('a:' || v, array['offers']);
  insert into app.text_outbox (account_id, to_phone, code, body) values (v, '+15550100154', 'rental_pickup_soon', 'Pickup soon');
  insert into app.payout_bank (party_id, account_holder, institution_no, transit_no, account_no, account_last4, verified_at) values (v, 'Sam Setup', '004', '12345', 'v1.aaa.bbb', '4567', now()) returning id into b;
  insert into app.payout (party_id, reference, amount_cents, eligible_at, bank_id, approved_at) values (v, 'SU-' || p_tag, 5000, now(), b, now());
  insert into app.connect_account (party_id, account_id) values (v, 'acct_' || p_tag);
  insert into app.payment_customer (party_id, customer_id, method_id, card_brand, card_last4) values (v, 'cus_' || p_tag, 'pm_' || p_tag, 'visa', '4242');
  insert into app.subscription (account_id, product, price_cents, period_end) values (v, 'store_domain', 1500, now() + interval '20 days');
  insert into app.id_check (account_id, status, doc_kind, reviewed_at, valid_until) values (v, 'approved', 'passport', now(), current_date + 300);
  insert into app.notify_pref (account_id, type, email) select v, code, false from app.notify_type where not locked limit 1;
  insert into app.notify_setting (account_id, frequency) values (v, 'weekly');
  insert into app.shop (account_id, handle, name, bio, logo_key, store_on, custom_domain, domain_status) values (v, 'su-' || p_tag, 'Sam''s rentals', 'First words', 'shop/' || p_tag || '.webp', true, p_tag || '.example.test', 'pending');
  insert into app.privacy_request (account_id, kind, due_at) values (v, 'delete', now() + interval '30 days');
  insert into app.account_deletion_request (account_id) values (v);
  update app.account set phone = '+15550100154', phone_verified_at = now(), place_id = 'toronto', bio = 'First bio', lister_status = 'approved', lister_type = 'business', lister_answers = '{"business_name": "First"}', rental_terms = 'First terms',
    saved_alerts = true, refund_to = 'wallet', birth_month = 2, birth_day = 3, birthday_set_at = now(), email_verified_at = case when p_confirmed then now() end where id = v;
  l := (app.api('listing_start', jsonb_build_object('account_id', v)) ->> 'id')::uuid;
  insert into app.listing_ical (listing_id, token_sha256) values (l, pg_temp.tok(p_tag || '-cal'));
  insert into app.saved_listing (account_id, listing_id) values (v, l);
  insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents) values (l, v_other, v, current_date, current_date + 2, 'active', 1000, 2000) returning id into q;
  insert into app.rent_request_message (request_id, from_role, body) values (q, 'lister', 'See you soon');
  insert into app.payment (reference, party_id, kind, status, amount_cents, intent_id) values ('SU-pay-' || p_tag, v, 'charge', 'pending', 5000, 'pi_' || p_tag);
  insert into app.wallet_entry (account_id, amount_cents, kind, note) values (v, 700, 'adjust', 'Test credit');
  return v;
end $$;
-- every setting on the account that is still there, by name
create function pg_temp.settings(p uuid) returns text language sql as $$
  select coalesce(string_agg(n, ', ' order by n), 'none') from (
    select unnest(array[case when a.password_hash is not null then 'password' end, case when a.phone is not null or a.phone_verified_at is not null then 'phone' end, case when a.bio is not null or a.place_id is not null then 'bio' end,
      case when a.lister_status <> 'none' or a.lister_type is not null or a.lister_answers <> '{}' or a.rental_terms <> '' then 'lister' end, case when a.birth_month is not null then 'birthday' end,
      case when a.marketing_email or a.saved_alerts or a.refund_to <> 'card' then 'choices' end]) as n from app.account a where a.id = p
    union all select 'session' where exists (select 1 from app.account_session where account_id = p)
    union all select 'link' where exists (select 1 from app.account_token where account_id = p and used_at is null)
    union all select 'device' where exists (select 1 from app.push_device where account_id = p) or exists (select 1 from app.push_pref where who = 'a:' || p)
    union all select 'text' where exists (select 1 from app.text_outbox where account_id = p and status = 'queued')
    union all select 'bank' where app.api('bank', jsonb_build_object('account_id', p)) <> 'null'::jsonb or exists (select 1 from app.payout where party_id = p and (bank_id is not null or approved_at is not null)) or exists (select 1 from app.connect_account where party_id = p)
    union all select 'card' where exists (select 1 from app.payment_customer where party_id = p)
    union all select 'plan' where exists (select 1 from app.subscription where account_id = p and status <> 'ended' and not cancel_at_period_end)
    union all select 'id' where exists (select 1 from app.id_check where account_id = p and status <> 'rejected')
    union all select 'notify' where exists (select 1 from app.notify_pref where account_id = p) or exists (select 1 from app.notify_setting where account_id = p)
    union all select 'shop' where exists (select 1 from app.shop where account_id = p and (bio <> '' or logo_key is not null or store_on or custom_domain is not null))
    union all select 'saved' where exists (select 1 from app.saved_listing where account_id = p)
    union all select 'calendar link' where exists (select 1 from app.listing_ical i join app.listing l on l.id = i.listing_id where l.account_id = p)
    union all select 'request' where exists (select 1 from app.privacy_request where account_id = p and status = 'open') or exists (select 1 from app.account_deletion_request where account_id = p and status = 'requested')) x where n is not null $$;
create function pg_temp.records(p uuid) returns text language sql as $$
  select concat_ws(' ', (select count(*) from app.listing where account_id = p), (select count(*) from app.rent_request where lister_id = p), (select count(*) from app.rent_request_message m join app.rent_request q on q.id = m.request_id where q.lister_id = p),
    (select count(*) from app.payment where party_id = p), (select count(*) from app.payout where party_id = p), app.wallet_balance(p), (select name from app.account where id = p)) $$;
create function pg_temp.link(p uuid, p_kind text, p_tok text) returns void language sql as $$ select app.api('token_create', jsonb_build_object('account_id', p, 'kind', p_kind, 'token_hash', pg_temp.tok(p_tok), 'minutes', 60)) $$;
\set ALL 'bank, bio, birthday, calendar link, card, choices, device, id, link, lister, notify, password, phone, plan, request, saved, session, shop, text'
\set REC '1 1 1 1 1 700 Sam Setup'

-- each way in
select pg_temp.full_account('su-link', false) as a \gset
select test.eq('the account has every setting to start with', pg_temp.settings(:'a'), :'ALL');
select pg_temp.link(:'a', 'link', 'su-1');
select test.eq('a sign-in link finishes the set-up', app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-1'), 'kind', 'link')), jsonb_build_object('account_id', :'a', 'setup', true));
select test.eq('sign-in link: the settings start afresh', pg_temp.settings(:'a'), 'none');
select test.eq('sign-in link: the records stay', pg_temp.records(:'a'), :'REC');
select test.ok('sign-in link: the address is confirmed', (select email_verified_at is not null from app.account where id = :'a'));
select test.ok('support is asked to look at the rental under way', exists (select 1 from app.todo where subject = 'setup:' || :'a' and done_at is null));
select test.ok('the audit log has it', exists (select 1 from app.audit_log where action = 'account.setup' and subject = :'a'));
select test.ok('the ID pictures keep a removal date', (select purge_after is not null from app.id_check where account_id = :'a'));
select app.payment_record(jsonb_build_object('kind', 'charge', 'reference', 'SU-pay-su-link', 'party_id', :'a', 'intent', '{"id": "pi_su-link", "amount": 5000, "status": "succeeded", "customer_id": "cus_su-link", "method_id": "pm_su-link"}'::jsonb));
select test.ok('an older payment that settles later is recorded and keeps no card', (select status = 'succeeded' from app.payment where intent_id = 'pi_su-link') and not exists (select 1 from app.payment_customer where party_id = :'a'));

select pg_temp.full_account('su-reset', false) as a \gset
select pg_temp.link(:'a', 'reset', 'su-2');
select app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-2'), 'kind', 'reset'));
select test.eq('reset link: the settings start afresh', pg_temp.settings(:'a'), 'none');
select test.eq('reset link: the records stay', pg_temp.records(:'a'), :'REC');

select pg_temp.full_account('su-almash', false) as a \gset
select test.eq('the Almash login opens the account', app.api('almash_signin', '{"email": "su-almash@example.test"}') ->> 'id', :'a');
select test.eq('Almash login: the settings start afresh', pg_temp.settings(:'a'), 'none');
select test.eq('Almash login: the records stay', pg_temp.records(:'a'), :'REC');

-- the confirm link
select pg_temp.full_account('su-out', false) as a \gset
select pg_temp.link(:'a', 'verify', 'su-3');
select test.eq('the confirm link, signed out, finishes the set-up', app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-3'), 'kind', 'verify', 'signed_in', null)) ->> 'setup', 'true');
select test.eq('confirm link, signed out: the settings start afresh', pg_temp.settings(:'a'), 'none');
select test.eq('confirm link, signed out: the records stay', pg_temp.records(:'a'), :'REC');
select test.throws('the confirm link works once', format($$select app.api('token_use', jsonb_build_object('token_hash', %L, 'kind', 'verify', 'signed_in', null))$$, pg_temp.tok('su-3')), 'already used');
select pg_temp.full_account('su-else', false) as a \gset
select pg_temp.link(:'a', 'verify', 'su-4');
select app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-4'), 'kind', 'verify', 'signed_in', (select id from app.account where email = 'su-else-other@example.test')));
select test.eq('signed in to a different account counts as signed out', pg_temp.settings(:'a'), 'none');
select pg_temp.full_account('su-in', false) as a \gset
select pg_temp.link(:'a', 'verify', 'su-5');
select test.eq('signed in to that account: confirmed, nothing to set up', app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-5'), 'kind', 'verify', 'signed_in', :'a')) ->> 'setup', 'false');
select test.eq('signed in to that account: every setting stays', pg_temp.settings(:'a'), :'ALL');
select test.ok('and the address is confirmed', (select email_verified_at is not null from app.account where id = :'a'));
select pg_temp.full_account('su-old', false) as a \gset
select pg_temp.link(:'a', 'verify', 'su-6');
select app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-6'), 'kind', 'verify'));
select test.eq('the site version before this one confirms as it did', pg_temp.settings(:'a'), :'ALL');

-- a confirmed account loses nothing, whichever way in
select pg_temp.full_account('su-conf', true) as a \gset
select pg_temp.link(:'a', 'link', 'su-7'); select pg_temp.link(:'a', 'reset', 'su-8'); select pg_temp.link(:'a', 'verify', 'su-9');
select app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-7'), 'kind', 'link'));
select app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-8'), 'kind', 'reset'));
select test.eq('a confirm link on a confirmed account sets nothing up', app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-9'), 'kind', 'verify', 'signed_in', null)) ->> 'setup', 'false');
select app.api('almash_signin', '{"email": "su-conf@example.test"}');
select test.eq('a confirmed account keeps every setting', pg_temp.settings(:'a'), :'ALL');
select test.eq('and every record', pg_temp.records(:'a'), :'REC');

-- a suspended account stays as it is
select pg_temp.full_account('su-susp', false) as a \gset
update app.account set suspended_at = now(), suspended_reason = 'test' where id = :'a';
select pg_temp.link(:'a', 'verify', 'su-10');
select test.throws('a suspended account is not set up', format($$select app.api('token_use', jsonb_build_object('token_hash', %L, 'kind', 'verify', 'signed_in', null))$$, pg_temp.tok('su-10')), 'suspended');
select test.eq('and keeps its settings for the team to read', pg_temp.settings(:'a'), :'ALL');

-- a business Ajar prepared itself keeps what Ajar filled in
insert into app.account (email, name, place_id, lister_status, lister_type, marketing_email) values ('su-shop@example.test', 'Setup Shop', 'toronto', 'approved', 'business', false) returning id as a \gset
select pg_temp.link(:'a', 'link', 'su-11');
select app.api('token_use', jsonb_build_object('token_hash', pg_temp.tok('su-11'), 'kind', 'link'));
select test.ok('a prepared business account stays approved and is confirmed', (select lister_status = 'approved' and lister_type = 'business' and place_id = 'toronto' and email_verified_at is not null from app.account where id = :'a'));

-- a claim from the inbox of a member who never confirmed
select pg_temp.full_account('su-claim', false) as a \gset
insert into app.account (email, name, lister_status, lister_type) values ('b-su@sourced.ajar.rent', 'Setup Marquees', 'approved', 'business') returning id as biz \gset
insert into app.source_business (source, source_ref, name, place_id, email, account_id, slug, claim_token_hash, claim_token_expires_at) values ('osm', 'node/154154', 'Setup Marquees', 'toronto', 'su-claim@example.test', :'biz', 'setup-marquees-154', app.token_hash('su-claim-token'), now() + interval '1 day');
select test.eq('a business claim joins the member', app.api('source_claim', '{"token": "su-claim-token"}') ->> 'account_id', :'a');
select test.eq('business claim: the settings start afresh', pg_temp.settings(:'a'), 'none');
delete from app.source_business where source_ref = 'node/154154';  -- the sourcing suite counts its own

-- payout bank details wait for the confirmed email
select app.api('account_register', '{"email": "su-bank@example.test", "name": "Bo Bank", "password_hash": "x"}') ->> 'id' as a \gset
select format($$select app.api('bank_save', jsonb_build_object('account_id', %L, 'account_holder', 'Bo Bank', 'institution_no', '004', 'transit_no', '12345', 'account_no', 'v1.aaa.bbb', 'account_last4', '4567'))$$, :'a') as save \gset
select test.throws('no bank details before the email is confirmed', :'save', 'Confirm your email first');
update app.account set email_verified_at = now() where id = :'a';
select test.lives('and they are saved after', :'save');

-- the Almash button is an Admin switch, off to start
select test.mk_staff('SuAdm', 'admin') as adm \gset
select test.eq('the Almash button is off to start', app.api('site_boot') #>> '{settings,almash_login_button}', 'false');
select app.door(:'adm', 'aal2', 'admin_do', 'setting_set', '{"key": "almash_login_button", "value": true}');
select test.eq('an Admin turns it on', app.api('site_boot') #>> '{settings,almash_login_button}', 'true');
set role anon;
select test.throws('a browser role cannot finish a set-up', $$select app.account_owner_setup(gen_random_uuid())$$, 'permission denied');
reset role;
