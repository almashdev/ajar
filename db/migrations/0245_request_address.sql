-- 0245 REQ-052: the page of a rental business's item is /request/<id>. It was /ask/<id>, which the site still redirects.
-- docs/changes/0245_request_address.md
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzz_long_looks.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.api_feed(jsonb)'::regprocedure, $x$'url', '/ask/' || i.id$x$, $x$'url', '/request/' || i.id$x$);
-- leads kept before today carry the old path
select pg_temp.patch_fn('app.biz_about(text)'::regprocedure, $x$p.path = '/ask/' || i.id::text$x$, $x$p.path in ('/request/' || i.id::text, '/ask/' || i.id::text)$x$);

update app.schema_marker set version = 0245, applied_at = now();
