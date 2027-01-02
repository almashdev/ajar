-- 0281 almash REQ-157: a renter's request for a business that has not joined is emailed to it, without the renter.
select test.suite('request email to a business');
insert into app.place (id, name, region, lat, lng, gta, active, shop_town, official_name, tier, area, csd_type) values ('askville', 'Askville', 'NL', 48.1, -54.1, false, true, false, 'Askville', 'single', 'NL', 'Town');
create function pg_temp.shop(p text, p_shown text) returns uuid language plpgsql as $$
declare v uuid; b uuid; i uuid;
begin
  insert into app.account (email, name, lister_status, lister_type, marketing_email) values ('b-' || substr(md5('ask-' || p), 1, 16) || '@sourced.ajar.rent', 'Asked Rentals', 'approved', 'business', false) returning id into v;
  insert into app.source_business (source, source_ref, name, place_id, lat, lng, account_id, listed, slug, website, email, phone, site_state, site_read_at) values ('fixture', 'ask-' || p, 'Asked Rentals ' || p, 'askville', 48.1, -54.1, v, true, 'ask-' || p, 'https://' || p || '-asked.example.test/', null, '555-555-0101', 'ok', now()) returning id into b;
  insert into app.source_item (business_id, tag, title, category_id) select b, 'party', 'Tent ' || p, category_id from app.source_tag where tag = 'party' returning id into i;
  if p_shown is not null then insert into app.source_claim_mail (business_id, to_email, page_email, page_sure, found_url) values (b, p_shown, p_shown, p_shown, 'https://' || p || '-asked.example.test/contact'); end if;
  return i;
end $$;
-- the business's email among the notices of a request (the renter has its own)
create function pg_temp.told(p jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_agg(n), '[]'::jsonb) from jsonb_array_elements(p -> 'notices') n where n ->> 'code' = 'business_request_new' $$;
create temp table s as select pg_temp.shop('oak', 'info@oak-asked.example.test') oak, pg_temp.shop('ash', null) ash;
create function pg_temp.ask(p_item uuid, p_day integer) returns jsonb language sql as $$
  select app.api('item_ask_create', jsonb_build_object('item_id', p_item, 'first', 'Nell', 'last', 'Renter', 'email', 'nell281@example.test', 'phone', '+16135550177', 'start', current_date + p_day, 'end', current_date + p_day + 1)) $$;
create temp table m (key text primary key, value jsonb); insert into m select key, value from app.setting where key in ('invite_mail_address', 'request_mail_on', 'request_mail_daily', 'sourced_claim_email_on');
update app.setting set value = '""' where key = 'invite_mail_address'; update app.setting set value = 'false' where key = 'sourced_claim_email_on';
select test.eq('nothing goes without our mailing address', jsonb_array_length(pg_temp.told(pg_temp.ask((select oak from s), 20))), 0);
update app.setting set value = '"100 Example Street, Toronto ON"' where key = 'invite_mail_address';
create temp table a as select pg_temp.ask((select oak from s), 30) x;
select test.ok('with the invitations off the business still hears of a real request', (select pg_temp.told(x) #>> '{0,to,0}' = 'info@oak-asked.example.test' from a));
select test.ok('and never who asked', (select pg_temp.told(x)::text !~* '(nell|5550177)' from a));
select test.ok('the team still has its To do', exists (select 1 from app.todo where title like '%Asked Rentals oak, which has not joined%' and done_at is null));
select test.ok('the link opens the claim page', (select app.source_claim_peek(jsonb_build_object('token', pg_temp.told(x) #>> '{0,data,token}')) ->> 'business' = 'Asked Rentals oak' from a));
select test.eq('a second request keeps the first link', pg_temp.told(pg_temp.ask((select oak from s), 40)) #>> '{0,data,token}', (select pg_temp.told(x) #>> '{0,data,token}' from a));
update app.source_claim_mail set invited_at = now() where to_email = 'info@oak-asked.example.test';
select test.eq('an address invited before still hears of it', jsonb_array_length(pg_temp.told(pg_temp.ask((select oak from s), 50))), 1);
select test.eq('no address on record: nothing is sent', jsonb_array_length(pg_temp.told(pg_temp.ask((select ash from s), 20))), 0);
update app.setting set value = '1' where key = 'request_mail_daily';
select test.eq('over the day''s limit for the whole site nothing is sent', jsonb_array_length(pg_temp.told(pg_temp.ask((select oak from s), 60))), 0);
update app.setting set value = '50' where key = 'request_mail_daily'; update app.setting set value = 'false' where key = 'request_mail_on';
select test.eq('and its own switch stops it', jsonb_array_length(pg_temp.told(pg_temp.ask((select oak from s), 70))), 0);
update app.setting set value = 'true' where key = 'request_mail_on';
insert into app.email_suppression (address, reason) values ('info@oak-asked.example.test', 'unsubscribe');
select test.eq('an address that said no is never written to', jsonb_array_length(pg_temp.told(pg_temp.ask((select oak from s), 80))), 0);
delete from app.email_suppression where address = 'info@oak-asked.example.test';
update app.source_claim_mail set to_email = 'hello@oak-asked.example.test' where to_email = 'info@oak-asked.example.test';
select test.ok('a new address on record stops the link sent to the old one', (select app.source_claim_peek(jsonb_build_object('token', pg_temp.told(x) #>> '{0,data,token}')) is null from a));
update app.source_claim_mail set to_email = 'info@oak-asked.example.test' where to_email = 'hello@oak-asked.example.test';
-- the business claims its page and says yes on the request it was emailed about
select app.source_give(b.id, 'info@oak-asked.example.test') from app.source_business b where b.source_ref = 'ask-oak';
select test.eq('after claiming, it answers yes', (select app.item_ask_answer(jsonb_build_object('id', (select x ->> 'id' from a), 'account_id', (select lister_id from app.item_ask where id = (select (x ->> 'id')::uuid from a)), 'action', 'yes')) ->> 'status'), 'answered');
update app.setting s set value = m.value from m where m.key = s.key;
