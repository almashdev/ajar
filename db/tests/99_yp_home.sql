-- YP-41 the home page rails for each visitor.
select test.suite('yp_home');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "yhol@example.test", "name": "Hal Lists", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "yhor@example.test", "name": "Ivy Looks", "password_hash": "x"}') ->> 'id' as r \gset
select app.api('account_register', '{"email": "yhom@example.test", "name": "Jo Camps", "password_hash": "x"}') ->> 'id' as m \gset
update app.account set email_verified_at = now() where id in (:'l', :'r', :'m');
create function pg_temp.listing(p_title text, p_cat text, p_place text, p_who text default 'yhol@example.test') returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', (select id from app.account where email = p_who))) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', (select id from app.account where email = p_who), 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', p_cat, 'place_id', p_place, 'condition', 'good', 'price_day', '25', 'description', 'Works well, cleaned after every rental and ready for pickup most evenings and weekends.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/yho/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', (select id from app.account where email = p_who), 'id', v));
  return v;
end $$;
select pg_temp.listing('Orbital sander for the deck', 'tools', 'toronto') as a \gset
select pg_temp.listing('Belt sander, heavy duty', 'tools', 'toronto') as b \gset
select pg_temp.listing('Two-person tent with footprint', 'outdoor-camping', 'mississauga', 'yhom@example.test') as c \gset

select test.eq('a new visitor gets no personal rails', jsonb_array_length(app.api('home_for_you', '{}') -> 'rails'), 0);
select test.eq('ids that are not listings are ignored', jsonb_array_length(app.api('home_for_you', '{"recent": ["x", "00000000-0000-0000-0000-000000000000"]}') -> 'rails'), 0);
select app.api('home_for_you', jsonb_build_object('recent', jsonb_build_array(:'a'))) as h \gset
select test.eq('the listing they opened comes back first', :'h'::jsonb #>> '{rails,0,id}', 'recent');
select test.ok('more like it: same category, not the one seen', exists (select 1 from jsonb_array_elements(:'h'::jsonb -> 'rails') x, jsonb_array_elements(x -> 'rows') c where x ->> 'id' = 'like' and c ->> 'id' = :'b')
  and not exists (select 1 from jsonb_array_elements(:'h'::jsonb -> 'rails') x, jsonb_array_elements(x -> 'rows') c where x ->> 'id' = 'like' and c ->> 'id' in (:'a', :'c')));
update app.listing set status = 'published', published_at = now() + interval '1 day' where id = :'c';  -- published and the newest in its area, whatever other suites set for its category
select test.ok('the chosen area brings new listings there', app.api('home_for_you', jsonb_build_object('place', 'mississauga')) -> 'rails' @> jsonb_build_array(jsonb_build_object('id', 'near', 'rows', jsonb_build_array(jsonb_build_object('id', :'c')))));
select test.eq('an unknown area adds nothing', jsonb_array_length(app.api('home_for_you', '{"place": "atlantis"}') -> 'rails'), 0);
select app.api('saved_toggle', jsonb_build_object('account_id', :'r', 'listing_id', :'c', 'on', true));
select test.ok('a member sees their saved listings', app.api('home_for_you', jsonb_build_object('account_id', :'r')) -> 'rails' @> '[{"id": "saved"}]');
select test.ok('a lister never sees their own listings suggested', not exists (select 1 from jsonb_array_elements(app.api('home_for_you', jsonb_build_object('account_id', :'l', 'recent', jsonb_build_array(:'a'), 'place', 'toronto')) -> 'rails') x, jsonb_array_elements(x -> 'rows') c where c ->> 'id' in (:'a', :'b')));
update app.setting set value = 'false' where key = 'home_personal_on';
select test.eq('switched off, the home page is the same for everyone', jsonb_array_length(app.api('home_for_you', jsonb_build_object('recent', jsonb_build_array(:'a'))) -> 'rails'), 0);
update app.setting set value = 'true' where key = 'home_personal_on';
