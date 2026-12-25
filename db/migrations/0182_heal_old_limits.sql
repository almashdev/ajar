-- 0182 REQ-116: the self-healing step that clears old counts (purge_expired) named a column the table does not have, so it failed each
-- time. It now removes a count when its own window is over: a limit that still counts is never lifted. Kit 0.70.3.
-- Test: db/tests/99_zzzzzzzzzzzzzzzz_heal_old_limits.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.heal_run_action(text, jsonb, app.heal_incident, timestamptz)'::regprocedure,
  $o$where at < p_now - interval '1 day'$o$, $n$where window_start + window_length < p_now$n$);
update app.schema_marker set version = 182, applied_at = now();
