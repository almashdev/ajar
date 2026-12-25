-- 0164 platform REQ-129, REQ-118: the real photos of an item, from the rental shop's own website. Only addresses are kept: each
-- photo loads from the shop's own address, with a credit and a link to the page it stands on. The shop's own listing comes first.
-- "Remove my photos" works at once, and a later read never brings them back.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- addresses only: at most 30, https, nothing in them that could end an attribute
create function app.source_photos_ok(p text[]) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select cardinality(p) <= 30 and not exists (select 1 from unnest(p) x where x is null or length(x) > 600 or x !~ '^https://[^\s<>"'']+$') $$;
alter table app.source_item
  add column photos    text[] not null default '{}' check (app.source_photos_ok(photos)),
  add column photo_url text check (length(photo_url) <= 300 and photo_url ~ '^https?://[^\s<>"'']+$'),
  add column has_photo boolean generated always as (photos <> '{}') stored;
comment on column app.source_item.photos is 'Addresses of the photos of this item on the shop''s own website; the files are never stored';
comment on column app.source_item.has_photo is 'For the filter and the order of the feed, in its index';
comment on column app.source_item.photo_url is 'The page of the shop''s website the photos stand on';
alter table app.source_business add column photos_off boolean not null default false, add column site_reader smallint not null default 0;
comment on column app.source_business.photos_off is 'The shop said no: the photos of its website are never shown and never saved again';
comment on column app.source_business.site_reader is 'The version of the reader that read the website last (setting sourcing_reader)';
insert into app.setting (key, value, label, grp) values
  ('source_site_photos', 'true', 'Rental businesses: show the photos of a shop''s own website, with a credit, until it lists the item itself', 'sourcing'),
  ('sourcing_reader', '3', 'Rental businesses: version of the website reader; one higher reads every website once more', 'sourcing');

-- ===== the one place that decides whether an item shows photos =====
create function app.source_photo(i app.source_item, b app.source_business, p_all boolean default false) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select case when s.shown then jsonb_build_object('photo', i.photos[1], 'photo_from', jsonb_build_object('name', b.name, 'url', coalesce(i.photo_url, i.url, b.website))) else '{"photo": null, "photo_from": null}'::jsonb end
    || case when p_all then jsonb_build_object('photos', case when s.shown then to_jsonb(i.photos) else '[]'::jsonb end) else '{}'::jsonb end
  from (select cardinality(i.photos) > 0 and not b.photos_off and coalesce(app.setting_bool('source_site_photos'), false) as shown) s $$;
-- does a shop show photos of its own website now? (the invitation, the claim page, its own page)
create function app.source_has_photos(p_business uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(app.setting_bool('source_site_photos'), false) and exists (select 1 from app.source_business b join app.source_item i on i.business_id = b.id
    where b.id = p_business and not b.photos_off and b.opted_out_at is null and i.photos <> '{}' and i.gone_at is null) $$;
-- numbers only: a job may print this
create function app.source_photo_counts() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('photo_items', count(*), 'photos', coalesce(sum(cardinality(i.photos)), 0), 'photo_shops', count(distinct i.business_id), 'photos_off', (select count(*) from app.source_business where photos_off and opted_out_at is null))
    from app.source_item i join app.source_business b on b.id = i.business_id where b.listed and b.opted_out_at is null and i.gone_at is null and i.photos <> '{}' $$;

-- ===== what a read of the website saves =====
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'v_ids uuid[];', 'v_ids uuid[]; v_off boolean;');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, '  v_many := cardinality(v_ids) > 3;', '  v_many := cardinality(v_ids) > 3;
  -- the photos belong to the website: a no from one of its shops, also one that left, counts for all of them
  v_off := exists (select 1 from app.source_business x join app.source_business o on o.id = x.id or o.site_key = x.site_key where x.id = any (v_ids) and o.photos_off);');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'url text, seq integer) on commit drop', 'url text, seq integer, photos text[], photo_url text) on commit drop');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'then x.url end, x.n
