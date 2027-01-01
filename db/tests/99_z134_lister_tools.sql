-- 0134: duplicate, add many, price suggestion, answer badges, instant book with a checked ID, a year of earnings, late offers.
select test.suite('lister_tools');
-- here the lister is asked about extra days and the card on file is charged (0276 made that the other way)
update app.setting set value = 'false' where key = 'extensions_at_once';
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto');
select app.api('account_register', '{"email": "ltl@example.test", "name": "Lt Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "ltr@example.test", "name": "Lt Renter", "password_hash": "x"}') ->> 'id' as r \gset
select app.api('account_register', '{"email": "ltn@example.test", "name": "Lt New", "password_hash": "x"}') ->> 'id' as n \gset
update app.account set email_verified_at = now() where id in (:'l', :'r', :'n');
create or replace function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as lid \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('title', 'Post hole digger, two-person', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good',
  'price_day', '40', 'price_week', '180', 'description', 'A two-person post hole digger with an 8 inch bit and a spare pin.', 'pickup_address', '1 Test Street', 'pickup_postal', 'M5V 1A1')));
insert into app.listing_addon (listing_id, name, price_day_cents) values (:'lid', 'Extra bit', 500);
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'lid', 'listing/lt/' || replace(:'lid', '-', '') || '.jpg', 'image/jpeg', 1000);
update app.listing set status = 'published', published_at = now(), units = 9, instant_book = true, slug = 'post-digger-lt-' || left(replace(id::text, '-', ''), 8) where id = :'lid';
select slug from app.listing where id = :'lid' \gset

-- duplicate
select app.api('listing_duplicate', jsonb_build_object('account_id', :'l', 'id', :'lid')) as dup \gset
select test.ok('the copy is a private draft with the same facts', (select status = 'draft' and slug is null and published_at is null and title = 'Post hole digger, two-person (copy)' and price_week_cents = 18000 and pickup_address = '1 Test Street' and units = 9 from app.listing where id = (:'dup'::jsonb ->> 'id')::uuid));
select test.eq('with its add-ons', (select count(*) from app.listing_addon where listing_id = (:'dup'::jsonb ->> 'id')::uuid), 1::bigint);
select test.eq('and the list of photos to copy', jsonb_array_length(:'dup'::jsonb -> 'photos'), 1);
select test.throws('nobody copies another person''s listing', format($$select app.api('listing_duplicate', '{"account_id": "%s", "id": "%s"}')$$, :'r', :'lid'), 'not found');

