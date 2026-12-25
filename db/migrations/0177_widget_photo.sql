-- 0177 platform REQ-120: the widget shows the photo of the item. The facts of a rental or request carry the first photo of its
-- listing while that listing is public, so the phone reads it as any visitor does. The Lock Screen and its card never show it.
-- Test: db/tests/99_zzzzzzzzzzzzzz_widget_photo.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
create function app.glance_pic(p_listing uuid) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select f.storage_key from app.listing_photo f join app.listing l on l.id = f.listing_id where l.id = p_listing and l.status = 'published' and f.status = 'ready' order by f.sort, f.created_at limit 1 $$;
revoke all on function app.glance_pic(uuid) from public, anon, authenticated;
select pg_temp.patch_fn('app.glance_facts(text)'::regprocedure, $o$select q.id, q.number, q.status, q.handoff, case$o$, $n$select q.id, q.number, q.status, q.handoff, app.glance_pic(q.listing_id) as pic, case$n$);
select pg_temp.patch_fn('app.glance_facts(text)'::regprocedure, $o$'number', x.number, 'status', x.status)$o$, $n$'number', x.number, 'status', x.status, 'pic', app.glance_pic(x.listing_id))$n$);
select pg_temp.patch_fn('app.glance_facts(text)'::regprocedure, $o$select q.id, q.number, q.status, q.created_at from$o$, $n$select q.id, q.number, q.status, q.created_at, q.listing_id from$n$);
update app.schema_marker set version = 177, applied_at = now();
