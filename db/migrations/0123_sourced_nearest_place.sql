-- 0123 REQ-030 (Almash REQ-105): an imported rental business belongs to its nearest place. The import searches a circle
-- around each place, so a Mississauga shop found from Toronto was filed under Toronto and missing from Mississauga.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the nearest place with a position, or nothing when the point is unknown
create function app.nearest_place(p_lat numeric, p_lng numeric) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select x.id from app.place x where x.active and x.lat is not null and p_lat is not null and p_lng is not null
   order by app.geo_km(x.lat, x.lng, p_lat, p_lng) limit 1 $$;
revoke all on function app.nearest_place(numeric, numeric) from public, anon, authenticated;
grant execute on function app.nearest_place(numeric, numeric) to service_role;

select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'v_kinds text[];', 'v_kinds text[]; v_home text;');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure,
  $o$    if pl.gta and coalesce(app.setting_bool('sourcing_gta_only'), true) and coalesce((select not x.gta from app.place x where x.active and x.lat is not null
        order by app.geo_km(x.lat, x.lng, coalesce((e ->> 'lat')::numeric, (e #>> '{center,lat}')::numeric), coalesce((e ->> 'lon')::numeric, (e #>> '{center,lon}')::numeric)) nulls last limit 1), false) then continue; end if;$o$,
  $n$    v_home := coalesce(app.nearest_place(coalesce((e ->> 'lat')::numeric, (e #>> '{center,lat}')::numeric), coalesce((e ->> 'lon')::numeric, (e #>> '{center,lon}')::numeric)), pl.id);
    if pl.gta and coalesce(app.setting_bool('sourcing_gta_only'), true) and not (select x.gta from app.place x where x.id = v_home) then continue; end if;$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$left(v_name, 80), pl.id, 'approved'$o$, $n$left(v_name, 80), v_home, 'approved'$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'values (v_src, v_ref, v_name, pl.id, v_email,', 'values (v_src, v_ref, v_name, v_home, v_email,');
-- what the GTA books on another site follows the business's own town too, and every town's count is kept
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'if pl.gta and (st.gta_skip or app.region_routed(st.category_id, pl.id)) then',
  'if (select x.gta from app.place x where x.id = v_home) and (st.gta_skip or app.region_routed(st.category_id, v_home)) then');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$  perform app.live_bump(array['sourcing']);$o$,
  $n$  update app.source_region r set businesses = c.n from (select place_id, count(*)::integer as n from app.source_business group by place_id) c where c.place_id = r.place_id and r.businesses <> c.n;
  perform app.live_bump(array['sourcing']);$n$);

-- businesses imported before this rule move to their nearest place, with their unclaimed account
update app.source_business b set place_id = app.nearest_place(b.lat, b.lng)
 where b.claimed_at is null and app.nearest_place(b.lat, b.lng) is distinct from b.place_id and b.lat is not null and b.lng is not null;
update app.account a set place_id = b.place_id from app.source_business b
 where b.account_id = a.id and b.claimed_at is null and a.password_hash is null and a.place_id is distinct from b.place_id;

-- a map server that does not answer is asked again in an hour, not a day (the first run, Toronto, got a 502)
select pg_temp.patch_fn('app.source_region_failed(jsonb)'::regprocedure, 'interval ''1 day''', 'interval ''1 hour''');
update app.source_region set next_run_at = now() where last_outcome like 'Overpass%' and businesses = 0;

update app.schema_marker set version = 123, applied_at = now();
