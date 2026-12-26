-- 0242 A text the hub keeps back (at night, after STOP, or too late) is dropped, not failed (REQ-136). It was tried five times and
-- then the customer read "We could not text you. Check the number on your profile", while the number was right.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.api_text_result(jsonb)'::regprocedure, $o$when 'failed' then 'failed' else$o$, $n$when 'failed' then 'failed' when 'held' then 'dropped' else$n$);

update app.schema_marker set version = 242, applied_at = now();
