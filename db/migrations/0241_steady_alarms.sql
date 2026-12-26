-- 0241 A burst of broken requests never brings an old build back; mail that is tried again counts as waiting (platform REQ-112)
-- docs/changes/0241_steady_alarms.md
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzz_steady_alarms.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
-- after a release, errors bring the build before back only when they go on for three minutes or more. On Dec 26 one visitor's 27
-- broken requests in two minutes did it (kit 0.108.2, sql/self-heal.sql.tmpl)
select pg_temp.patch_fn('app.heal_signals(timestamptz)'::regprocedure, $o$count(*) filter (where x.at < $1 and x.at >= $1 - interval '1 hour') n_before$o$,
  $n$count(*) filter (where x.at < $1 and x.at >= $1 - interval '1 hour') n_before,
                       count(distinct date_trunc('minute', x.at)) filter (where x.at >= $1) n_minutes$n$);
select pg_temp.patch_fn('app.heal_signals(timestamptz)'::regprocedure, $o$n_after > 3 * n_before$o$, $n$n_after > 3 * n_before and n_minutes >= 3$n$);
-- each try moves the next one later, so such a mail never looked late
select pg_temp.patch_fn('app.api_tick_health(jsonb)'::regprocedure, $o$or last_error = 'held: no_provider') having$o$, $n$or last_error = 'held: no_provider' or attempts > 0) having$n$);
-- the alert in the portal and on the phone says it; an email about it would only join the line and arrive late
select pg_temp.patch_fn('app.api_tick_health(jsonb)'::regprocedure, $o$      v_notices := v_notices || jsonb_build_object('code', 'staff_site_health',$o$, $n$      continue when r.code like 'email%';
      v_notices := v_notices || jsonb_build_object('code', 'staff_site_health',$n$);
select pg_temp.patch_fn('app.api_tick_health(jsonb)'::regprocedure, $o$    v_notices := v_notices || jsonb_build_object('code', 'staff_site_recovered',$o$, $n$    continue when r.code like 'email%';
    v_notices := v_notices || jsonb_build_object('code', 'staff_site_recovered',$n$);
update app.schema_marker set version = 241, applied_at = now();
