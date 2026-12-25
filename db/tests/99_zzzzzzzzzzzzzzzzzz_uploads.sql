-- 0189: photos sent behind the person. A key stores once (the kit's own test); photos keep the order they were picked in.
\ir ../../node_modules/@almash/kit/src/sql/tests/46_uploads.sql
select test.suite('uploads');
select app.api('account_register', '{"email": "upl@example.test", "name": "Uma Photos", "password_hash": "x"}') ->> 'id' as a \gset
select app.api('listing_start', jsonb_build_object('account_id', :'a')) ->> 'id' as l \gset
create function pg_temp.add(a text, l text, n int, picked text default null) returns text language sql as $$
  select app.api('photo_add', jsonb_build_object('account_id', a, 'listing_id', l, 'key', 'listing/' || replace(l, '-', '') || '/' || lpad(n::text, 32, '0') || '.jpg', 'content_type', 'image/jpeg', 'bytes', 10, 'picked', picked)) ->> 'id' $$;
create function pg_temp.order_of(l text) returns text language sql as $$ select string_agg(right(split_part(storage_key, '.', 1), 1), '' order by sort) from app.listing_photo where listing_id = l::uuid $$;
select pg_temp.add(:'a', :'l', 1), pg_temp.add(:'a', :'l', 3, '1003'), pg_temp.add(:'a', :'l', 2, '1002'), pg_temp.add(:'a', :'l', 5, '1005'), pg_temp.add(:'a', :'l', 4, '1004');
select test.eq('photos that arrive out of order keep the order they were picked in', pg_temp.order_of(:'l'), '12345');
select test.eq('no two share a place', (select count(distinct sort) from app.listing_photo where listing_id = :'l'::uuid), 5::bigint);
select app.api('photo_update', jsonb_build_object('account_id', :'a', 'id', (select id from app.listing_photo where listing_id = :'l'::uuid order by sort desc limit 1), 'sort', -1));
select pg_temp.add(:'a', :'l', 6, '1001');
select test.eq('a cover the lister chose stays the cover', pg_temp.order_of(:'l'), '512346');
select test.eq('a photo on a record is known by its key', (select app.upload_known(storage_key) from app.listing_photo where listing_id = :'l'::uuid limit 1), true);
select test.eq('a file on no record is not', app.upload_known('listing/x/y.jpg') or app.upload_known('id/x/y.jpg') or app.upload_known('other/x'), false);
select test.eq('no browser role asks', has_function_privilege('anon', 'app.upload_known(text)', 'execute') or has_function_privilege('authenticated', 'app.upload_known(text)', 'execute'), false);