', 'then x.url end, x.n,
      case when v_off then ''{}''::text[] else array(select u from (select u, min(ord) as ord from jsonb_array_elements_text(case when jsonb_typeof(x.photos) = ''array'' then x.photos else ''[]''::jsonb end) with ordinality t(u, ord) where app.source_photos_ok(array[u]) group by u) k order by ord limit 30) end,
      case when length(x.photo_url) <= 300 and x.photo_url ~ ''^https?://[^\s<>"'''']+$'' then x.photo_url end
');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'e.value ->> ''url'' as url, e.ordinality', 'e.value ->> ''url'' as url, e.value -> ''photos'' as photos, e.value ->> ''photo_url'' as photo_url, e.ordinality');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'price_flat_cents, url, read_at, seq, main)', 'price_flat_cents, url, photos, photo_url, read_at, seq, main)');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'r.flat, r.url, now(),', 'r.flat, r.url, r.photos, case when r.photos <> ''{}'' then r.photo_url end, now(),');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'url = excluded.url, read_at = now()', 'url = excluded.url, photos = excluded.photos, photo_url = excluded.photo_url, read_at = now()');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'update app.source_item set gone_at = now() where', 'update app.source_item set gone_at = now(), photos = ''{}'', photo_url = null where');
-- a website that says no, was sold or is gone, or shows nothing to rent, loses its photos at once; one that did not answer keeps them
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, '    select count(*) into n from app.source_item where business_id = b.id', '    if v_state in (''robots'', ''parked'', ''moved'') or (v_state = ''ok'' and not exists (select 1 from source_read)) then update app.source_item set photos = ''{}'', photo_url = null where business_id = b.id and photos <> ''{}''; end if;
    select count(*) into n from app.source_item where business_id = b.id');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'set site_state = v_state,', 'set site_state = v_state, site_reader = coalesce((p ->> ''reader'')::smallint, 1),');
-- a shop that has joined is never changed by a read, but the photos of its website follow the website: a no there counts too
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, '  for b in select * from app.source_business where id = any (v_ids) and claimed_at is null', '  if v_state <> ''down'' then
    update app.source_item i set photos = coalesce((select r.photos from source_read r where r.ref = i.ref), ''{}''), photo_url = (select r.photo_url from source_read r where r.ref = i.ref and r.photos <> ''{}'')
      from app.source_business o where o.id = i.business_id and o.id = any (v_ids) and o.claimed_at is not null and i.has_photo;
  end if;
  update app.source_business set site_read_at = now(), site_state = v_state, site_reader = coalesce((p ->> ''reader'')::smallint, 1) where id = any (v_ids) and claimed_at is not null and opted_out_at is null;
  for b in select * from app.source_business where id = any (v_ids) and claimed_at is null');
select pg_temp.patch_fn('app.source_sites_due(jsonb)'::regprocedure, 'b.site_key is not null and b.claimed_at is null and', 'b.site_key is not null and (b.claimed_at is null or exists (select 1 from app.source_item i where i.business_id = b.id and i.has_photo)) and');
-- hundreds of places on one homepage: its list proves nothing about each of them
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'if v_state = ''ok'' and not b.listed and coalesce(', 'if v_state = ''ok'' and not b.listed and cardinality(v_ids) <= 15 and coalesce(');
select pg_temp.patch_fn('app.source_sites_due(jsonb)'::regprocedure, 'app.setting_int(''sourcing_items_days''), 30) end)))', 'app.setting_int(''sourcing_items_days''), 30) end)) or bool_or(b.site_reader < coalesce(app.setting_int(''sourcing_reader''), 0)))');
select pg_temp.patch_fn('app.source_sites_due(jsonb)'::regprocedure, '''ids'', x.ids)', '''ids'', x.ids, ''photos'', not exists (select 1 from app.source_business o where o.site_key = x.site_key and o.photos_off))');
-- another website: the photos of the old one go
create function app.source_site_changed() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin update app.source_item set photos = '{}', photo_url = null where business_id = new.id and photos <> '{}'; return null; end $$;
create trigger source_business_site after update of website on app.source_business for each row when (old.site_key is distinct from new.site_key) execute function app.source_site_changed();

