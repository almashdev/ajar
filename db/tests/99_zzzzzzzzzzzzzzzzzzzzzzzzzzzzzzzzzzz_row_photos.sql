-- The photos of the phone app's list rows (0296): one call, published listings only.
select test.suite('row_photos');
select test.mk_account('Rowena') \gset a_
update app.setting set value = 'false' where key = 'require_lister_approval';
select test.mk_listing(:'a_mk_account', 'Row photo generator') as id \gset live_
select app.listing_submit(:'live_id', :'a_mk_account');
select test.mk_listing(:'a_mk_account', 'Row photo draft tent') as id \gset draft_
select slug from app.listing where id = :'live_id' \gset
select storage_key from app.listing_photo where listing_id = :'live_id' order by sort, created_at limit 1 \gset
set role service_role;
select test.eq('a listing is found by its id and its address, with its first photo',
  app.api('listing_pics', jsonb_build_object('listings', jsonb_build_array(:'live_id'), 'slugs', jsonb_build_array(:'slug'))), jsonb_build_object(:'live_id', :'storage_key', :'slug', :'storage_key'));
select test.eq('a draft has no photo for a row', app.api('listing_pics', jsonb_build_object('listings', jsonb_build_array(:'draft_id'))), '{}'::jsonb);
select test.eq('an empty or odd ask answers nothing', app.api('listing_pics', '{"rentals": ["x"]}'), '{}'::jsonb);
reset role;
select test.eq('a rental answers with the photo of its listing', (select count(*) from app.rent_request r join app.listing l on l.id = r.listing_id and l.status = 'published'
  where exists (select 1 from app.listing_photo ph where ph.listing_id = l.id and ph.status = 'ready') and app.api_listing_pics(jsonb_build_object('rentals', jsonb_build_array(r.id))) ->> r.id::text is null), 0::bigint);
update app.setting set value = 'true' where key = 'require_lister_approval';
