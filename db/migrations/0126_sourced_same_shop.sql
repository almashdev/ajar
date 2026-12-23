-- 0126 REQ-030 (platform REQ-105): seen on the live pages after the first Overture import. One chain showed twice in Toronto
-- ("Rental Centre" from one map, "Rental Services" from the other), and an advertising firm stood among the rental shops.
-- Nothing is deleted: both are hidden.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- "Centre", "Services" and "Svc" do not make another shop
create or replace function app.source_name_key(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select nullif(regexp_replace(regexp_replace(regexp_replace(lower(p), '[''’.]', '', 'g'), '\m(inc|ltd|limited|corp|co|the|services?|svc|centre|center)\M', '', 'g'), '[^a-z0-9]', '', 'g'), '') $$;
select pg_temp.patch_fn('app.source_is_business(jsonb)'::regprocedure, $o$     and not (t ? 'network')$o$, $n$     and coalesce(t ->> 'name', '') !~* '\mads?\M' and not (t ? 'network')$n$);

update app.source_business b set listed = false, updated_at = now()
 where b.listed and b.claimed_at is null and (b.name ~* '\mads?\M' or app.source_twin(b.id, b.place_id, b.lat, b.lng, b.name, b.phone, b.website) is not null);
update app.source_region r set businesses = (select count(*) from app.source_business b where b.place_id = r.place_id and b.listed) where r.businesses > 0;

update app.schema_marker set version = 126, applied_at = now();
