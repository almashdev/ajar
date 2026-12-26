-- 0228 REQ-051: a shop's photo is served from our own address, so no page, app or data shows the shop's web address.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzz_request_through_us.sql
create function app.own_photo(p_item uuid, p_n integer, p_url text) returns text language sql immutable set search_path = app, pg_temp as $$
  select '/media/site/' || p_item || '/' || p_n || '?v=' || left(md5(p_url), 8) $$;
revoke all on function app.own_photo(uuid, integer, text) from public, anon, authenticated, service_role;

create or replace function app.source_photo(i app.source_item, b app.source_business, p_all boolean default false) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select case when s.shown then jsonb_build_object('photo', app.own_photo(i.id, 0, i.photos[1]), 'photo_from', jsonb_build_object('name', app.shop_public_name(b.name, b.place_id, b.claimed_at is not null))) else '{"photo": null, "photo_from": null}'::jsonb end
    || case when p_all then jsonb_build_object('photos', case when s.shown then (select jsonb_agg(app.own_photo(i.id, (u.n - 1)::integer, u.url) order by u.n) from unnest(i.photos) with ordinality u(url, n)) else '[]'::jsonb end) else '{}'::jsonb end
  from (select cardinality(i.photos) > 0 and not b.photos_off and coalesce(app.setting_bool('source_site_photos'), false) as shown) s $$;

-- the address the server reads the file from, only while the photo may be shown
create function app.api_source_photo_file(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('url', (select i.photos[(p ->> 'n')::integer + 1] from app.source_item i join app.source_business b on b.id = i.business_id
     where i.id = app.uuid_of(p, 'item_id') and i.gone_at is null and b.listed and b.opted_out_at is null and not b.photos_off
       and coalesce(app.setting_bool('source_site_photos'), false))) $$;
revoke all on function app.api_source_photo_file(jsonb) from public, anon, authenticated;
grant execute on function app.api_source_photo_file(jsonb) to service_role;
insert into app.api_allow (name) values ('source_photo_file');

comment on column app.source_item.photos is 'Addresses of the photos of this item on the shop''s own website. Pages show them from our own address; only a smaller cached copy is kept, for a short while';
update app.schema_marker set version = 228, applied_at = now();
