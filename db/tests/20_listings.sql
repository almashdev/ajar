select test.suite('listings');
-- fixtures: a lister (verified) and helpers
create function test.mk_account(p_label text, p_verified boolean default true) returns uuid language plpgsql as $$
declare v uuid;
begin
  select id into v from app.account where email = lower(p_label) || '@example.test';
  if v is null then v := app.account_register(lower(p_label) || '@example.test', 'h', p_label || ' Tester'); end if;
  if p_verified then update app.account set email_verified_at = now() where id = v; end if;
  return v;
end $$;
create function test.mk_listing(p_account uuid, p_title text, p_photos integer default 3, p_cat text default 'tools', p_place text default 'toronto', p_price text default '25') returns uuid language plpgsql as $$
declare v uuid; i integer;
begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_account)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_account, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', p_cat, 'place_id', p_place, 'condition', 'good',
    'description', 'A well kept item that works as it should, with everything you need in the case.', 'price_day', p_price)));
  for i in 1..p_photos loop perform app.api('photo_add', jsonb_build_object('account_id', p_account, 'listing_id', v, 'key', 'listing/' || replace(v::text, '-', '') || '/' || i || '.jpg', 'content_type', 'image/jpeg', 'bytes', 1000)); end loop;
  return v;
end $$;
select test.mk_account('Omar') \gset omar_
select test.mk_listing(:'omar_mk_account', 'Cordless drill with two batteries') as id \gset l1_

-- YP-02 default mode: profile approval on
select test.eq('with profile approval on, a new lister''s listing goes to review', app.listing_submit(:'l1_id', :'omar_mk_account') ->> 'reason', 'lister_approval');
select test.eq('and is not public', (app.api('listing_search', '{}') -> 'facts' ->> 'count')::integer, 0);
select test.throws('staff cannot publish it before the lister is approved', format($$select app.listing_decide(%L, true)$$, :'l1_id'), 'Approve the lister profile first');
select test.eq('approving the lister publishes the waiting listing', (app.lister_decide(:'omar_mk_account', true) ->> 'published')::integer, 1);
select test.eq('it is public now', (app.api('listing_search', '{"category": "tools", "place": "toronto"}') -> 'facts' ->> 'count')::integer, 1);
select test.ok('search engines are told within the tick (IndexNow queue)', (select count(*) >= 4 from app.indexnow_queue where sent_at is null));
select test.ok('the category and place page is queued', exists (select 1 from app.indexnow_queue where path = '/rent/tools/toronto'));
-- 0229: the automatic words follow the title, so they are not stored (the pages make them)
select test.eq('no words are stored for a photo nobody described', (select alt from app.listing_photo where listing_id = :'l1_id' order by sort limit 1), '');
select test.eq('an approved lister''s next listing publishes by itself', app.listing_submit(test.mk_listing(:'omar_mk_account', 'Extension ladder 24 feet'), :'omar_mk_account') ->> 'status', 'published');

-- profile approval off: the first listing publishes by itself; unverified email never publishes
update app.setting set value = 'false' where key = 'require_lister_approval';
select test.mk_account('Pia') \gset pia_
select test.eq('with profile approval off, the first listing publishes by itself', app.listing_submit(test.mk_listing(:'pia_mk_account', 'Pressure washer 2000 PSI'), :'pia_mk_account') ->> 'status', 'published');
select test.mk_account('Quinn', false) \gset quinn_
select test.mk_listing(:'quinn_mk_account', 'Tile saw with stand') as id \gset lq_
select test.throws('an unverified email cannot publish with approval off', format($$select app.listing_submit(%L, %L)$$, :'lq_id', :'quinn_mk_account'), 'Verify your email');
update app.setting set value = 'true' where key = 'require_lister_approval';
select test.throws('nor with approval on', format($$select app.listing_submit(%L, %L)$$, :'lq_id', :'quinn_mk_account'), 'Verify your email');