-- many at once
select app.api('listings_import', jsonb_build_object('account_id', :'l', 'rows', '[{"title": "Folding table", "category": "Party and events", "area": "Toronto", "price_day": "12.50", "condition": "Like new", "units": "20"},
  {"title": "Chair", "category": "Spaceships"}, {"title": ""}, {"title": "Pop-up tent", "price_day": "abc"}, {"title": "Cooler", "price_day": "9", "units": "0"}]'::jsonb)) as imp \gset
select test.eq('a good row is added and bad rows say why', (:'imp'::jsonb ->> 'added')::integer, (case when exists (select 1 from app.category where lower(name) = 'party and events') then 1 else 0 end));
select test.ok('the unknown category is named', :'imp'::jsonb #>> '{rows,1,error}' like '%Spaceships%' and (:'imp'::jsonb #>> '{rows,2,ok}') = 'false' and (:'imp'::jsonb #>> '{rows,3,ok}') = 'false' and (:'imp'::jsonb #>> '{rows,4,ok}') = 'false', :'imp');
select app.api('listings_import', jsonb_build_object('account_id', :'l', 'rows', '[{"title": "Folding table", "category": "tools", "area": "Toronto", "price_day": "12.50", "condition": "Like new", "units": "20"}]'::jsonb)) as imp2 \gset
select test.ok('an added row is a draft and never goes live by itself', (select status = 'draft' and price_day_cents = 1250 and condition = 'like_new' and units = 20 and category_id = 'tools' from app.listing where id = (:'imp2'::jsonb #>> '{rows,0,id}')::uuid), :'imp2');
select test.eq('bad rows leave nothing behind', (select count(*) from app.listing where account_id = :'l' and title in ('Chair', 'Pop-up tent', 'Cooler', '')), 0::bigint);
select test.throws('there is a limit', format($$select app.api('listings_import', jsonb_build_object('account_id', '%s', 'rows', (select jsonb_agg('{"title": "abc"}'::jsonb) from generate_series(1, 101))))$$, :'l'), 'up to 100');

-- price suggestion: the category's percent of new, never under its floor
select app.api('price_suggest', jsonb_build_object('account_id', :'l', 'id', :'lid', 'value', '600')) as ps \gset
select test.ok('day, week and month come from the model', (select (:'ps'::jsonb ->> 'day_cents')::integer = greatest(min_day_cents, app.tidy_cents(60000 * rent_day_pct / 100.0)) from app.seo_category_model where category_id = 'tools') and (:'ps'::jsonb ->> 'week_cents')::integer = app.tidy_cents((:'ps'::jsonb ->> 'day_cents')::numeric * 5) and (:'ps'::jsonb ->> 'month_cents')::integer = app.tidy_cents((:'ps'::jsonb ->> 'day_cents')::numeric * 15), :'ps');
select test.eq('a cheap item stays at the category floor', (app.api('price_suggest', jsonb_build_object('account_id', :'l', 'id', :'lid', 'value', '20')) ->> 'day_cents')::integer, (select min_day_cents from app.seo_category_model where category_id = 'tools'));
select test.throws('only for my own listing', format($$select app.api('price_suggest', '{"account_id": "%s", "id": "%s", "value": "600"}')$$, :'r', :'lid'), 'not found');

-- instant book: a new renter waits, a renter with a checked ID does not, an expired check does not count
create function pg_temp.ask(p_slug text, p_r text, n integer) returns jsonb language sql as $$ select app.api('request_create', jsonb_build_object('slug', p_slug, 'account_id', p_r, 'start', pg_temp.d(n), 'end', pg_temp.d(n + 1), 'how', 'instant')) $$;
select test.eq('a new renter still sends a request', pg_temp.ask(:'slug', :'n', 3) ->> 'instant', 'false');
insert into app.id_check (account_id, status, valid_until) values (:'n', 'approved', (now() at time zone 'America/Toronto')::date - 1);
select test.eq('an expired ID check does not count', pg_temp.ask(:'slug', :'n', 6) ->> 'instant', 'false');
update app.id_check set valid_until = current_date + 300 where account_id = :'n';
select test.eq('a checked ID is accepted at once', pg_temp.ask(:'slug', :'n', 9) ->> 'instant', 'true');
update app.account set email_verified_at = null where id = :'n';
select test.eq('but never without a confirmed email', app.instant_ok(:'n'), false);
update app.account set email_verified_at = now() where id = :'n';

-- badges from real answers
select test.ok('no rate before enough answers', app.accept_percent(:'l') is null);
update app.listing set instant_book = false where id = :'lid';
create function pg_temp.many(p_slug text, p_r text, p_l text) returns void language plpgsql as $$
declare v uuid; begin for i in 1..5 loop v := (pg_temp.ask(p_slug, p_r, 20 + i * 3) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', p_l, 'id', v, 'action', case when i = 5 then 'decline' else 'accept' end, 'note', 'no'));
  update app.rent_request set created_at = now() - interval '30 minutes' where id = v; end loop; end $$;
select pg_temp.many(:'slug', :'r', :'l');
select test.eq('four of five accepted is 80 percent', app.accept_percent(:'l'), 80);
select test.ok('the answer time is the lister''s own', app.response_minutes(:'l') between 29 and 32);
select test.ok('the listing shows both', (app.api('listing_get', jsonb_build_object('slug', :'slug')) -> 'lister') @> '{"accept_percent": 80}');

-- late: three offers with prices, and one tap asks
select id as q from app.rent_request where renter_id = :'r' and status = 'accepted' order by start_date limit 1 \gset
update app.rent_request set status = 'active', start_date = (now() at time zone 'America/Toronto')::date - 4, end_date = (now() at time zone 'America/Toronto')::date - 1 where id = :'q';
select test.ok('no offer without a card on file', app.api('extension_view', jsonb_build_object('account_id', :'r', 'id', :'q')) ->> 'late' is null);
insert into app.payment_customer (party_id, customer_id, method_id) values (:'r', 'cus_lt', 'pm_lt');
select app.api('extension_view', jsonb_build_object('account_id', :'r', 'id', :'q')) as ev \gset
select test.ok('a late renter sees today, tomorrow and the day after with prices', jsonb_array_length(:'ev'::jsonb -> 'late') = 3 and (:'ev'::jsonb #>> '{late,0,days}')::integer = 1 and (:'ev'::jsonb #>> '{late,0,total_cents}')::integer > 2000, :'ev');
select test.ok('the lister does not', app.api('extension_view', jsonb_build_object('account_id', :'l', 'id', :'q')) ->> 'late' is null);
select app.api('extension_ask', jsonb_build_object('account_id', :'r', 'id', :'q', 'end', :'ev'::jsonb #>> '{late,1,end}')) as ea \gset
select test.eq('the price asked is the price shown', (:'ea'::jsonb #>> '{extension,total_cents}'), (:'ev'::jsonb #>> '{late,1,total_cents}'));
select test.ok('and the offer goes away', app.api('extension_view', jsonb_build_object('account_id', :'r', 'id', :'q')) ->> 'late' is null);

-- earnings
insert into app.payment (reference, kind, status, amount_cents, captured_cents, intent_id) values ('LT-PAY', 'charge', 'succeeded', 9000, 9000, 'pi_lt') returning id as pay \gset
update app.rent_request set status = 'closed', closed_at = make_timestamptz(2025, 3, 15, 12, 0, 0, 'America/Toronto'), payment_id = :'pay', paid_at = now(), lister_earnings_cents = 7500, commission_cents = 1500, tip_cents = 500 where id = :'q';
select app.api('earnings', jsonb_build_object('account_id', :'l', 'year', '2025')) as e \gset
select test.ok('the month adds up: rental less commission plus tip is what they keep', :'e'::jsonb -> 'months' = '[{"month": 3, "items": 1, "currency": "CAD", "net_cents": 7500, "tips_cents": 500, "gross_cents": 8500, "commission_cents": 1500}]'::jsonb, :'e');
select test.ok('the year is on the list', :'e'::jsonb -> 'years' @> '[2025]');
select test.eq('another member sees nothing of it', jsonb_array_length(app.api('earnings', jsonb_build_object('account_id', :'r', 'year', '2025')) -> 'rows'), 0);

-- the cover photo: the one with the lowest order comes first (the listing editor's "Make it the cover")
insert into app.listing_photo (listing_id, sort, storage_key, content_type, bytes) values (:'lid', 90, 'listing/lt/cover-a.jpg', 'image/jpeg', 10), (:'lid', 91, 'listing/lt/cover-b.jpg', 'image/jpeg', 10);
select app.api('photo_update', jsonb_build_object('account_id', (select account_id from app.listing where id = :'lid'), 'id', (select id from app.listing_photo where storage_key = 'listing/lt/cover-b.jpg'), 'sort', -5));
select test.eq('the chosen photo is the cover', app.api('listing_get', jsonb_build_object('slug', (select slug from app.listing where id = :'lid'), 'account_id', (select account_id from app.listing where id = :'lid'))) -> 'photos' -> 0 ->> 'key', 'listing/lt/cover-b.jpg');
update app.setting set value = 'true' where key = 'extensions_at_once';
