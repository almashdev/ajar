-- Calendar sync by iCal (rows 66 and 68), the listers on the map (row 78) and the day's map loads for Admin.
select test.suite('yp_ical');
update app.setting set value = 'false' where key = 'id_check_on';
update app.setting set value = 'false' where key = 'require_lister_approval';
select test.mk_staff('IcAdm', 'admin') as adm \gset
select app.api('account_register', '{"email": "icl@example.test", "name": "Ike Lists", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "icr@example.test", "name": "Ivy Rents", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as lid \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('title', 'Kayak with paddle and life jacket', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good',
  'price_day', '45', 'description', 'A stable sit-on-top kayak for lakes and calm rivers, with a paddle and a jacket.', 'pickup_address', '1 Test Street', 'pickup_postal', 'M5V 1A1')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'lid', 'listing/ic/' || replace(:'lid', '-', '') || '.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'l', 'id', :'lid'));
update app.listing set status = 'published', published_at = coalesce(published_at, now()) where id = :'lid';
select slug from app.listing where id = :'lid' \gset
select app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'r', 'start', pg_temp.d(10), 'end', pg_temp.d(12))) ->> 'id' as q \gset
select app.api('request_answer', jsonb_build_object('account_id', :'l', 'id', :'q', 'action', 'accept'));
insert into app.listing_block (listing_id, start_date, end_date, note) values (:'lid', pg_temp.d(20)::date, pg_temp.d(21)::date, 'Repair');

-- the feed
select test.throws('only the owner makes a link', format($$select app.api('ical_link', '{"account_id": "%s", "id": "%s", "token_sha256": "%s"}')$$, :'r', :'lid', encode(sha256('ic-1'), 'hex')), 'not found');
select app.api('ical_link', jsonb_build_object('account_id', :'l', 'id', :'lid', 'token_sha256', encode(sha256('ic-1'), 'hex')));
select test.ok('a wrong token reads nothing', app.api('ical_feed', jsonb_build_object('token_sha256', encode(sha256('nope'), 'hex'))) is null);
select app.api('ical_feed', jsonb_build_object('token_sha256', encode(sha256('ic-1'), 'hex'))) as feed \gset
select test.eq('the feed has the rental and the block', jsonb_array_length(:'feed'::jsonb -> 'rows'), 2);
select test.ok('it names no person', :'feed'::text not like '%Ivy%' and :'feed'::text not like '%example.test%');
select app.api('ical_link', jsonb_build_object('account_id', :'l', 'id', :'lid', 'token_sha256', encode(sha256('ic-2'), 'hex')));
select test.ok('a new link ends the old one', app.api('ical_feed', jsonb_build_object('token_sha256', encode(sha256('ic-1'), 'hex'))) is null);

-- imports
select test.throws('a local address is refused', format($$select app.api('ical_import_save', '{"account_id": "%s", "id": "%s", "url": "https://127.0.0.1/cal.ics"}')$$, :'l', :'lid'), 'cannot be read');
select test.throws('plain http is refused', format($$select app.api('ical_import_save', '{"account_id": "%s", "id": "%s", "url": "http://cal.example.test/a.ics"}')$$, :'l', :'lid'), 'https link');
select app.api('ical_import_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'url', 'webcal://cal.example.test/a.ics', 'name', 'Other site'));
select id as imp from app.ical_import where listing_id = :'lid' \gset
select test.ok('webcal links are read over https', (select url from app.ical_import where id = :'imp') = 'https://cal.example.test/a.ics');
select test.ok('the tick picks it up', exists (select 1 from jsonb_array_elements(app.api('ical_due', '{"limit": 50}')) x where x ->> 'id' = :'imp'));
select app.api('ical_result', jsonb_build_object('id', :'imp', 'events', jsonb_build_array(jsonb_build_object('uid', 'x1', 'start', pg_temp.d(30), 'end', pg_temp.d(31)), jsonb_build_object('uid', 'old', 'start', '2020-01-01', 'end', '2020-01-02'), jsonb_build_object('uid', 'bad', 'start', 'nope', 'end', 'nope'))));
select test.eq('future busy days become blocks', (select count(*)::integer from app.listing_block where import_id = :'imp'), 1);
select test.eq('they block the calendar', app.units_free((select l from app.listing l where id = :'lid'), pg_temp.d(30)::date, pg_temp.d(30)::date), 0);
select test.eq('imported blocks are never sent back out', jsonb_array_length(app.api('ical_feed', jsonb_build_object('token_sha256', encode(sha256('ic-2'), 'hex'))) -> 'rows'), 2);
select app.api('ical_result', jsonb_build_object('id', :'imp', 'events', '[]'::jsonb));
select test.eq('a later read replaces them', (select count(*)::integer from app.listing_block where import_id = :'imp'), 0);
select app.api('ical_result', jsonb_build_object('id', :'imp', 'error', 'The other site answered 404.'));
select app.api('ical_result', jsonb_build_object('id', :'imp', 'error', 'The other site answered 404.'));
select test.eq('the third failure in a row emails the lister', app.api('ical_result', jsonb_build_object('id', :'imp', 'error', 'The other site answered 404.')) #>> '{notices,0,code}', 'lister_ical_failed');
select test.eq('the lister sees the error', app.api('ical_imports', jsonb_build_object('account_id', :'l', 'id', :'lid')) #>> '{rows,0,error}', 'The other site answered 404.');
select app.api('ical_import_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'action', 'delete', 'import_id', :'imp'));
select test.ok('removing it removes the reads', not exists (select 1 from app.ical_import where id = :'imp'));

-- the map's listers and the day's map loads
insert into app.shop (account_id, handle, name) values (:'l', 'ike-kayaks', 'Ike''s kayaks') on conflict do nothing;
select test.ok('the map lists the lister with their items', exists (select 1 from jsonb_array_elements(app.api('map_search', '{}') -> 'listers') x where x ->> 'handle' = 'ike-kayaks' and (x ->> 'count')::integer >= 1));
select test.ok('Admin sees the day''s map loads and the cap', (app.door(:'adm', 'aal2', 'admin_read', 'site_health', '{}') #>> '{maps,cap}')::integer > 0);
delete from app.listing_block where listing_id = :'lid';