-- no photos, missing fields, auto checks
select test.mk_listing(:'omar_mk_account', 'Camping stove two burner', 0, 'outdoor-camping') as id \gset l3_
select test.eq('a listing without photos is never published', app.listing_submit(:'l3_id', :'omar_mk_account') ->> 'status', 'photos_needed');
select test.ok('Publish names each missing field', (app.listing_submit(:'l3_id', :'omar_mk_account') -> 'missing') @> '["At least 1 photo"]');
select test.throws('publishing straight past the checks is refused too', format($$select app.listing_publish(%L)$$, :'l3_id'), 'at least one photo');
select test.eq('adding the photo publishes it', (select (app.api('photo_add', jsonb_build_object('account_id', :'omar_mk_account'::uuid, 'listing_id', :'l3_id'::uuid, 'key', 'listing/x/1.jpg', 'content_type', 'image/jpeg', 'bytes', 10)) ->> 'count')::integer), 1);
select test.eq('status after the photo', (select status from app.listing where id = :'l3_id'), 'published');
select app.api('photo_remove', jsonb_build_object('account_id', :'omar_mk_account'::uuid, 'id', (select id from app.listing_photo where listing_id = :'l3_id')));
select test.eq('removing the last photo takes it off the site', (select status from app.listing where id = :'l3_id'), 'photos_needed');
select test.mk_listing(:'omar_mk_account', 'Projector, call 416 555 0188 to rent') as id \gset l4_
select test.eq('contact details in a listing send it to review', app.listing_submit(:'l4_id', :'omar_mk_account') ->> 'reason', 'contact_details');
select test.throws('declining needs a reason', format($$select app.listing_decide(%L, false, '')$$, :'l4_id'), 'Say why');
update app.category set requires_approval = true where id = 'baby-kids';
select test.eq('a category can require approval', app.listing_submit(test.mk_listing(:'omar_mk_account', 'Travel crib with sheets', 2, 'baby-kids'), :'omar_mk_account') ->> 'reason', 'listing_approval');
select test.ok('a draft from another account cannot be read', app.api('listing_mine', jsonb_build_object('account_id', :'pia_mk_account'::uuid, 'id', :'l1_id'::uuid)) is null);
select test.throws('or saved', format($$select app.api('listing_save', '{"account_id": "%s", "id": "%s", "fields": {"title": "mine now"}}')$$, :'pia_mk_account', :'l1_id'), 'not found');
select test.throws('a silly price is refused in plain words', format($$select app.api('listing_save', '{"account_id": "%s", "id": "%s", "fields": {"price_day": "abc"}}')$$, :'omar_mk_account', :'l1_id'), 'could not be read');
-- sort orders (YP-04)
select test.mk_listing(:'omar_mk_account', 'Hammer drill heavy duty', 1, 'tools', 'toronto', '60') as id \gset l5_
select app.listing_submit(:'l5_id', :'omar_mk_account');
select test.eq('price low to high', (app.api('listing_search', '{"category": "tools", "sort": "price_asc"}') #>> '{rows,0,price_day_cents}')::integer, 2500);
select test.eq('price high to low', (app.api('listing_search', '{"category": "tools", "sort": "price_desc"}') #>> '{rows,0,price_day_cents}')::integer, 6000);
select test.eq('newest first', app.api('listing_search', '{"category": "tools"}') #>> '{rows,0,title}', 'Hammer drill heavy duty');
select test.ok('the public card carries no account id, address or contact', not (app.api('listing_search', '{}') #> '{rows,0}') ?| array['account_id', 'pickup_address', 'pickup_postal', 'email', 'phone']);
select test.ok('the listing page shows the lister by first name only', app.api('listing_get', jsonb_build_object('slug', (select slug from app.listing where id = :'l1_id'))) #>> '{lister,first}' = 'Omar');
select test.ok('media: a published photo is public, a draft photo is not', (app.api('media_access', jsonb_build_object('key', (select storage_key from app.listing_photo where listing_id = :'l1_id' limit 1))) ->> 'ok')::boolean
  and not (app.api('media_access', jsonb_build_object('key', (select storage_key from app.listing_photo where listing_id = :'lq_id' limit 1))) ->> 'ok')::boolean);
