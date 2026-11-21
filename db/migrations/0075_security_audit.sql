-- Security audit fixes (docs/handoff/SECURITY_AUDIT.md, item 13): item label codes come from the crypto random source.
-- Written here: no source row covers it.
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

-- 13: listing unit codes (printed labels) used random(), which is not a crypto source. gen_random_uuid() is; bytes 0 to 5,
-- 10 and 11 of a version 4 uuid are fully random, and 256 is a multiple of 32, so every letter is equally likely.
select pg_temp.patch_fn('app.units_sync(uuid)'::regprocedure,
  $o$v_code := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::integer, 1), '') from generate_series(1, 8));$o$,
  $n$v_code := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + get_byte(b, k) % 32, 1), '' order by k) from (select uuid_send(gen_random_uuid()) as b) r, unnest(array[0, 1, 2, 3, 4, 5, 10, 11]) k);$n$);

update app.schema_marker set version = 75, applied_at = now();
