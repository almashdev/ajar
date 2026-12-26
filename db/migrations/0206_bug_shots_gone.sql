-- 0206 staff REQ-112: pictures of a bug report that was never sent leave the storage.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzz_bug_shots.sql.
-- They go out ahead of the report. A device keeps a picture for 7 days, so one that no report names after 8 days belongs to nobody.
-- The tick deletes the file first, then its row. The rows themselves live 14 days (upload_claim, 0192).
create function app.api_bug_shots_due(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(x.path), '[]'::jsonb) from (select r.answer #>> '{shot,path}' as path from app.upload_receipt r
   where r.place = 'bug-shot' and r.created_at < now() - interval '8 days' and r.answer #>> '{shot,path}' like 'bug-reports/%'
     and not exists (select from app.bug_report b where b.screenshots @> jsonb_build_array(jsonb_build_object('path', r.answer #>> '{shot,path}')))
   order by r.created_at limit 200) x $$;
create function app.api_bug_shots_gone(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer;
begin
  delete from app.upload_receipt where place = 'bug-shot' and created_at < now() - interval '8 days'
    and answer #>> '{shot,path}' in (select jsonb_array_elements_text(coalesce(p -> 'keys', '[]'::jsonb)));
  get diagnostics n = row_count;
  return jsonb_build_object('removed', n);
end $$;
revoke all on function app.api_bug_shots_due(jsonb), app.api_bug_shots_gone(jsonb) from public, anon, authenticated;
insert into app.api_allow (name) values ('bug_shots_due'), ('bug_shots_gone');

update app.schema_marker set version = 206, applied_at = now();
