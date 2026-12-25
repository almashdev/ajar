-- 0149 REQ-032: the saved cars, a list that fails or shrinks, the alerts, one thing shown once, a member's car sent on.
select test.suite('feed_sync');
create or replace function pg_temp.cars(n integer, price integer default 60) returns jsonb language sql as $$ select jsonb_agg(jsonb_build_object('id', 'c' || i, 'name', 'Sample ' || i, 'daily_cad', price, 'updated_at', now())) from generate_series(1, n) i $$;
create or replace function pg_temp.save(items jsonb, n integer default null) returns jsonb language sql as $$ select app.api('feed_save', jsonb_build_object('home', 'cars', 'items', items, 'count', coalesce(n, jsonb_array_length(items)))) $$;
create or replace function pg_temp.shown() returns bigint language sql as $$ select jsonb_array_length(app.api('feed_cars', '{}'))::bigint $$;
create or replace function pg_temp.wrong() returns text language sql as $$ select string_agg(code, ',' order by code) from app.feed_problems() where code <> 'feed_boook_late' $$;
insert into app.staff (id, email, name, role, active) values ('00000000-0000-4000-8000-00000000f149', 'feeds@example.test', 'Fay Feeds', 'admin', true) on conflict do nothing;
delete from app.feed_car; update app.feed_state set read_at = null, since = now(), items = 0, change_at = null, error = null, short = false, held_since = null, held_items = null where home = 'cars';

