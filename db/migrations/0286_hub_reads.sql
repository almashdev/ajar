-- 0286_hub_reads: pages the hub could not show yet are on its list (platform REQ-038). See docs/changes/.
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

-- every read still runs through the door as the person who asks: their role decides, as on the page itself
insert into app.hub_door_allow (call, name, area, label, path) values
  ('admin_read', 'audit', 'running', 'Audit log', '/admin/audit'),
  ('admin_read', 'site_health', 'running', 'Site health', '/admin/health'),
  ('staff_read', 'checkin_queue', 'work', 'Check-in visits', '/staff/checkins'),
  ('staff_read', 'data_checks', 'work', 'Data checks', '/staff/data-checks'),
  ('staff_read', 'listings', 'content', 'Listings', '/staff/listings'),
  ('staff_read', 'search_console', 'content', 'Search Console', '/staff/search-console')
on conflict do nothing;

-- the queue page shows who, where and when. The notes, photos and checklist of a visit stay on the visit's own page,
-- so the list no longer carries them (neither to the page nor to the hub).
select pg_temp.patch_fn('app.d_checkin_queue(jsonb)'::regprocedure, $o$jsonb_agg(v || jsonb_build_object($o$,
  $n$jsonb_agg((v - array['notes', 'photos', 'checklist', 'picked_by', 'done_by', 'closed_reason']) || jsonb_build_object($n$);

-- the shared phone number, only where nobody typed one yet: Call us and Text us show from now on
update app.setting set value = '"+16475753377"' where key = 'shared_line_e164' and coalesce(value #>> '{}', '') = '';
update app.owner_step set done_at = now() where code = 'shared_line' and done_at is null;

update app.schema_marker set version = 286, applied_at = now();
