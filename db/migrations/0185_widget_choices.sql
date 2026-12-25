-- 0185 platform REQ-120: the widget can show what is out now or what is coming up. The facts carried the six next rentals only, so a
-- business with more could read "Nothing is out" while something is. They carry the next 60 now.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzz_widget_choices.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.glance_facts(text)'::regprocedure, 'order by due, q.number limit 6)', 'order by due, q.number limit 60)');
update app.schema_marker set version = 185, applied_at = now();
