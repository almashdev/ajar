-- The public listing read carries what the rental form and the page need from R2: units, hourly renting, instant
-- book, the lister's own terms, and the reviews with the rating (markup only from the setting's minimum of real reviews).
create or replace function app.api_listing_get(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing; a app.account; v_viewer uuid := app.uuid_of(p, 'account_id');
begin
  select * into l from app.listing where slug = p ->> 'slug';
  if l.id is null or (l.status <> 'published' and l.account_id is distinct from v_viewer) then return null; end if;
  select * into a from app.account where id = l.account_id;
  return app.listing_card(l) || jsonb_build_object('description', l.description, 'rules', l.rules, 'min_days', l.min_days, 'available_from', l.available_from, 'updated_at', l.updated_at,
    'mine', l.account_id is not distinct from v_viewer, 'deposit_cents', (select deposit_cents from app.category where id = l.category_id),
    'units', l.units, 'rent_mode', l.rent_mode, 'price_hour_cents', l.price_hour_cents, 'slot_minutes', l.slot_minutes, 'open_hours', l.open_hours, 'instant_book', l.instant_book and app.setting_bool('instant_book_on'),
    'terms', app.mask_contact(l.terms), 'renter_fee_percent', app.setting_int('renter_fee_percent'),
    'rating', app.rating_of(l.id, null), 'reviews', app.reviews_json(l.id, null, 10),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('key', storage_key, 'alt', alt) order by sort, created_at), '[]'::jsonb) from app.listing_photo where listing_id = l.id and status = 'ready'),
    'lister', jsonb_build_object('first', app.first_name(a.name), 'since', a.created_at, 'verified', a.email_verified_at is not null, 'bio', app.mask_contact(a.bio),
      'business', case when a.lister_type = 'business' then app.mask_contact(a.lister_answers ->> 'business_name') end,
      'listings', (select count(*) from app.listing x where x.account_id = a.id and x.status = 'published'), 'rating', app.rating_of(null, a.id)),
    'booked', (select coalesce(jsonb_agg(jsonb_build_object('from', d.day, 'to', d.day) order by d.day), '[]'::jsonb) from (select x::date as day from generate_series(current_date, current_date + 60, interval '1 day') x where app.units_free(l, x::date, x::date) <= 0 limit 40) d),
    'related', (select coalesce(jsonb_agg(app.listing_card(x)), '[]'::jsonb) from (select * from app.listing x where x.status = 'published' and x.category_id = l.category_id and x.id <> l.id order by (x.place_id = l.place_id) desc, x.published_at desc limit 4) x));
end $$;
-- Places from the kit's official list: a place page is in the sitemap and indexable only when the place has
-- coordinates from a named source (and passes the inventory gate); two places with one name are told apart.
create or replace function app.api_seo_pages(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with pub as (select * from app.listing where status = 'published'), ok as (select id from app.place where lat is not null)
  select jsonb_build_object(
    'min', app.setting_int('seo_min_listings'),
    'all', (select jsonb_build_object('count', count(*), 'lastmod', max(updated_at)) from pub),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', category_id, 'count', n, 'lastmod', lm)), '[]'::jsonb) from (select category_id, count(*) n, max(updated_at) lm from pub group by 1) c),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', place_id, 'count', n, 'lastmod', lm)), '[]'::jsonb) from (select place_id, count(*) n, max(updated_at) lm from pub where place_id in (select id from ok) group by 1) c),
    'pairs', (select coalesce(jsonb_agg(jsonb_build_object('category', category_id, 'place', place_id, 'count', n, 'lastmod', lm)), '[]'::jsonb) from (select category_id, place_id, count(*) n, max(updated_at) lm from pub where place_id in (select id from ok) group by 1, 2) c),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'lastmod', updated_at, 'title', title,
        'photo', (select storage_key from app.listing_photo ph where ph.listing_id = pub.id and ph.status = 'ready' order by sort, created_at limit 1)) order by published_at desc), '[]'::jsonb) from pub)) $$;
create or replace function app.api_site_boot(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'settings', (select jsonb_object_agg(key, value) from app.setting where is_public),
    'categories', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'blurb', c.blurb, 'examples', c.examples, 'deposit_cents', c.deposit_cents,
        'count', (select count(*) from app.listing l where l.category_id = c.id and l.status = 'published')) order by c.sort) from app.category c where c.active),
    'places', (select jsonb_agg(jsonb_build_object('id', pl.id, 'gta', pl.gta, 'count', (select count(*) from app.listing l where l.place_id = pl.id and l.status = 'published'),
        'name', pl.name || case when pl.tier = 'upper' then ' ' || case pl.csd_type when 'County' then 'County' when 'United Counties' then '(United Counties)' when 'District Municipality' then 'District' else 'Region' end
                                when exists (select 1 from app.place x where x.name = pl.name and x.id <> pl.id and x.tier <> 'upper') and pl.csd_type <> 'City' then ' (' || pl.csd_type || ')' else '' end) order by pl.gta desc, pl.name) from app.place pl where pl.active),
    'copy', (select coalesce(jsonb_object_agg(key, body), '{}'::jsonb) from app.copy where locale = coalesce(p ->> 'locale', 'en')),
    'sig', (select coalesce(max(version), 0) from app.live_topic where topic = 'listings')) $$;
select app.posture(array[]::text[]);
update app.schema_marker set version = 20, applied_at = now();
