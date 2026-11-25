-- Ajar (0084): a listing photo is queued on upload; the media route serves the render once it passed, the real photo before.
select test.suite('listing photo renders');
select app.api('account_register', '{"email": "renderlister@example.test", "name": "Rhea Lister", "password_hash": "x"}') ->> 'id' as rlister \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id = :'rlister';
select app.api('listing_start', jsonb_build_object('account_id', :'rlister')) ->> 'id' as rlst \gset
update app.listing set status = 'published' where id = :'rlst';
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'rlst', 'listing/rendertest/a.jpg', 'image/jpeg', 1000);
select test.eq('a new listing photo is queued for its render', (select x.status from app.photo_render x join app.listing_photo ph on ph.id = x.source_id where ph.storage_key = 'listing/rendertest/a.jpg'), 'queued');
select test.eq('until it passes the real photo is served', app.api('media_access', '{"key": "listing/rendertest/a.jpg"}') ->> 'serve_key', null);
select test.eq('and the route knows it waits', app.api('media_access', '{"key": "listing/rendertest/a.jpg"}') ->> 'render', 'queued');
update app.photo_render x set status = 'done', render_key = 'listing/render/' || x.id || '.png', render_type = 'image/png', render_bytes = 5000
  from app.listing_photo ph where ph.id = x.source_id and ph.storage_key = 'listing/rendertest/a.jpg';
select test.ok('a passed render is what the media route serves', app.api('media_access', '{"key": "listing/rendertest/a.jpg"}') ->> 'serve_key' like 'listing/render/%.png');
select test.eq('a hidden listing photo is still refused', app.api('media_access', '{"key": "listing/nothere/x.jpg"}') ->> 'ok', 'false');
delete from app.listing_photo where storage_key = 'listing/rendertest/a.jpg';
select test.eq('deleting the photo deletes its render row', (select count(*)::int from app.photo_render x where x.source = 'listing_photo' and not exists (select 1 from app.listing_photo ph where ph.id = x.source_id) and x.source_id::text not like '00000000-0000-4000-8000-0000000000f%'), 0);
