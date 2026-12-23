-- 0125 REQ-030 (Almash REQ-105): rental businesses from Overture Maps (free open data) beside OpenStreetMap, in the Greater
-- Toronto Area. Doubtful entries come in hidden, a shop already on the list is not listed twice, and still no email leaves.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table app.source_business drop constraint source_business_source_check;
alter table app.source_business add constraint source_business_source_check check (source in ('osm', 'overture', 'yelp', 'open_data', 'fixture'));
insert into app.source_tag (tag, category_id, label, gta_skip)
select t.tag, t.cat, t.label, false from (values ('av', 'cameras-electronics', 'Audio and video gear'), ('photo_booth', 'party-events', 'Photo booth'),
  ('formal_wear', 'fashion-costumes', 'Formal wear'), ('bin', 'equipment-hire', 'Disposal bin')) t(tag, cat, label)
 where exists (select 1 from app.category c where c.id = t.cat) on conflict (tag) do nothing;

-- the town a business is in: the one its address names (a Toronto borough is Toronto), when that is within 40 km, else the
-- nearest. By distance alone a Scarborough shop was filed under Markham.
create function app.source_home(p_lat numeric, p_lng numeric, p_city text) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select x.id from app.place x where x.active and x.lat is not null and p_lat is not null and p_lng is not null
      and lower(x.name) = case when lower(btrim(p_city)) in ('scarborough', 'etobicoke', 'north york', 'east york', 'york') then 'toronto' else lower(btrim(p_city)) end
      and app.geo_km(x.lat, x.lng, p_lat, p_lng) <= 40 order by app.geo_km(x.lat, x.lng, p_lat, p_lng) limit 1), app.nearest_place(p_lat, p_lng)) $$;

