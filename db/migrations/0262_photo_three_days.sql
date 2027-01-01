-- 0262 (almash REQ-149): a shop photo counts as gone only after three different days of 404 or 410, and without any picture only after five days.
-- A shop's website that is broken for a day never loses its photos. A good answer still starts the count again (0260).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.api_source_photo_answer(jsonb)'::regprocedure, 'interval ''6 hours''', 'interval ''20 hours''');
select pg_temp.patch_fn('app.api_source_photo_answer(jsonb)'::regprocedure, 'r.gone >= 2 or (r.gone + r.refused >= 6 and r.first_at < now() - interval ''3 days'')',
  'r.gone >= 3 or (r.gone + r.refused >= 6 and r.first_at < now() - interval ''5 days'')');
update app.schema_marker set version = 262, applied_at = now();