-- ===== what a visitor sees =====
select pg_temp.patch_fn('app.api_feed(jsonb)'::regprocedure, '''photo'', ph.storage_key, ''photo_alt'', nullif(ph.alt, ''''),', '''photo'', ph.storage_key, ''photo_alt'', nullif(ph.alt, ''''), ''photo_from'', null,');
select pg_temp.patch_fn('app.api_feed(jsonb)'::regprocedure, '''photo_alt'', f.data ->> ''photo_alt'',', '''photo_alt'', f.data ->> ''photo_alt'', ''photo_from'', null,');
select pg_temp.patch_fn('app.api_feed(jsonb)'::regprocedure, '''photo'', null, ''photo_alt'', null,', '''photo_alt'', null,');
select pg_temp.patch_fn('app.api_feed(jsonb)'::regprocedure, '''rating'', null, ''reviews'', 0)
        from app.source_item i', '''rating'', null, ''reviews'', 0) || app.source_photo(i, b)
        from app.source_item i');
select pg_temp.patch_fn('app.stock_row(uuid, text, text, integer, integer, integer, integer, text, timestamp with time zone, text, text, text, boolean, numeric)'::regprocedure, '''km'', round(p_km, 1))',
  '''km'', round(p_km, 1)) || (select app.source_photo(i, b) from app.source_item i join app.source_business b on b.id = i.business_id where i.id = p_id)');
select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, '''place'', pl.name, ''place_id'', pl.id)', '''place'', pl.name, ''place_id'', pl.id) || app.source_photo(i, b, true)');

-- the filters and the order of the feed (0161): a shop's item with photos counts as one, and stands where a photo stands
drop index app.source_item_feed;
create index source_item_feed on app.source_item (business_id, loose, (rate_cents is null), seq, id) include (category_id, rate_cents, listing_id, facts, has_photo) where ref is not null and gone_at is null;
do $do$
declare f constant regprocedure := 'app.api_feed(jsonb)'::regprocedure;
begin
  perform pg_temp.patch_fn(f, 'nothing is read: a shop''s item has no photo, no state', 'nothing is read: a shop''s item has no state');
  perform pg_temp.patch_fn(f, $o$or coalesce(v_attrs ->> 'has', '') ~ '\m(photo|delivery|instant)\M');$o$, $n$or coalesce(v_attrs ->> 'has', '') ~ '\m(delivery|instant)\M');$n$);
  perform pg_temp.patch_fn(f, 'i.loose, i.seq, i.facts from app.source_item i', 'i.loose, i.seq, i.facts, i.has_photo from app.source_item i');
  perform pg_temp.patch_fn(f, $o$format(v_price, 'i.rate_cents', 'i.facts', 'i.category_id')$o$, $n$replace(format(v_price, 'i.rate_cents', 'i.facts', 'i.category_id'), 'i.facts @>', '(i.facts || case when i.has_photo and (select app.setting_bool(''source_site_photos'')) then ''{has:photo}''::text[] else ''{}''::text[] end) @>')$n$);
  perform pg_temp.patch_fn(f, $o$ else 'i.facts' end || $q$*//*rank:false, null::text*/$o$, $n$ else 'i.facts' end || $q$ || case when i.has_photo and (select app.setting_bool('source_site_photos')) then '{has:photo}'::text[] else '{}'::text[] end*//*rank:i.has_photo and (select app.setting_bool('source_site_photos')), null::text*/$n$);
  -- 10 km nearer: an item at a cost of r may stand r + 10 km away, or that much deeper in its shop
  perform pg_temp.patch_fn(f, '(x.km <= $17 or x.place_id = $3)', '(x.km <= $17 + 10 or x.place_id = $3)');
  perform pg_temp.patch_fn(f, 'ceil($17 / 4) + 2', 'ceil(($17 + 10) / 4) + 2');
  -- it keeps its own place among the shops' items (10 km nearer, as every real photo): the turns by kind are for the others
  perform pg_temp.patch_fn(f, $o$case when s.photo then row_number() over (partition by s.photo order by$o$, $n$case when s.photo and s.src <> 'shop' then row_number() over (partition by s.photo, s.src = 'shop' order by$n$);
  perform pg_temp.patch_fn(f, 'when n.photo then 4 + 2 * (n.m - 8) else 0 end', 'when n.m > 8 then 4 + 2 * (n.m - 8) else 0 end');
end $do$;

-- ===== the items of Boook.ca: whose website a photo is from =====
alter table app.feed_item add column photo_from jsonb check (jsonb_typeof(photo_from) = 'object');
comment on column app.feed_item.photo_from is '{name, url} of the website the photos are from; null for the lister''s own photos';
select pg_temp.patch_fn('app.api_feed_save(jsonb)'::regprocedure, 'coalesce(x.photos, ''[]''::jsonb) as photos,', 'coalesce(x.photos, ''[]''::jsonb) as photos,
        case when length(x.photo_from ->> ''name'') between 1 and 160 and length(x.photo_from ->> ''url'') <= 300 and x.photo_from ->> ''url'' ~ ''^https?://[^\s<>"'''']+$'' then jsonb_build_object(''name'', x.photo_from ->> ''name'', ''url'', x.photo_from ->> ''url'') end as photo_from,');
select pg_temp.patch_fn('app.api_feed_save(jsonb)'::regprocedure, 'photos jsonb, url text,', 'photos jsonb, photo_from jsonb, url text,');
select pg_temp.patch_fn('app.api_feed_save(jsonb)'::regprocedure, 'f.photos, f.url,', 'f.photos, f.photo_from, f.url,');
select pg_temp.patch_fn('app.api_feed_save(jsonb)'::regprocedure, 'x.photos, x.url,', 'x.photos, x.photo_from, x.url,');
select pg_temp.patch_fn('app.api_feed_save(jsonb)'::regprocedure, 'price_unit, photos, url,', 'price_unit, photos, photo_from, url,');
select pg_temp.patch_fn('app.api_feed_save(jsonb)'::regprocedure, 'd.photos, d.url,', 'd.photos, d.photo_from, d.url,');
select pg_temp.patch_fn('app.api_feed_save(jsonb)'::regprocedure, 'photos = excluded.photos,', 'photos = excluded.photos, photo_from = excluded.photo_from,');
-- the switch holds for them too
select pg_temp.patch_fn('app.api_feed(jsonb)'::regprocedure, '''photo'', f.photos ->> 0, ''photo_alt'', null,', '''photo'', case when f.photo_from is null or (select app.setting_bool(''source_site_photos'')) then f.photos ->> 0 end, ''photo_alt'', null, ''photo_from'', case when (select app.setting_bool(''source_site_photos'')) then f.photo_from end,');
select pg_temp.patch_fn('app.api_supply_items(jsonb)'::regprocedure, 'f.photos ->> 0,', 'case when f.photo_from is null or (select app.setting_bool(''source_site_photos'')) then f.photos ->> 0 end,');

-- ===== "Remove my photos" =====
-- every shop of the same website: the photos are the website's
create function app.source_photos_stop(p_business uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare v_ids uuid[] := array(select o.id from app.source_business b join app.source_business o on o.id = b.id or o.site_key = b.site_key where b.id = p_business);
begin
  update app.source_business set photos_off = true where id = any (v_ids) and not photos_off;
  update app.source_item set photos = '{}', photo_url = null where business_id = any (v_ids) and photos <> '{}';
  perform app.live_bump(array['sourcing', 'listings']);
end $$;
-- the link of the invitation proves the shop, as for app.source_opt_out. Only its photos go: the shop stays and so does the link.
create function app.api_source_photos_off(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business;
begin
  b := app.source_by_token(p ->> 'token');
  if b.id is null then b := app.source_by_remove_key(p ->> 'token'); end if;
  if b.id is null then raise exception 'This link has expired. Write to us and we will remove the photos by hand.' using errcode = 'P0001'; end if;
  perform app.source_photos_stop(b.id);
  if not b.photos_off then perform app.act('account', b.name || ' took the photos of its website off Ajar', '/staff/sourcing', 'photos_off', 'source_business', b.id::text); end if;
  return jsonb_build_object('ok', true, 'business', b.name);
end $$;
-- the same from the account of a shop that has joined
create function app.api_source_my_photos_off(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business; n integer := 0;
begin
  for b in select * from app.source_business where account_id = app.uuid_of(p, 'account_id') and claimed_at is not null loop
    perform app.source_photos_stop(b.id);
    if not b.photos_off then perform app.act('account', b.name || ' took the photos of its website off Ajar', '/staff/sourcing', 'photos_off', 'source_business', b.id::text); end if;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'There is no rental shop on this account.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;
insert into app.api_allow (name) values ('source_photos_off'), ('source_my_photos_off');
select pg_temp.patch_fn('app.api_shop_mine(jsonb)'::regprocedure, '''approved'', a.lister_status = ''approved'')', '''approved'', a.lister_status = ''approved'', ''site_photos'', exists (select 1 from app.source_business b where b.account_id = a.id and b.claimed_at is not null and app.source_has_photos(b.id)))');
-- a visitor may ask our team, and the team does it beside "Take the shop off"
alter table app.shop_note drop constraint shop_note_kind_check;
alter table app.shop_note add constraint shop_note_kind_check check (kind in ('claim', 'photos', 'remove', 'fix'));
select pg_temp.patch_fn('app.api_shop_note_create(jsonb)'::regprocedure, 'v_kind not in (''claim'', ''remove'', ''fix'')', 'v_kind not in (''claim'', ''photos'', ''remove'', ''fix'')');
select pg_temp.patch_fn('app.api_shop_note_create(jsonb)'::regprocedure, 'when ''remove'' then ''Someone asks us to remove ''', 'when ''photos'' then ''Someone asks us to remove the photos of '' || b.name || ''. Check it and take the photos off''
                           when ''remove'' then ''Someone asks us to remove ''');
select pg_temp.patch_fn('app.api_shop_note_create(jsonb)'::regprocedure, 'case when v_kind = ''remove'' then 1', 'case when v_kind in (''remove'', ''photos'') then 1');
select pg_temp.patch_fn('app.d_shop_note_do(jsonb)'::regprocedure, 'elsif v_do = ''done'' then', 'elsif v_do in (''done'', ''photos'') then
    if v_do = ''photos'' then
      perform app.source_photos_stop(b.id);
      perform app.act(''account'', ''The photos of '' || b.name || '' were taken off Ajar at its request'', ''/staff/sourcing'', ''photos_off'', ''source_business'', b.id::text);
    end if;');
-- a shop that leaves takes its photos along: no address of them stays
select pg_temp.patch_fn('app.d_shop_note_do(jsonb)'::regprocedure, 'claim_token_hash = null where id = b.id;', 'claim_token_hash = null where id = b.id;
    perform app.source_photos_stop(b.id);');
select pg_temp.patch_fn('app.source_opt_out(jsonb)'::regprocedure, 'claim_token_hash = null where id = b.id;', 'claim_token_hash = null where id = b.id;
  perform app.source_photos_stop(b.id);');

-- ===== what the invitation, the claim page and staff read =====
select pg_temp.patch_fn('app.source_claim_peek(jsonb)'::regprocedure, '''can_claim'', b.can_claim,', '''can_claim'', b.can_claim, ''photos'', app.source_has_photos(b.id),');
select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, '''found_url'', m.found_url,', '''found_url'', m.found_url, ''photos'', app.source_has_photos(m.business_id),');
select pg_temp.patch_fn('app.invite_counts()'::regprocedure, '''found_url'', x.found_url)', '''found_url'', x.found_url, ''photos'', app.source_has_photos(b.id))');
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, 'where a.status = ''waiting'' and a.hop > 0)),', 'where a.status = ''waiting'' and a.hop > 0)) || app.source_photo_counts(),');

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('source_photos_ok', 'source_photo', 'source_has_photos', 'source_photo_counts', 'source_site_changed', 'source_photos_stop', 'api_source_photos_off', 'api_source_my_photos_off') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
update app.schema_marker set version = 164, applied_at = now();