select test.eq('an empty first read is no list', app.api('feed_save', '{"home": "cars", "items": [], "count": 0}'), '{"kept": 0}'::jsonb);
select test.eq('the first read saves every car', pg_temp.save(pg_temp.cars(10)) ->> 'added', '10');
select test.eq('in the order of the list', app.api('feed_cars', '{}') #>> '{9,id}', 'c10');
select test.eq('the same list changes nothing, whatever its own dates say', (select (r ->> 'added') || (r ->> 'changed') || (r ->> 'hidden') from pg_temp.save(pg_temp.cars(10)) r), '000');
select test.eq('and the last change stays known', (select added from app.feed_state where home = 'cars'), 10);
update app.feed_car set first_seen_at = now() - interval '3 days', changed_at = now() - interval '2 days';
select test.eq('a price, a new car and a removed car', (select (r ->> 'added') || (r ->> 'changed') || (r ->> 'hidden') from pg_temp.save((select jsonb_agg(case when i ->> 'id' = 'c1' then i || '{"daily_cad": 75}' when i ->> 'id' = 'c10' then i || '{"id": "c11"}' else i end) from jsonb_array_elements(pg_temp.cars(10)) i)) r), '111');
select test.ok('each car keeps when it was first seen and last changed', (select first_seen_at < now() - interval '1 day' and changed_at > now() - interval '1 hour' from app.feed_car where id = 'c1') and (select changed_at < now() - interval '1 day' from app.feed_car where id = 'c2') and (select gone_at is not null from app.feed_car where id = 'c10'));

select app.api('feed_save', '{"home": "cars", "error": "the car list answered 503"}');
select test.eq('a failed read empties nothing', pg_temp.shown(), 10::bigint);
select app.api('feed_save', '{"home": "cars", "items": [], "count": 0}');
select test.eq('nor does an empty one', pg_temp.shown(), 10::bigint);
select test.eq('a short read adds and removes nothing it did not see', (select (r ->> 'short') || pg_temp.shown() from pg_temp.save(pg_temp.cars(8), 9) r), 'true10');
select test.eq('and is told', pg_temp.wrong(), 'feed_cars_short');
select test.eq('a whole list ends it', (select pg_temp.save(pg_temp.cars(10)) ->> 'short') || coalesce(pg_temp.wrong(), ''), 'false');

select test.eq('a list under half its size waits', (pg_temp.save(pg_temp.cars(4)) ->> 'held') || ' ' || pg_temp.shown(), '4 10');
select test.eq('exactly half does not', (pg_temp.save(pg_temp.cars(5)) ->> 'hidden'), '5');
select pg_temp.save(pg_temp.cars(10));
select pg_temp.save(pg_temp.cars(4));
update app.feed_state set held_since = now() - interval '29 minutes' where home = 'cars';
select test.eq('it still waits after 29 minutes', pg_temp.save(pg_temp.cars(4)) ->> 'held', '4');
select app.api('feed_save', '{"home": "cars", "error": "not reached"}');
select test.eq('Admin is told while it waits, a failed try in between or not', pg_temp.wrong(), 'feed_cars_held');
update app.feed_state set held_since = now() - interval '31 minutes' where home = 'cars';
select test.eq('another short list starts the wait again', pg_temp.save(pg_temp.cars(3)) ->> 'held', '3');
update app.feed_state set held_since = now() - interval '31 minutes' where home = 'cars';
select test.eq('the same one for 30 minutes is true', (pg_temp.save(pg_temp.cars(3, 80)) ->> 'hidden') || ' ' || pg_temp.shown(), '7 3');
select test.eq('and the alert ends', pg_temp.wrong(), null);

-- the health job: one alert for a cause, closed when it is over
update app.setting set value = 'false' where key = 'boook_feed_on';
update app.feed_state set read_at = now() - interval '59 minutes' where home = 'cars';
select test.eq('an hour is not over', pg_temp.wrong(), null);
update app.feed_state set read_at = now() - interval '61 minutes' where home = 'cars';
select app.api('tick_health', '{}'); select app.api('tick_health', '{}');
create or replace function pg_temp.told() returns text language sql as $$ select count(*) || ' ' || count(*) filter (where read_at is null) from app.alert where staff_id = '00000000-0000-4000-8000-00000000f149' and body like 'The car list from CarmaCars.ca%' $$;
select test.eq('no good read for an hour: one alert, not two', pg_temp.told(), '1 1');
select pg_temp.save(pg_temp.cars(3)); select app.api('tick_health', '{}');
select test.eq('closed once the list is read', pg_temp.told(), '1 0');
update app.feed_state set read_at = now() - interval '119 minutes' where home = 'boook'; update app.setting set value = 'true' where key = 'boook_feed_on';
select test.ok('Boook.ca has two hours', not exists (select 1 from app.feed_problems() where code = 'feed_boook_late'));
update app.feed_state set read_at = now() - interval '121 minutes' where home = 'boook';
select test.ok('then it is told', exists (select 1 from app.feed_problems() where code = 'feed_boook_late'));
update app.setting set value = 'false' where key = 'boook_feed_on';
select test.ok('and not when the reading is switched off', not exists (select 1 from app.feed_problems() where code like 'feed_boook%'));
update app.setting set value = 'true' where key = 'boook_feed_on';

-- one thing, shown once
select test.mk_account('Una') as una \gset
update app.account set lister_status = 'approved', lister_type = 'individual', email_verified_at = now() where id = :'una';
select test.mk_listing(:'una', 'Birch Hill cabin, sleeps 4', 3, 'stays', 'toronto', '150') as own \gset
select app.listing_publish(:'own');
create or replace function pg_temp.bk(id text, title text, business text, town text, kind text default 'stay') returns jsonb language sql as $$ select jsonb_build_object('id', id, 'kind', kind, 'title', title, 'business', business, 'town', town, 'region', 'ON', 'lat', 43.65, 'lng', -79.38, 'url', 'https://boook.ca/l/' || id, 'updated_at', '2026-12-01T00:00:00Z') $$;
delete from app.feed_item;
select jsonb_build_array(pg_temp.bk('d1', 'BIRCH HILL Cabin (sleeps 4)', 'Other Name', 'Toronto'), pg_temp.bk('d2', 'Birch Hill cabin sleeps 4', 'una', 'Elsewhere Bay'), pg_temp.bk('d3', 'Birch Hill cabin sleeps 4', 'Third Party', 'Elsewhere Bay'), pg_temp.bk('d4', 'Birch Hill cabin sleeps 4', 'Other Name', 'Toronto', 'boat')) as four \gset
select test.eq('four items come in', app.api('feed_save', jsonb_build_object('home', 'boook', 'items', :'four'::jsonb)) ->> 'added', '4');
select test.eq('the one Ajar has shows once, from Ajar; the same words in another town or of another kind stay', (select string_agg(coalesce(nullif(r ->> 'home', 'ajar'), 'ajar') || ':' || case when r ->> 'home' = 'boook' then r ->> 'id' else '' end, ' ' order by r ->> 'home', r ->> 'id') from jsonb_array_elements(app.api('supply_items', '{"q": "birch hill"}') -> 'rows') r), 'ajar: boook:d3 boook:d4');
select test.eq('also where only the other site''s items are asked for', (app.api('supply_items', '{"home": "boook", "q": "birch hill"}') ->> 'total')::integer, 2);
select test.ok('our feed carries our own listing and never an item of the other site', (select count(*) filter (where i ->> 'id' = :'own') = 1 and count(*) filter (where i ->> 'id' in ('d1', 'd2', 'd3', 'd4')) = 0 from jsonb_array_elements(app.api('supply_feed', '{}') -> 'items') i));
select test.eq('the same feed again writes nothing', (select (r ->> 'added') || (r ->> 'changed') || (r ->> 'hidden') from app.api('feed_save', jsonb_build_object('home', 'boook', 'items', :'four'::jsonb)) r), '000');
select test.eq('up to one in a hundred may be unreadable there, more is told', (app.api('feed_save', jsonb_build_object('home', 'boook', 'items', :'four'::jsonb, 'count', 5)) ->> 'short'), 'true');
select test.eq('its list under half waits too', app.api('feed_save', jsonb_build_object('home', 'boook', 'items', jsonb_build_array(pg_temp.bk('d1', 'x', 'y', 'Toronto')))) ->> 'held', '1');
select app.api('feed_save', jsonb_build_object('home', 'boook', 'items', :'four'::jsonb));

-- a member's car
select test.mk_listing(:'una', '2021 Honda Civic', 1, 'vehicles-trailers', 'toronto', '60') as civic \gset
\set words 'I agree that Ajar sends this car and my details to the car site.'
select test.throws('a thing that is not a car does not go', format($$select app.api('car_agree', '{"account_id": "%s", "id": "%s", "on": true, "text": "%s"}')$$, :'una', :'own', :'words'), 'Only a car');
select test.throws('nobody agrees for somebody else', format($$select app.api('car_agree', '{"account_id": "%s", "id": "%s", "on": true, "text": "%s"}')$$, gen_random_uuid(), :'civic', :'words'), 'not found');
select test.eq('nothing is due before the member agrees', app.api('cars_due', '{}'), '{"send": [], "check": []}'::jsonb);
select test.eq('they agree', app.api('car_agree', jsonb_build_object('account_id', :'una', 'id', :'civic', 'on', true, 'text', :'words')) #>> '{car,status}', 'waiting');
select test.eq('and may take it back before it was sent', app.api('car_agree', jsonb_build_object('account_id', :'una', 'id', :'civic', 'on', false)) -> 'car', 'null'::jsonb);
select app.api('car_agree', jsonb_build_object('account_id', :'una', 'id', :'civic', 'on', true, 'text', :'words'));
select app.api('cars_due', '{}') -> 'send' -> 0 as due \gset
select test.ok('it goes with the owner, the words and the time', :'due'::jsonb ->> 'ref' = :'civic' and :'due'::jsonb #>> '{owner,name}' like 'Una%' and :'due'::jsonb #>> '{owner,email}' like '%@example.test' and :'due'::jsonb ->> 'agreed_text' = :'words' and :'due'::jsonb ->> 'agreed_at' is not null and :'due'::jsonb ->> 'note' like 'Price asked: $60.00 a day.%');
select test.eq('one try at a time', app.api('cars_due', '{}') -> 'send', '[]'::jsonb);
select test.throws('after a try it is not taken back here', format($$select app.api('car_agree', '{"account_id": "%s", "id": "%s", "on": false}')$$, :'una', :'civic'), 'already on its way');
select app.api('car_result', jsonb_build_object('ref', :'civic', 'error', 'answered 500'));
update app.listing set status = 'archived' where id = :'civic'; update app.car_sent set tries = 4;
select test.eq('a car no longer listed is nobody''s problem', pg_temp.wrong(), null);
update app.listing set status = 'draft' where id = :'civic';
update app.car_sent set tries = 4, next_at = now(); 
select test.eq('Admin hears of a car that does not arrive', pg_temp.wrong(), 'cars_unsent');
select test.eq('it is tried again', jsonb_array_length(app.api('cars_due', '{}') -> 'send'), 1);
select app.api('car_result', jsonb_build_object('ref', :'civic', 'status', 'received'));
update app.car_sent set checked_at = now() - interval '16 minutes';
select test.eq('then its state is asked for', app.api('cars_due', '{}') -> 'check' ->> 0, :'civic');
select app.api('car_result', jsonb_build_object('ref', :'civic', 'status', 'live'));
select test.eq('the member sees it, and the listing here stays a draft', (select (j #>> '{car,status}') || ' ' || (j ->> 'status') from app.api('listing_mine', jsonb_build_object('account_id', :'una', 'id', :'civic')) j), 'live draft');

select test.mk_listing(:'una', '2020 Mazda 3', 1, 'vehicles-trailers', 'toronto', '55') as mazda \gset
select app.api('car_agree', jsonb_build_object('account_id', :'una', 'id', :'mazda', 'on', true, 'text', :'words'));
select app.api('cars_due', '{}'); select app.api('car_result', jsonb_build_object('ref', :'mazda', 'error', 'answered 401'));
select test.eq('a refused try did not arrive, so it can be taken back', app.api('car_agree', jsonb_build_object('account_id', :'una', 'id', :'mazda', 'on', false)) -> 'car', 'null'::jsonb);
