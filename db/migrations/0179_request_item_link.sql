-- 0179 REQ-116: the staff page of a request linked the item also when its listing is not on the site (paused, archived), and the
-- link opened "not found". The address is given only while the listing is public; else the page shows the title alone.
-- Test: db/tests/99_zzzzzzzzzzzzzzz_request_item_link.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.request_staff_json(app.rent_request)'::regprocedure, $o$'slug', l.slug,$o$, $n$'slug', case when l.status = 'published' then l.slug end,$n$);
update app.schema_marker set version = 179, applied_at = now();
