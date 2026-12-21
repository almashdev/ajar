-- 0116: content freshness (almash REQ-110 = Ajar REQ-1229, kit 0.44.2). Google's January 2027 core update looks at
-- freshness and at dates changed to look new. (1) A written page's updated_at (app.content: posts, pages, FAQ) moves
-- only when its title, body or search snippet changes (kit app.content_touch; a date edited by hand is put back, and a
-- publish or an IndexNow stamp no longer moves it). (2) The Search Console rewrite queue accepts reason 'stale'
-- (3 or more clicks in 28 days, content unchanged for 180 days), and the daily sync reads the content dates from
-- api_gsc_begin. The rewrite writer itself stays off (rewrite_on false): this change only prepares it.
-- Backward compatible: the old image ignores content_dates and never sends reason 'stale'.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- from @almash/kit sql/freshness.sql.tmpl (kit 0.44.2)
create or replace function app.content_touch() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
declare d text := tg_argv[0]; c text; changed boolean := false; j jsonb := to_jsonb(new);
begin
  if tg_op = 'INSERT' then
    return new;
  end if;
  for i in 1 .. coalesce(array_length(tg_argv, 1), 0) - 1 loop
    c := tg_argv[i];
    if j -> c is distinct from to_jsonb(old) -> c then changed := true; exit; end if;
  end loop;
  return jsonb_populate_record(new, jsonb_build_object(d, case when changed then to_jsonb(now()) else to_jsonb(old) -> d end));
end $$;
revoke all on function app.content_touch() from public, anon, authenticated;

-- 0030 moved updated_at on every update (app.touch_updated); the content trigger replaces it.
drop trigger content_touch on app.content;
create trigger content_touch before insert or update on app.content
  for each row execute function app.content_touch('updated_at', 'title', 'body', 'meta_title', 'meta_description');

alter table app.gsc_rewrite_queue drop constraint if exists gsc_rewrite_queue_reason_check;
alter table app.gsc_rewrite_queue add constraint gsc_rewrite_queue_reason_check check (reason in ('position', 'low_ctr', 'stale'));

select pg_temp.patch_fn('app.api_gsc_begin(jsonb)'::regprocedure, $o$'inspect_max', v_max, 'rewrite_on', false,$o$,
  $n$'inspect_max', v_max, 'rewrite_on', false,
    'content_dates', coalesce((select jsonb_object_agg(app.content_path(c), to_char(c.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) from app.content c where c.kind in ('post', 'page') and app.content_live(c)), '{}'::jsonb),$n$);

update app.schema_marker set version = 116, applied_at = now();
