-- 0120 REQ-112 (reference platform REQ-1268): an item that is still out is not free, on any day, until it is marked returned.
-- A rental whose return time has passed kept only its own days, so the next days could be offered and booked while the renter
-- still had the item. The lister and Trust and safety already hear about it (late notices and the To do of api_tick_trust); marking
-- the rental returned frees the days at once. Test: db/tests/99_still_out.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.is_still_out(q app.rent_request) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select q.status = 'active' and coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto') < now() $$;
-- Why days are not free, for the lister and staff: the rental that is still out, else the general words.
create function app.not_free_words(p_listing uuid, p_words text) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select 'This item is still out on rental ' || q.number || '. Mark that rental returned first.' from app.rent_request q where q.listing_id = p_listing and app.is_still_out(q) order by q.end_date limit 1), p_words) $$;
revoke all on function app.is_still_out(app.rent_request), app.not_free_words(uuid, text) from public, anon, authenticated, service_role;

select pg_temp.patch_fn('app.units_free(app.listing,date,date,timestamptz,timestamptz,uuid)'::regprocedure,
  $o$and d::date between q.start_date and q.end_date + case when q.start_at is null then l.turnaround_days else 0 end
          and (p_start_at is null$o$,
  $n$and d::date >= q.start_date and (app.is_still_out(q) or d::date <= q.end_date + case when q.start_at is null then l.turnaround_days else 0 end)
          and (app.is_still_out(q) or p_start_at is null$n$);
select pg_temp.patch_fn(p.oid::regprocedure, $o$then raise exception 'Those days are not free. Choose other days.' using$o$,
  $n$then raise exception '%', app.not_free_words(l.id, 'Those days are not free. Choose other days.') using$n$)
  from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'rental_offer';
select pg_temp.patch_fn(p.oid::regprocedure, $o$raise exception '%', case when l.units > 1 then 'Not enough are free on those days any more.' else 'Another request for these days was already accepted.' end using$o$,
  $n$raise exception '%', app.not_free_words(l.id, case when l.units > 1 then 'Not enough are free on those days any more.' else 'Another request for these days was already accepted.' end) using$n$)
  from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = 'rent_request_answer';
select pg_temp.patch_fn('app.api_block_set(jsonb)'::regprocedure, $o$then raise exception 'A rental already holds those days. Block other days or fewer.' using$o$,
  $n$then raise exception '%', app.not_free_words(l.id, 'A rental already holds those days. Block other days or fewer.') using$n$);
select pg_temp.patch_fn('app.d_hold_set(jsonb)'::regprocedure, $o$then raise exception 'Those days are not free.' using$o$, $n$then raise exception '%', app.not_free_words(l.id, 'Those days are not free.') using$n$);
select pg_temp.patch_fn('app.d_availability(jsonb)'::regprocedure,
  $o$                     when exists (select 1 from generate_series(v_from, v_to, interval '1 day') d where app.is_closed$o$,
  $n$                     when exists (select 1 from app.rent_request q where q.listing_id = l.id and app.is_still_out(q)) then 'still_out'
                     when exists (select 1 from generate_series(v_from, v_to, interval '1 day') d where app.is_closed$n$);

update app.schema_marker set version = 120, applied_at = now();
