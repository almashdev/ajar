-- 0185 (platform REQ-112): a business takes over its page by itself: who may, what a stranger never gets, the account that opens,
-- and the undo. The rules of every brand are tested in the kit (sql/tests/47_claim.sql); here Ajar's side of them.
select test.suite('claim a business');
insert into app.place (id, name, region, lat, lng, gta, active, shop_town, official_name, tier, area, csd_type) values ('claimville', 'Claimville', 'NL', 48.0, -54.0, false, true, false, 'Claimville', 'single', 'NL', 'Town');
create function pg_temp.id(p text) returns uuid language sql as $$ select id from app.source_business where source_ref = 'claim-' || p $$;
create function pg_temp.start(p_shop text, p_mail text) returns jsonb language sql as $$ select app.api('shop_claim_start', jsonb_build_object('slug', 'claim-' || p_shop, 'email', p_mail, 'name', 'Pat Sample', 'rate_key', 't' || random())) $$;
create function pg_temp.enter(p_token text) returns text language sql as $$ select app.api('shop_claim_enter', jsonb_build_object('token', p_token, 'hours', 336)) ->> 'session' $$;
create function pg_temp.save(p_session text, p jsonb) returns jsonb language sql as $$ select app.api('shop_claim_save', p || jsonb_build_object('session', p_session)) $$;
-- every step after the link; the password only when it is asked for
create function pg_temp.finish(p_session text, p jsonb default '{}') returns jsonb language plpgsql as $$
begin
  perform pg_temp.save(p_session, '{"step": "details", "name": "Pat Sample", "business": "Pine Party Rentals", "phone": "(555) 555-0142", "about": "Tents and tables"}' || p);
  perform pg_temp.save(p_session, jsonb_build_object('step', 'password', 'password_hash', 'claim-' || repeat('h', 60)));
  return pg_temp.save(p_session, jsonb_build_object('step', 'terms', 'agree', true, 'signed', 'Pat Sample', 'sha256', app.api('shop_claim_steps', jsonb_build_object('session', p_session)) #>> '{terms,sha256}'));
end $$;
-- one shop as the import and the website reader leave it, with an account of Ajar's own
create function pg_temp.shop(p text, p_site text, p_shown text) returns void language plpgsql as $$
declare v uuid; b uuid;
begin
  insert into app.account (email, name, lister_status, lister_type, marketing_email) values ('b-' || substr(md5('fixture' || 'claim-' || p), 1, 16) || '@sourced.ajar.rent', 'Pine Rentals', 'approved', 'business', false) returning id into v;
  insert into app.source_business (source, source_ref, name, place_id, lat, lng, account_id, listed, slug, website, email, phone, site_state, site_read_at) values ('fixture', 'claim-' || p, 'Pine Rentals', 'claimville', 48.0, -54.0, v, true, 'claim-' || p, p_site, 'map-' || p || '@example.test', '555-555-0100', 'ok', now()) returning id into b;
  insert into app.source_item (business_id, tag, title, category_id) select b, 'party', label || ' rental', category_id from app.source_tag where tag = 'party';
  insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents) select b, 'party', 'Sample claim tent', category_id, 'claimtent' || p, 5000 from app.source_tag where tag = 'party';
  if p_shown is not null then insert into app.source_claim_mail (business_id, to_email, page_email, page_sure, found_url) values (b, p_shown, p_shown, p_shown, p_site || 'contact'); end if;
end $$;
\set free 'pine.shop' '@gmail.com'
select pg_temp.shop('pine', 'https://pine.example.test/', :'free'), pg_temp.shop('oak', 'https://oak.example.test/', null), pg_temp.shop('elm', 'https://elm.example.test/', null), pg_temp.shop('fir', 'https://fir.example.test/', null);
select test.mk_account('claim-renter') as renter \gset
select (app.api('item_ask_create', jsonb_build_object('phone', '+16135550100', 'account_id', :'renter', 'item_id', (select id from app.source_item where business_id = pg_temp.id('pine') and ref is null), 'start', current_date + 20, 'end', current_date + 22, 'message', 'For a birthday')) ->> 'id') as ask \gset

-- who gets a link
select test.ok('the address its own website shows gets one, also at a mail provider', pg_temp.start('pine', initcap(:'free')) #>> '{send,email}' = :'free');
select test.ok('an address at the domain of the website gets one', pg_temp.start('pine', 'pat@pine.example.test') #>> '{send,email}' = 'pat@pine.example.test');
select test.eq('nobody else: the address of the open map, a look-alike, a longer name, another inbox at a mail provider', (select count(*) from unnest(array['map-pine@example.test', 'pat@p1ne.example.test', 'pat@mail.pine.example.test', 'pat@pine.example.test.evil.example.test', 'other' || '@gmail.com']) m where pg_temp.start('pine', m) -> 'send' <> 'null'), 0::bigint);
select test.eq('the answer is the same for a shop that does not exist', (select string_agg(k, ',' order by k) from jsonb_object_keys(pg_temp.start('nowhere', 'pat@pine.example.test')) k), 'key,send');
select test.eq('each of them is a To do for Support', (select count(*) from app.todo where kind = 'shop_claim' and role = 'support' and done_at is null), 5::bigint);
insert into app.source_business (source, source_ref, name, place_id, account_id, listed, slug, website) select 'fixture', 'claim-oak2', 'Oak North', 'claimville', account_id, true, 'claim-oak2', 'https://www.oak.example.test/north' from app.source_business where id = pg_temp.id('oak');
select test.ok('a website of two shops proves neither', pg_temp.start('oak', 'pat@oak.example.test') -> 'send' = 'null');
update app.source_business set website = 'https://new-elm.example.test/' where id = pg_temp.id('elm');
select test.ok('a website that changed after the first listing proves nothing, whenever that was', pg_temp.start('elm', 'pat@new-elm.example.test') -> 'send' = 'null' and (select not site_first from app.source_business where id = pg_temp.id('elm')));
select test.ok('and nobody there is invited', app.invite_block(jsonb_populate_record(null::app.source_claim_mail, jsonb_build_object('business_id', pg_temp.id('elm'), 'to_email', 'pat@new-elm.example.test'))) = 'the website changed after the shop was listed');
-- an address that hides another host behind an @: one reader of hosts for the change, the sharing and the proof
select pg_temp.shop('bay', 'https://bay.example.test/', null);
update app.source_business set website = 'https://bay.example.test:x@evil.example.test/' where id = pg_temp.id('bay');
select test.ok('a website with a name before an @ proves nothing, for either of its two hosts', pg_temp.start('bay', 'thief@evil.example.test') -> 'send' = 'null' and pg_temp.start('bay', 'pat@bay.example.test') -> 'send' = 'null' and (select not site_first from app.source_business where id = pg_temp.id('bay')));
select app.api('source_import', jsonb_build_object('place_id', 'claimville', 'source', 'fixture', 'data', jsonb_build_object('elements', jsonb_build_array(
  jsonb_build_object('type', 'node', 'id', 'claimbad', 'lat', 48.2, 'lon', -54.2, 'tags', jsonb_build_object('name', 'Sample Dock Tents', 'shop', 'rental', 'rental', 'party', 'website', 'https://dock.example.test:x@evil.example.test/')),
  jsonb_build_object('type', 'node', 'id', 'claimgood', 'lat', 48.4, 'lon', -54.4, 'tags', jsonb_build_object('name', 'Sample Hill Tents', 'shop', 'rental', 'rental', 'party', 'website', 'https://hill.example.test/'))))));
select test.eq('and the import does not take it in', (select string_agg(coalesce(website, 'none'), ' ' order by source_ref) from app.source_business where source_ref in ('node/claimbad', 'node/claimgood')), 'none https://hill.example.test/');
-- the address the website shows is read again and again, also after an invitation
select pg_temp.shop('yew', 'https://yew.example.test/', 'old.yew' || '@gmail.com');
update app.source_claim_mail set status = 'queued', invited_at = now() where business_id = pg_temp.id('yew');
select test.ok('an address the website shows is a proof', app.biz_claim_auto(pg_temp.id('yew'), 'old.yew' || '@gmail.com') = 'site_email');
select app.source_site_save(jsonb_build_object('ids', jsonb_build_array(pg_temp.id('yew')), 'whole', true, 'state', 'ok', 'items', '[]'::jsonb));
select test.ok('and no longer when the website dropped it', app.biz_claim_auto(pg_temp.id('yew'), 'old.yew' || '@gmail.com') is null);
-- two shops with a page each at one booking website: the reader reads one page for both
select pg_temp.shop('vic', 'https://portal.example.test/pine', null), pg_temp.shop('bad', 'https://portal.example.test/aaa-evil', null);
update app.source_business set site_read_at = null where id in (pg_temp.id('vic'), pg_temp.id('bad'));
\set thief 'claim.thief' '@gmail.com'
update app.setting set value = 'true' where key = 'sourcing_on';
select x as portal from jsonb_array_elements(app.source_sites_due('{"region": "NL", "limit": 1000}') -> 'sites') x where x ->> 'site' = 'portal.example.test' \gset
update app.setting set value = 'false' where key = 'sourcing_on';
select test.eq('they are one website for the reader, which reads the page of one of them', jsonb_array_length(:'portal'::jsonb -> 'ids') || ' ' || (:'portal'::jsonb ->> 'website'), '2 https://portal.example.test/aaa-evil');
select app.source_site_save(jsonb_build_object('ids', :'portal'::jsonb -> 'ids', 'whole', true, 'state', 'ok', 'items', '[]'::jsonb, 'email', :'thief', 'email_url', 'https://portal.example.test/aaa-evil', 'email_sure', true));
select test.ok('the address on the page of one is not the address of the other', pg_temp.start('vic', :'thief') -> 'send' = 'null');
select test.eq('nor kept for either, also not to invite', (select count(*) from app.source_business b left join app.source_claim_mail m on m.business_id = b.id where b.id in (pg_temp.id('vic'), pg_temp.id('bad')) and :'thief' in (b.email, m.page_email, m.to_email)), 0::bigint);
-- what was written down that way before this release: the statement of the migration itself
\set mixed `sed -n '/^with mixed as/,/;$/p' db/migrations/*_claim_business.sql`
insert into app.source_claim_mail (business_id, to_email, page_email, found_url) values (pg_temp.id('vic'), :'thief', :'thief', 'https://portal.example.test/aaa-evil') on conflict (business_id) do update set to_email = excluded.to_email, page_email = excluded.page_email, found_url = excluded.found_url;
update app.source_business set email = :'thief', site_email_url = 'https://portal.example.test/aaa-evil' where id = pg_temp.id('vic');
:mixed
select test.ok('is gone', (select page_email is null and found_url is null from app.source_claim_mail where business_id = pg_temp.id('vic')) and (select email is null and site_email_url is null from app.source_business where id = pg_temp.id('vic')) and (select page_email is not null from app.source_claim_mail where business_id = pg_temp.id('pine')));
select test.ok('and two shops of one company with the same website keep it', (select count(distinct app.source_page_key(w)) = 1 from unnest(array['https://chain.example.test/', 'http://www.chain.example.test']) w));
-- a shop that was removed or hidden still counts as another one with this website
select pg_temp.shop('two', 'https://two.example.test/', null), pg_temp.shop('twooff', 'https://two.example.test/', null), pg_temp.shop('sap', 'https://sap.example.test/', null);
update app.source_business set listed = false where id = pg_temp.id('twooff');
select test.ok('a hidden shop with the same website: the domain proves neither', pg_temp.start('two', 'pat@two.example.test') -> 'send' = 'null');
-- a visitor's comment on the website of the shop
create function pg_temp.read(p_sure boolean) returns text language plpgsql as $$ begin
  perform app.source_site_save(jsonb_build_object('ids', jsonb_build_array(pg_temp.id('sap')), 'whole', true, 'state', 'ok', 'items', '[]'::jsonb, 'email', 'sap.shop' || '@gmail.com', 'email_url', 'https://sap.example.test/', 'email_sure', p_sure));
  return coalesce(app.biz_claim_auto(pg_temp.id('sap'), 'sap.shop' || '@gmail.com'), 'a person'); end $$;
select test.eq('an address at a mail provider proves it only when the reader is sure that no visitor wrote it', pg_temp.read(false) || ', ' || pg_temp.read(true) || ', ' || pg_temp.read(null), 'a person, site_email, a person');
update app.source_business set site_state = 'down' where id = pg_temp.id('fir');
select test.ok('nor does a website we could not read', pg_temp.start('fir', 'pat@fir.example.test') -> 'send' = 'null');
update app.source_business set site_state = 'ok' where id = pg_temp.id('fir');

-- the claim, with the request of before
select pg_temp.start('pine', :'free') #>> '{send,token}' as t1 \gset
select test.ok('the page of the link says nothing about requests', app.api('shop_claim_view', jsonb_build_object('token', :'t1'))::text !~* 'birthday|renter|request|gmail\.com.*pine\.shop');
select pg_temp.enter(:'t1') as s1 \gset
select test.throws('the link works once', format($$select app.api('shop_claim_enter', '{"token": "%s"}')$$, :'t1'), 'already used');
select test.ok('an open link is no account yet', not exists (select 1 from app.account where email = :'free') and (select claimed_at is null from app.source_business where id = pg_temp.id('pine')));
select test.ok('the steps say nothing about requests either', app.api('shop_claim_steps', jsonb_build_object('session', :'s1'))::text !~* 'birthday|renter_');
select test.eq('what we know is filled in', app.api('shop_claim_steps', jsonb_build_object('session', :'s1')) #>> '{details,phone}', '555-555-0100');
select pg_temp.finish(:'s1', '{"email": "thief@example.test"}') as d1 \gset
select :'d1'::jsonb ->> 'account_id' as owner \gset
select test.ok('the account is for the address that was proven, with its password, and may list at once', (select email = :'free' and email_verified_at is not null and password_hash like 'claim-%' and lister_status = 'approved' and name = 'Pine Party Rentals' and phone = '+15555550142' from app.account where id = :'owner'));
select test.ok('the request of before waits there', app.api('leads_mine', jsonb_build_object('account_id', :'owner')) #>> '{to_me,0,id}' = :'ask' and app.api('leads_mine', jsonb_build_object('account_id', :'owner')) #>> '{to_me,0,can_answer}' = 'true');
select test.eq('the items of its website wait as drafts', (select count(*) from app.listing where account_id = :'owner' and status = 'draft' and title = 'Sample claim tent'), 1::bigint);
select test.ok('no payout details were asked for', not exists (select 1 from app.payout_bank where party_id = :'owner'));
select test.ok('the page has an owner now: nobody else gets a link, and the open claims ended', pg_temp.start('pine', 'boss@pine.example.test') -> 'send' = 'null' and (select count(*) from app.biz_claim where business_id = pg_temp.id('pine') and status in ('sent', 'check', 'proven')) = 0);
select test.eq('and their To dos closed', (select count(*) from app.todo t join app.biz_claim c on t.subject = 'shop-claim:' || c.id where c.business_id = pg_temp.id('pine') and t.done_at is null), 0::bigint);

-- it was the wrong person
insert into app.listing (account_id, status, title, category_id, place_id, slug) select :'owner', 'published', 'A wrong listing', category_id, 'claimville', 'a-wrong-listing' from app.source_tag where tag = 'party' returning id as wrong \gset
-- a rental that closed and is not paid out, and one whose payout waits
insert into app.payment (kind, status, amount_cents, currency, reference, party_id) values ('charge', 'succeeded', 9000, 'cad', 'CLAIM-1', :'renter') returning id as pay1 \gset
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, price_day_cents, subtotal_cents, total_cents, currency, status, lister_earnings_cents, payment_id, paid_at, closed_at) values (:'wrong', :'renter', :'owner', current_date - 5, current_date - 4, 4500, 9000, 9000, 'CAD', 'closed', 8000, :'pay1', now(), now()) returning id as rent1 \gset
insert into app.payout (party_id, reference, amount_cents, eligible_at, status) values (:'owner', 'CLAIM-2', 7000, now(), 'pending') returning id as out2 \gset
select app.api('session_create', jsonb_build_object('account_id', :'owner', 'token_hash', 'claim-thief'));
insert into app.shop (account_id, handle, name) values (:'owner', 'wrong-shop', 'Wrong shop');
insert into app.payout_bank (party_id, account_holder, institution_no, transit_no, account_no, account_last4) values (:'owner', 'Sample', '000', '00000', '0000000', '0000');
select app.api('item_ask_answer', jsonb_build_object('account_id', :'owner', 'id', :'ask', 'action', 'offer', 'price', '10', 'note', 'Pay me first'));
select test.mk_staff('claim-support', 'support') as sup \gset
select test.mk_staff('claim-admin', 'admin') as adm \gset
select id as c1 from app.biz_claim where business_id = pg_temp.id('pine') and status = 'done' \gset
select test.ok('staff see the claim with its proof', exists (select 1 from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'sourcing', '{}') -> 'claims') c where c ->> 'id' = :'c1' and c ->> 'proof' = 'site_email' and c ->> 'terms_name' = 'Pat Sample'));
select test.throws('Support cannot undo it', format($$select app.door(%L, 'aal2', 'staff_do', 'shop_claim_do', '{"id": "%s", "do": "undo", "note": "Not the owner"}')$$, :'sup', :'c1'));
select app.door(:'adm', 'aal2', 'staff_do', 'shop_claim_do', jsonb_build_object('id', :'c1', 'do', 'undo', 'note', 'The owner phoned us')) as u1 \gset
select test.ok('the page is free again, with its old name and phone', (select claimed_at is null and name = 'Pine Rentals' and phone = '555-555-0100' and account_id <> :'owner' from app.source_business where id = pg_temp.id('pine')));
select test.ok('what the wrong person entered is off', not exists (select 1 from app.listing where account_id = :'owner' and status <> 'archived') and not exists (select 1 from app.shop where account_id = :'owner') and not exists (select 1 from app.payout_bank where party_id = :'owner' and is_current));
select test.ok('that person is signed out and has no way back', not exists (select 1 from app.account_session where account_id = :'owner') and (select password_hash is null and email_verified_at is null and lister_status = 'none' from app.account where id = :'owner'));
select test.ok('the money that waited is held, and none of it goes to that person', (select status = 'held' and approved_at is null from app.payout where id = :'out2') and :'u1'::jsonb #>> '{cleaned,owed}' = '1' and :'u1'::jsonb #>> '{cleaned,owed_cents}' = '8000' and :'u1'::jsonb #>> '{cleaned,held}' = '1');
select test.throws('the account is suspended and draws nothing', format('select app.lister_withdraw(%L)', :'owner'), 'closed');
select test.ok('nor after somebody opens it again: the rental is with Ajar support', (select suspended_at is not null from app.account where id = :'owner') and app.api('request_view', jsonb_build_object('account_id', :'owner', 'id', :'rent1')) is null
  and (select a.email = 'keeper' || '@sourced.ajar.rent' and a.suspended_at is not null from app.rent_request q join app.account a on a.id = q.lister_id where q.id = :'rent1'));
select test.ok('Support is told how much waits', exists (select 1 from app.todo where subject = 'shop-claim-undone:' || :'c1' and detail like '%1 closed and not paid out ($80.00), 1 payouts on hold%'));
select test.ok('and sees no request', app.api('leads_mine', jsonb_build_object('account_id', :'owner')) -> 'to_me' = '[]');
select test.ok('the request waits for the real owner, without the wrong answer', (select status = 'waiting' and note is null and offer_cents is null and lister_id <> :'owner' from app.item_ask where id = :'ask'));
select test.ok('the undo is in the log', exists (select 1 from app.audit_log where action = 'shop_claim.undo' and subject = :'c1'));
select test.ok('the same address needs a person now', pg_temp.start('pine', :'free') -> 'send' = 'null');
select test.ok('and so does every other one of that shop', pg_temp.start('pine', 'pat@pine.example.test') -> 'send' = 'null');
select app.door(:'sup', 'aal2', 'staff_do', 'shop_claim_do', jsonb_build_object('id', (select id from app.biz_claim where business_id = pg_temp.id('pine') and email = 'pat@pine.example.test' and status = 'check'), 'do', 'call', 'note', 'Pat answered at the number in the registry')) #>> '{send,token}' as t5 \gset
select pg_temp.finish(pg_temp.enter(:'t5')) ->> 'account_id' as real \gset
select test.ok('the real owner claims it, and the request is there', app.api('leads_mine', jsonb_build_object('account_id', :'real')) #>> '{to_me,0,id}' = :'ask');

-- a person who is a member already keeps the password, and an undo keeps the member's own things
insert into app.account (email, name, password_hash, email_verified_at) values ('kim@fir.example.test', 'Kim Sample', 'kim-password', now()) returning id as kim \gset
insert into app.listing (account_id, title, created_at) values (:'kim', 'Kim''s own drill', now() - interval '1 year') returning id as drill \gset
select pg_temp.enter(pg_temp.start('fir', 'kim@fir.example.test') #>> '{send,token}') as s2 \gset
select test.eq('no password is asked of a member who has one', app.api('shop_claim_steps', jsonb_build_object('session', :'s2')) ->> 'asks_password', 'false');
select pg_temp.finish(:'s2') ->> 'account_id' as kim2 \gset
select test.ok('the member has the shop', :'kim' = :'kim2' and (select password_hash = 'kim-password' and name = 'Kim Sample' and lister_status = 'approved' from app.account where id = :'kim'));
select app.door(:'adm', 'aal2', 'staff_do', 'shop_claim_do', jsonb_build_object('id', (select id from app.biz_claim where business_id = pg_temp.id('fir') and status = 'done'), 'do', 'undo', 'note', 'Wrong branch'));
select test.ok('after the undo the member has the account of before, suspended until staff looked', (select password_hash = 'kim-password' and suspended_at is not null and lister_status = 'none' and bio is null from app.account where id = :'kim') and (select status = 'draft' from app.listing where id = :'drill') and (select status = 'archived' from app.listing where account_id = :'kim' and title = 'Sample claim tent'));

-- an address typed into the sign-up form by a stranger is no password for the owner's shop
insert into app.account (email, name, password_hash) values ('pat@oak.example.test', 'Stranger', 'stranger-password') returning id as squat \gset
delete from app.source_business where source_ref = 'claim-oak2';
update app.biz_claim set status = 'ended' where business_id = pg_temp.id('oak');
select pg_temp.enter(pg_temp.start('oak', 'pat@oak.example.test') #>> '{send,token}') as s3 \gset
select test.eq('the owner chooses a new one', app.api('shop_claim_steps', jsonb_build_object('session', :'s3')) ->> 'asks_password', 'true');
select pg_temp.finish(:'s3');
select test.ok('and the stranger''s is gone', (select password_hash like 'claim-%' from app.account where email = 'pat@oak.example.test'));

-- a person of the team checked it; the links of the email also take the shop off
select id as c4 from app.biz_claim where business_id = pg_temp.id('elm') \gset
select test.throws('a check needs a word on how', format($$select app.door(%L, 'aal2', 'staff_do', 'shop_claim_do', '{"id": "%s", "do": "call"}')$$, :'sup', :'c4'), 'what you checked');
select app.door(:'sup', 'aal2', 'staff_do', 'shop_claim_do', jsonb_build_object('id', :'c4', 'do', 'call', 'note', 'Lee answered at the number on the website')) #>> '{send,token}' as t4 \gset
select test.ok('then the link goes out, with that proof', length(:'t4') = 64 and (select proof = 'call' and proof_by = :'sup' from app.biz_claim where id = :'c4'));
select test.eq('the reader of an old version, which says nothing about it, makes no address sure', (select count(*) from app.source_claim_mail where business_id = pg_temp.id('yew') and page_sure is not null), 0::bigint);
select test.eq('the choices of the old page work with it', app.api('source_claim_peek', jsonb_build_object('token', :'t4')) ->> 'can_claim', 'true');
select app.api('source_opt_out', jsonb_build_object('token', :'t4'));
select test.ok('remove my business: the shop is off, the claim ended, and the address gets no more', (select opted_out_at is not null from app.source_business where id = pg_temp.id('elm')) and (select status = 'ended' from app.biz_claim where id = :'c4') and exists (select 1 from app.email_suppression where address = 'pat@new-elm.example.test'));
select test.eq('and its link says so', app.api('shop_claim_view', jsonb_build_object('token', :'t4')) ->> 'state', null);

-- our own invitation is a proof for the inbox it went to
select pg_temp.shop('ash', 'https://ash.example.test/', 'hello@ash.example.test');
update app.source_business set claim_token_hash = app.token_hash('ash-invite'), claim_token_expires_at = now() + interval '30 days' where id = pg_temp.id('ash');
update app.source_claim_mail set status = 'queued', invited_at = now() where business_id = pg_temp.id('ash');
select test.eq('its page opens', app.api('shop_claim_view', '{"token": "ash-invite"}') ->> 'state', 'open');
update app.source_business set site_first = false where id = pg_temp.id('ash');
select test.throws('after the website changed the site of before this release does not open it', $$select app.source_claim('{"token": "ash-invite"}')$$, 'checks this page first');
update app.source_business set site_first = true where id = pg_temp.id('ash');
select pg_temp.finish(pg_temp.enter('ash-invite'));
select test.ok('and it ends in the account of that inbox', (select c.proof = 'invite' and c.via = 'invite' and a.email = 'hello@ash.example.test' from app.biz_claim c join app.account a on a.id = c.account_id where c.business_id = pg_temp.id('ash')));
select test.ok('the server role reads none of it by itself', not has_table_privilege('service_role', 'app.biz_claim', 'select') and not has_table_privilege('service_role', 'app.biz_claim_link', 'select') and not has_table_privilege('service_role', 'app.biz_claim_file', 'select') and not has_function_privilege('service_role', 'app.biz_claim_attach(uuid)', 'execute'));
select pg_temp.shop('ivy', 'https://ivy.example.test/', 'hello@ivy.example.test');
update app.source_business set claim_token_hash = app.token_hash('ivy-invite'), claim_token_expires_at = now() + interval '30 days', website = 'https://ivy-evil.example.test/' where id = pg_temp.id('ivy');
update app.source_claim_mail set status = 'queued', invited_at = now() where business_id = pg_temp.id('ivy');
select test.eq('an invitation of before the website changed opens nothing by itself', app.api('shop_claim_enter', '{"token": "ivy-invite"}') ->> 'check', 'true');
-- a claim link that a person of the team saw on the screen before this release
\set seen `sed -n '/^update app.source_business b set claim_token_hash = null/,/desc);$/p' db/migrations/*_claim_business.sql`
select pg_temp.shop('low', 'https://low.example.test/', null);
insert into app.shop_note (business_id, kind, name, email, status, handled_at) values (pg_temp.id('low'), 'claim', 'Pat Sample', 'pat@low.example.test', 'linked', now()) returning id as seen_note \gset
insert into app.todo (title, subject, done_at) values ('Sample', 'shop-note:' || :'seen_note', now());
update app.source_business set claim_token_hash = app.token_hash('seen-link'), claim_token_expires_at = now() + interval '9 days' where id = pg_temp.id('low');
:seen
select test.ok('stops working, and the note waits again', app.api('shop_claim_view', '{"token": "seen-link"}') ->> 'state' is null and (select status = 'open' from app.shop_note where id = :'seen_note') and (select done_at is null from app.todo where subject = 'shop-note:' || :'seen_note'));
-- staff open each document of a claim, and nobody replaces one of another person
select pg_temp.start('low', 'papers.low' || '@gmail.com') ->> 'key' as k1 \gset
select pg_temp.start('low', 'papers.low' || '@gmail.com') ->> 'key' as k2 \gset
select app.api('shop_claim_doc', jsonb_build_object('key', :'k1', 'doc', '{"key": "claim/one.pdf", "type": "application/pdf"}'::jsonb)), app.api('shop_claim_doc', jsonb_build_object('key', :'k2', 'doc', '{"key": "claim/two.pdf", "type": "application/pdf"}'::jsonb));
select test.eq('two people with the same address: both documents stay', (select string_agg(app.door(:'sup', 'aal2', 'staff_do', 'shop_claim_doc', jsonb_build_object('id', x ->> 'id')) ->> 'key', ' ' order by x ->> 'id' is null) from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'sourcing', '{}') -> 'claims') c, jsonb_array_elements(c -> 'docs') x where c ->> 'email' = 'papers.low' || '@gmail.com') in ('claim/one.pdf claim/two.pdf', 'claim/two.pdf claim/one.pdf'), true);
-- which shops of before this release keep the automatic link: the statement of the migration itself
\set mark `sed -n '/^update app.source_business b set site_first = false/,/;$/p' db/migrations/*_claim_business.sql`
update app.source_region set last_run_at = '2026-12-10 12:00Z' where place_id = 'claimville';
insert into app.source_area (region, release, last_run_at) values ('NL', '2026-12-16.0', '2026-12-23 12:00Z') on conflict (region) do update set release = excluded.release;
select pg_temp.shop('was' || x, 'https://was-' || x || '.example.test/', null) from unnest(array['same', 'late', 'osm', 'osmlate']) x;
update app.source_business set source = 'overture', imported_at = case source_ref when 'claim-wassame' then timestamptz '2026-12-22 12:00Z' else '2026-12-17 12:00Z' end where source_ref in ('claim-wassame', 'claim-waslate');
begin;
:mark
select test.eq('one that came in after the release that was read last does, one that came in before does not', (select string_agg(site_first::text, ' ' order by source_ref) from app.source_business where source_ref in ('claim-wassame', 'claim-waslate')), 'false true');
commit;
insert into app.source_region (place_id, last_run_at) values ('claimville', '2026-12-20 12:00Z') on conflict (place_id) do update set last_run_at = excluded.last_run_at;
update app.source_business set source = 'osm', imported_at = case source_ref when 'claim-wasosm' then timestamptz '2026-12-20 12:00Z' else '2026-12-19 12:00Z' end where source_ref in ('claim-wasosm', 'claim-wasosmlate');
:mark
select test.eq('nor one that a later run of the live map may have changed', (select string_agg(site_first::text, ' ' order by source_ref) from app.source_business where source_ref in ('claim-wasosm', 'claim-wasosmlate')), 'true false');
-- a member deletes the account: the claim keeps nothing about the person
select id as c9 from app.biz_claim where business_id = pg_temp.id('pine') and status = 'done' \gset
select app.account_erase(:'real');
select test.ok('deleted: the page is free again, as it was', (select claimed_at is null and account_id <> :'real' and name = 'Pine Rentals' and listed from app.source_business where id = pg_temp.id('pine')));
select app.door(:'adm', 'aal2', 'staff_do', 'shop_claim_do', jsonb_build_object('id', :'c9', 'do', 'undo', 'note', 'It was wrong after all'));
select test.ok('and it can still be marked as wrong', (select status = 'undone' from app.biz_claim where id = :'c9'));
select test.ok('deleted: no name and no address stay on the claim', not exists (select 1 from app.biz_claim where email = 'pat@pine.example.test' or (account_id = :'real' and (terms_name is not null or before ? 'member'))));
