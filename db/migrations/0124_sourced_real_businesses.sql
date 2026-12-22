-- 0124 REQ-030 (Almash REQ-105): only real rental businesses are listed. The first import that reached the map brought in
-- 129 entries, most of them Bike Share docks named after street corners. Nothing is deleted: every entry imported before
-- this rule is hidden, and the next run lists the ones that pass.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table app.source_business add column listed boolean not null default true;
comment on column app.source_business.listed is 'false: an import brought it in, but it is not a rental business (a bike share dock); never shown, asked or emailed';

-- a shop, a boat, car or ski rental, or a bicycle or other rental with a way to reach it. Never a bike or scooter share.
create function app.source_is_business(t jsonb) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select concat_ws(' ', t ->> 'name', t ->> 'operator', t ->> 'brand', t ->> 'website', t ->> 'contact:website', t ->> 'operator:website') !~* '(bike|cycle|scooter)[ -]?shar'
     and not (t ? 'network') and coalesce(t ->> 'bicycle_rental', '') !~* 'dock|drop|hub|station'
     and (t ? 'shop' or t ? 'office' or t ? 'craft' or coalesce(t ->> 'amenity', '') in ('boat_rental', 'car_rental', 'ski_rental')
          or coalesce(t ->> 'bicycle_rental', '') = 'shop' or t ?| array['phone', 'contact:phone', 'website', 'contact:website', 'email', 'contact:email']) $$;
revoke all on function app.source_is_business(jsonb) from public, anon, authenticated;
grant execute on function app.source_is_business(jsonb) to service_role;

-- a rental shop whose map entry does not say what it rents
insert into app.source_tag (tag, category_id, label, gta_skip) select 'general', 'equipment-hire', 'General', false
 where exists (select 1 from app.category where id = 'equipment-hire') on conflict (tag) do nothing;

select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$if v_name is null or v_name = '' or t ? 'network' then continue; end if;$o$,
  $n$if v_name is null or v_name = '' or not app.source_is_business(t) then continue; end if;$n$);
-- a bike shop that also rents, and a rental shop that does not say what it rents (cars and boats have their own sites in the GTA)
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$        union all select case when t ->> 'shop' = 'tool_hire' then 'tool_hire' end) s$o$,
  $n$        union all select case when t ->> 'service:bicycle:rental' = 'yes' then 'bicycle' end
        union all select case when t ->> 'shop' = 'rental' and not (t ? 'rental') and not (t ? 'amenity') and v_name !~* '\m(cars?|autos?|trucks?|vans?|vehicles?|limos?|limousines?|u-?haul|rvs?|motorcycles?|boats?|yachts?|canoes?|kayaks?)\M' then 'general' end
        union all select case when t ->> 'shop' = 'tool_hire' then 'tool_hire' end) s$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'update app.source_business set name = v_name,', 'update app.source_business set listed = true, name = v_name,');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, '(select count(*) from app.source_business where place_id = pl.id)', '(select count(*) from app.source_business where place_id = pl.id and listed)');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'count(*)::integer as n from app.source_business group by place_id', 'count(*) filter (where listed)::integer as n from app.source_business group by place_id');

select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, 'where b.opted_out_at is null', 'where b.listed and b.opted_out_at is null');
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, 'or b.opted_out_at is not null then', 'or b.opted_out_at is not null or not b.listed then');
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'and b.opted_out_at is null', 'and b.listed and b.opted_out_at is null');
select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, 'and b.opted_out_at is null', 'and b.listed and b.opted_out_at is null');
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, $o$'businesses', (select count(*) from app.source_business), $o$, $n$'businesses', (select count(*) from app.source_business where listed), $n$);
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, $o$'items', (select count(*) from app.source_item), $o$, $n$'items', (select count(*) from app.source_item i join app.source_business b on b.id = i.business_id where b.listed), $n$);
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, 'on pl.id = b.place_id order by b.imported_at desc limit 200', 'on pl.id = b.place_id where b.listed order by b.imported_at desc limit 200');

-- hide what came in before the rule, and look at every place again
update app.source_business set listed = false where claimed_at is null;
update app.source_region set businesses = 0, next_run_at = now() where last_run_at is not null;

update app.schema_marker set version = 124, applied_at = now();
