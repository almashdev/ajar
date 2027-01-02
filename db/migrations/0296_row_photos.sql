-- 0296_row_photos: the phone app's list rows show the item's photo (platform REQ-159). See docs/changes/.
-- One call for a whole screen: listings by id or address, and rentals by id, each answered with the first photo of the
-- listing it is about. Only a published listing has an entry, so only a photo that anybody may load (app.api_media_access).
create function app.api_listing_pics(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with want (ref, listing_id) as (
    select l.id::text, l.id from app.listing l where l.id::text in (select jsonb_array_elements_text(coalesce(p -> 'listings', '[]')))
    union select l.slug, l.id from app.listing l where l.slug in (select jsonb_array_elements_text(coalesce(p -> 'slugs', '[]')))
    union select r.id::text, r.listing_id from app.rent_request r where r.id::text in (select jsonb_array_elements_text(coalesce(p -> 'rentals', '[]')))
  )
  select coalesce(jsonb_object_agg(w.ref, ph.storage_key), '{}')
    from want w join app.listing l on l.id = w.listing_id and l.status = 'published'
   cross join lateral (select storage_key from app.listing_photo where listing_id = l.id and status = 'ready' order by sort, created_at limit 1) ph
$$;
revoke all on function app.api_listing_pics(jsonb) from public, anon, authenticated;
grant execute on function app.api_listing_pics(jsonb) to service_role;
insert into app.api_allow (name) values ('listing_pics');

update app.schema_marker set version = 296, applied_at = now();
