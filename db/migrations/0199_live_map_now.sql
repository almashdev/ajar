-- The Live map a few seconds behind (REQ-112, kit sql/live-map-now.sql.tmpl): a small read of who is on the site at this moment,
-- so the map asks every few seconds and reads the whole map when a lead or an order came in. app.live_map keeps its rules on who
-- may read it; it only learns the word `part`.
-- Tests: db/tests/99_zzzzz_live_map.sql.

-- Open visits only (the index on last_seen), one per person, with the id of the pin the whole map gives them: the newest lead or
-- order of that visitor, else the visit. It shows nothing the whole map does not. `mark` moves when a lead or an order came in
-- (the newest and how many, each kind by itself, so a date in the future hides nothing): the page then reads the whole map.
create function app.live_map_now() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  with
  mine as materialized (select m.id, m.kind, m.visitor, m.at from app.live_map_pins(((now() at time zone 'America/Toronto')::date - 6)::timestamp at time zone 'America/Toronto') m where m.kind in ('lead', 'order')),
  person as (select distinct on (x.visitor) x.* from app.visit_live x where x.ended_at is null and x.last_seen > now() - interval '2 minutes' order by x.visitor, x.last_seen desc),
  who as (select distinct on (m.visitor) m.visitor, m.kind, m.id from mine m where m.visitor in (select visitor from person) order by m.visitor, m.at desc nulls last, m.id),
  here as (
    select coalesce(w.kind || ':' || w.id, 'visit:' || p.id) as id, coalesce(w.kind, 'visitor') as kind, p.lat, p.lng, p.city, p.region, p.country, true as live, p.path, p.device, p.source,
      extract(epoch from now() - p.first_seen)::integer as seconds, p.last_seen as at
      from person p left join who w on w.visitor = p.visitor order by p.last_seen desc limit 600)
  select jsonb_build_object('at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'live_now', (select count(*) from person),
    'mark', coalesce((select string_agg(concat_ws(' ', q.kind, extract(epoch from q.at), q.n), ' ' order by q.kind) from (select kind, max(at) as at, count(distinct id) as n from mine group by kind) q), ''),
    'now', coalesce((select jsonb_agg(to_jsonb(here) order by at desc) from here), '[]'::jsonb))
$$;

revoke all on function app.live_map_now() from public, anon, authenticated;
grant execute on function app.live_map_now() to service_role;

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.live_map(jsonb)'::regprocedure, '  return app.live_map_data();',
  '  if p ->> ''part'' = ''now'' then return app.live_map_now(); end if;
  return app.live_map_data();');

update app.schema_marker set version = 199, applied_at = now();
