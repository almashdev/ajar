-- 0231 REQ-129: the feed keeps the one order that Boook.ca has too, from the kit (sql/feed-order.sql.tmpl): nearest first, sellers
-- and kinds in turn, a price and a real photo count. New here: a step of 25 km holds six of a kind, so the many stays of a city do not
-- push the boats and drivers behind all of them. The near circle leaves out far shop items only: of the others, whatever could
-- stand on the page asked for is kept.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ===== kit sql/feed-order.sql.tmpl (0.106.0), as it is =====
create function app.feed_score(p_km double precision, p_turn bigint, p_priced boolean, p_photo boolean) returns double precision language sql immutable parallel safe
  return coalesce(p_km, 60) + 4 * (p_turn - 1) + case when p_priced then 0 else 10 end - case when p_photo then 10 else 0 end;
create function app.feed_step(p_score double precision, p_nth bigint) returns bigint language sql immutable parallel safe
  return greatest(floor((p_score + 10) / 25)::bigint, (p_nth - 1) / 6);
revoke all on function app.feed_score(double precision, bigint, boolean, boolean), app.feed_step(double precision, bigint) from public;
grant execute on function app.feed_score(double precision, bigint, boolean, boolean), app.feed_step(double precision, bigint) to service_role;

do $do$
declare f constant regprocedure := 'app.api_feed(jsonb)'::regprocedure;
begin
  perform set_config('check_function_bodies', 'off', true);
  -- src = 'car' is one partner's list, not a shop: no turns as a seller, its own order only settles a tie
  perform pg_temp.patch_fn(f, $o$case when t.place_id = $3 then least(t.km, 3) else coalesce(t.km, 60) end + case when t.src = 'car' then t.turn * 0.001 else 4 * (t.turn - 1) end + case when t.rate is null then 10 else 0 end + case when t.loose then 40000 else 0 end - case when t.photo then 10 else 0 end as score from t)$o$,
    $n$app.feed_score(case when t.place_id = $3 then least(t.km, 3) else t.km end, case when t.src = 'car' then 1 else t.turn end, t.rate is not null, t.photo) + case when t.src = 'car' then t.turn * 0.001 else 0 end + case when t.loose then 40000 else 0 end as score from t)$n$);
  perform pg_temp.patch_fn(f, $o$ as rot from s where $17 >= 30000 or case when s.src = 'shop' then s.score <= $17 else $19 is not null or floor((s.score + 10) / 25) <= floor(($17 + 10) / 25) end),
      n as (select s.*, case when s.photo and s.src <> 'shop' then row_number() over (partition by s.photo, s.src = 'shop' order by floor((s.score + 10) / 25), s.rot, s.src = 'listing' desc, s.score, s.id) end as m,$o$,
    $n$ as rot from s where $17 >= 30000 or s.src <> 'shop' or s.score <= $17),
      v as (select w.*, app.feed_step(w.score, w.rot) as step from w where w.src = 'shop' or $19 is not null or least(w.rot, w.nth) <= $14),
      l as (select v.*, row_number() over (partition by v.photo, v.kind, v.step order by v.score, v.id) as lap from v),
      n as (select s.*, case when s.photo and s.src <> 'shop' then row_number() over (partition by s.photo, s.src = 'shop' order by s.step, s.lap, s.src = 'listing' desc, s.score, s.id) end as m,$n$);
  perform pg_temp.patch_fn(f, $o$ as before from w s where$o$, $n$ as before from l s where$n$);
  perform set_config('check_function_bodies', 'on', true);
end $do$;

update app.schema_marker set version = 231, applied_at = now();
