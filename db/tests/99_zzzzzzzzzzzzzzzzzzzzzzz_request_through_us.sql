-- 0226 REQ-051: no public read gives a way to reach a business, a guest can ask, a business never learns who, a yes is ours.
select test.mk_account('Tess') as tess \gset
select i.id as item from app.source_item i join app.shop_open_item o on o.item_id = i.id join app.source_business b on b.id = i.business_id where b.claimed_at is null and not b.photos_off and not exists (select 1 from app.biz_lead x where x.item_id = i.id) order by i.id limit 1 \gset
select test.ok('there is a shop item to ask for', :'item' is not null);
select test.ok('the shop list carries no phone and no website', not exists (select 1 from jsonb_array_elements(app.api('shops', '{}') -> 'shops') s where s ? 'phone' or s ? 'website'));
select test.ok('a map point is rounded to about a kilometre', not exists (select 1 from jsonb_array_elements(app.api('shops', '{}') -> 'shops') s where (s ->> 'lat')::numeric <> round((s ->> 'lat')::numeric, 2)));
select test.ok('an item carries no address of the shop''s page', not exists (select 1 from jsonb_array_elements(app.api('source_items', jsonb_build_object('item_id', :'item'))) x where x ? 'url'));
select test.throws('a request needs a phone number', format($$select app.api('item_ask_create', '{"item_id": "%s", "first": "Gil", "last": "Guest", "email": "gil@example.test", "start": "%s", "end": "%s"}')$$, :'item', current_date + 40, current_date + 41), 'phone');
select app.api('item_ask_create', jsonb_build_object('item_id', :'item', 'first', 'Gil', 'last', 'Guest', 'email', 'Gil@example.test', 'phone', '+16135550188', 'start', current_date + 40, 'end', current_date + 41,
  'handover', 'delivery', 'address', '1 Sample Road', 'time_from', '10:00', 'quantity', 3, 'heard', 'google')) ->> 'id' as ask \gset
select test.eq('a guest gets an account with no password and no marketing', (select (password_hash is null)::text || marketing_email::text from app.account where email = 'gil@example.test'), 'truefalse');
select test.eq('the details are kept', (select renter_phone || handover || quantity from app.item_ask where id = :'ask'), '+16135550188delivery3');
select test.ok('the team reads who to write to', app.chase_counts() -> 'calls' @> jsonb_build_array(jsonb_build_object('chain_id', :'ask', 'renter_phone', '+16135550188')));
select lister_id as shop_acc from app.item_ask where id = :'ask' \gset
select test.ok('the business is never told who asked', app.leads_mine(jsonb_build_object('account_id', :'shop_acc'))::text !~* '(gil|5550188|sample road)');
update app.item_ask set status = 'answered' where id = :'ask';
select test.eq('a yes gives the team the booking to finish', (select count(*) from app.todo where subject = 'book:' || :'ask' and done_at is null), 1::bigint);
select test.ok('and it is listed with both sides', app.chase_counts() -> 'finish' @> jsonb_build_array(jsonb_build_object('chain_id', :'ask', 'renter_email', 'gil@example.test')));
select test.throws('nobody asks in the name of an account with a password', format($$select app.api('item_ask_create', '{"item_id": "%s", "first": "Mal", "last": "Lory", "email": "%s", "phone": "+16135550189", "start": "%s", "end": "%s"}')$$, :'item', (select email from app.account where id = :'tess' and (password_hash is not null or email_verified_at is not null)), current_date + 50, current_date + 51), 'Sign in');
select test.ok('the search map gives a rounded point', not exists (select 1 from jsonb_array_elements(app.map_shops('{}', 43.65, -79.38)) s where (s ->> 'lat')::numeric <> round((s ->> 'lat')::numeric, 2)));
update app.setting set value = 'false' where key = 'shop_names_public';
select test.ok('one setting hides the names of shops that have not joined', not exists (select 1 from jsonb_array_elements(app.api('shops', '{}') -> 'shops') s where not (s ->> 'joined')::boolean and s ->> 'name' not like 'A rental business%'));
select test.ok('and on the search map', not exists (select 1 from jsonb_array_elements(app.map_shops('{}', 43.65, -79.38)) m join app.source_business b on b.slug = m ->> 'slug' where b.claimed_at is null and m ->> 'name' not like 'A rental business%'));
update app.setting set value = 'true' where key = 'shop_names_public';
-- 0228: a photo is shown from our own address
select test.ok('a partner''s photo of a business website is not passed on unless the partner serves it', app.partner_photo('["https://stays.example.test/a.jpg"]', '{"name": "x", "url": "https://stays.example.test"}') is null and app.partner_photo('["https://boook.ca/media/a.jpg"]', '{"name": "x"}') = 'https://boook.ca/media/a.jpg' and app.partner_photo('["https://cdn.example.test/own.jpg"]', null) is not null);
update app.source_item set photos = '{https://photos.example.test/a.jpg,https://photos.example.test/b.jpg}' where id = :'item';
select test.ok('a page is given our own addresses for the photos, never the shop''s', (select x ->> 'photo' like '/media/site/%' and x::text not like '%photos.example.test%' from jsonb_array_elements(app.api('source_items', jsonb_build_object('item_id', :'item'))) x limit 1));
select test.eq('the server reads the file''s address from the database', app.api('source_photo_file', jsonb_build_object('item_id', :'item', 'n', 1)) ->> 'url', 'https://photos.example.test/b.jpg');
update app.source_business set photos_off = true where id = (select business_id from app.source_item where id = :'item');
select test.eq('and gets nothing once the shop said no', app.api('source_photo_file', jsonb_build_object('item_id', :'item', 'n', 0)) ->> 'url', null::text);
