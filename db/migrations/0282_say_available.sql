-- 0282 (platform REQ-149): days, items and leads nobody has taken are "available". "Free" beside a price reads as no cost.
-- The words of refusals, To dos and settings; what a function does stays the same. replace keeps each function's grants.
do $$
declare
  f record; d text; n text; v_done integer := 0; x text[];
  v_words text[][] := array[
    ['Those days are not free', 'Those days are not available'],
    ['That time is not free', 'That time is not available'],
    ['Not enough are free on', 'Not enough are available on'],
    [' are free again. The rental', ' are available again. The rental'],
    ['the days are still free', 'the days are still available'],
    ['not free on their dates', 'not available on their dates'],
    ['so this lead is free again', 'so this lead is open again']];
begin
  for f in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'app' and p.prokind = 'f' order by p.proname loop
    d := pg_get_functiondef(f.oid); n := d;
    foreach x slice 1 in array v_words loop n := replace(n, x[1], x[2]); end loop;
    if n <> d then execute n; v_done := v_done + 1; end if;
  end loop;
  if v_done < 10 then raise exception 'only % of the 10 functions were found', v_done; end if;
end $$;
update app.setting set label = replace(replace(label, 'the days are free', 'the days are available'), 'it is free again', 'it is open again') where label ~ 'the days are free|it is free again';
update app.schema_marker set version = 282, applied_at = now();