-- the same shop twice: in one town or within a kilometre, the same name, phone or own website
create function app.source_name_key(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select nullif(regexp_replace(regexp_replace(regexp_replace(lower(p), '[''’.]', '', 'g'), '\m(inc|ltd|limited|corp|co|the)\M', '', 'g'), '[^a-z0-9]', '', 'g'), '') $$;
create function app.source_phone_key(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select case when length(regexp_replace(p, '\D', '', 'g')) >= 10 then right(regexp_replace(p, '\D', '', 'g'), 10) end $$;
create function app.source_site_key(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select case when h !~ '(^|\.)(facebook|fb|bit|instagram|linktr|google|goo|yelp|yellowpages|kijiji|etsy|business|wixsite|weebly|square|twitter|x|tiktok|youtube|linkedin)\.[a-z.]+$' then h end
  from (select substring(lower(p) from '^(?:https?://)?(?:www\.)?([^/:?#]+)') as h) s $$;
-- the entry already on the list for this shop, or one that asked to be removed: it stays removed whatever the source. For
-- an entry that is itself stored (p_id), only an older one counts, so of two the first stays.
create function app.source_twin(p_id uuid, p_place text, p_lat numeric, p_lng numeric, p_name text, p_phone text, p_website text) returns uuid
language sql stable security definer set search_path = app, pg_temp as $$
  select b.id from app.source_business b left join app.source_business me on me.id = p_id
   where (b.place_id = p_place or app.geo_km(b.lat, b.lng, p_lat, p_lng) <= 1) and b.id is distinct from p_id and (b.listed or b.opted_out_at is not null)
     and (me.id is null or b.opted_out_at is not null or b.claimed_at is not null or (b.imported_at, b.id) < (me.imported_at, me.id))
     and (app.source_name_key(b.name) = app.source_name_key(p_name) or app.source_phone_key(b.phone) = app.source_phone_key(p_phone) or app.source_site_key(b.website) = app.source_site_key(p_website))
   order by b.opted_out_at is null, b.claimed_at is null, b.imported_at, b.id limit 1 $$;
revoke all on function app.source_name_key(text), app.source_phone_key(text), app.source_site_key(text),
  app.source_home(numeric, numeric, text), app.source_twin(uuid, text, numeric, numeric, text, text, text) from public, anon, authenticated;
grant execute on function app.source_name_key(text), app.source_phone_key(text), app.source_site_key(text),
  app.source_home(numeric, numeric, text), app.source_twin(uuid, text, numeric, numeric, text, text, text) to service_role;

select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'v_home text;', 'v_home text; v_ok boolean; v_phone text; v_site text; v_twin uuid; n_twin integer := 0; n_hidden integer := 0;');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'coalesce(app.nearest_place(coalesce((e ->> ''lat'')::numeric, (e #>> ''{center,lat}'')::numeric), coalesce((e ->> ''lon'')::numeric, (e #>> ''{center,lon}'')::numeric)), pl.id)',
  'coalesce(app.source_home(coalesce((e ->> ''lat'')::numeric, (e #>> ''{center,lat}'')::numeric), coalesce((e ->> ''lon'')::numeric, (e #>> ''{center,lon}'')::numeric), t ->> ''addr:city''), pl.id)');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$v_src not in ('osm', 'fixture')$o$, $n$v_src not in ('osm', 'overture', 'fixture')$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$    v_new := b.id is null;
$o$, $n$    v_new := b.id is null;
    -- a claimed business is its owner's: no import changes it
    if b.claimed_at is not null then continue; end if;
    -- a doubtful entry (the reader says so) is kept but never listed; a second entry for one shop only fills the gaps of the first
    v_ok := coalesce((e ->> 'listed')::boolean, true);
    v_phone := left(coalesce(t ->> 'phone', t ->> 'contact:phone'), 40);
    v_site := left(coalesce(t ->> 'website', t ->> 'contact:website'), 300);
    v_twin := app.source_twin(b.id, coalesce(b.place_id, v_home), coalesce((e ->> 'lat')::numeric, (e #>> '{center,lat}')::numeric), coalesce((e ->> 'lon')::numeric, (e #>> '{center,lon}')::numeric), v_name, v_phone, v_site);
    if v_twin is not null then
      n_twin := n_twin + 1;
      if v_ok then
        update app.source_business set phone = coalesce(phone, v_phone), website = coalesce(website, v_site), updated_at = now()
         where id = v_twin and claimed_at is null and opted_out_at is null and (phone is null and v_phone is not null or website is null and v_site is not null);
      end if;
      if not v_new then update app.source_business set listed = false, updated_at = now() where id = b.id and listed; end if;
      continue;
    end if;
    if not v_ok then n_hidden := n_hidden + 1; end if;
$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'insert into app.source_business (source, source_ref, name, place_id, email, phone, website, address, lat, lng, account_id)',
  'insert into app.source_business (listed, source, source_ref, name, place_id, email, phone, website, address, lat, lng, account_id)');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$values (v_src, v_ref, v_name, v_home, v_email, left(coalesce(t ->> 'phone', t ->> 'contact:phone'), 40), left(coalesce(t ->> 'website', t ->> 'contact:website'), 300),$o$,
  'values (v_ok, v_src, v_ref, v_name, v_home, v_email, v_phone, v_site,');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'set listed = true, name = v_name,', 'set listed = v_ok, name = v_name,');
-- only a listed business can have a claim email waiting (held: nothing is sent)
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'if b.email is not null and b.claimed_at is null', 'if b.listed and b.email is not null and b.claimed_at is null');
-- the town by town schedule belongs to the map; a file set is read as a whole
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$  insert into app.source_region (place_id) values (pl.id) on conflict (place_id) do nothing;$o$,
  $n$  insert into app.source_region (place_id) select pl.id where v_src <> 'overture' on conflict (place_id) do nothing;$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'where place_id = pl.id and listed) where place_id = pl.id;', $n$where place_id = pl.id and listed) where place_id = pl.id and v_src <> 'overture';$n$);
-- a release is the whole list: an unclaimed shop it no longer has (closed, or no longer a rental) is hidden
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$  insert into app.source_region (place_id) select$o$, $n$  if v_src = 'overture' and n_bus > 0 then
    update app.source_business x set listed = false, updated_at = now() where x.source = v_src and x.listed and x.claimed_at is null
      and x.source_ref not in (select (y ->> 'type') || '/' || (y ->> 'id') from jsonb_array_elements(p #> '{data,elements}') y where y ->> 'id' is not null);
  end if;
  insert into app.source_region (place_id) select$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$'held_mails', n_held)$o$, $n$'held_mails', n_held, 'twins', n_twin, 'hidden', n_hidden)$n$);

-- the staff page: how many are hidden
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, $o$'claimed', (select count(*) from app.source_business where claimed_at is not null),$o$,
  $n$'hidden', (select count(*) from app.source_business where not listed), 'claimed', (select count(*) from app.source_business where claimed_at is not null),$n$);

-- shops the map already lists twice in one town: the first stays
update app.source_business b set listed = false, updated_at = now()
 where b.listed and b.claimed_at is null and app.source_twin(b.id, b.place_id, b.lat, b.lng, b.name, b.phone, b.website) is not null;
update app.source_region r set businesses = (select count(*) from app.source_business b where b.place_id = r.place_id and b.listed) where r.businesses > 0;

update app.schema_marker set version = 125, applied_at = now();
