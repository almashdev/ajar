-- 0182 REQ-116: the self-healing step that clears old counts (purge_expired) named a column the table does not have, so it failed each
-- time. It now removes a count when its own window is over: a limit that still counts is never lifted. Kit 0.70.3.
-- To dos about bug reports, crashes, self-healing and AI spend show to Admins and to the person they are given to. Kit 0.70.4.
-- Test: db/tests/99_zzzzzzzzzzzzzzzz_heal_old_limits.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.heal_run_action(text, jsonb, app.heal_incident, timestamptz)'::regprocedure,
  $o$where at < p_now - interval '1 day'$o$, $n$where window_start + window_length < p_now$n$);

-- To dos only an Admin can act on (kit 0.70.4). After alerts.sql.tmpl and after the business has given app.todo its own
-- role and person columns. The kit writes To dos about bug reports, crashes, self-healing, AI spend and the social plan
-- without a role: a list that shows a To do without a role to everyone then showed them to every staff member, with
-- links that answer "not found". Here they get the role admin. A business that names a role itself keeps it.
-- Every list and count of To dos for staff adds: and app.todo_seen(role, <person column>).
-- app.staff: id uuid, role text, owner boolean, active boolean.
create function app.todo_admin_role() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  new.role := 'admin';
  return new;
end $$;
revoke all on function app.todo_admin_role() from public, anon, authenticated, service_role;
create trigger todo_admin_role before insert on app.todo for each row
  when (new.role is null and split_part(new.source, ':', 1) in ('bug', 'crash', 'heal', 'heal_breaker', 'ai_spend_alert', 'ai_spend_stop', 'social'))
  execute function app.todo_admin_role();
update app.todo set role = 'admin'
  where role is null and split_part(source, ':', 1) in ('bug', 'crash', 'heal', 'heal_breaker', 'ai_spend_alert', 'ai_spend_stop', 'social');

-- An Admin To do shows to Admins and to the person one of them gave it to. With no signed-in person it stays hidden.
create function app.todo_seen(p_role text, p_person uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select p_role is distinct from 'admin' or exists (select 1 from app.staff s
    where s.id = nullif(current_setting('app.staff_id', true), '')::uuid and s.active and (s.role = 'admin' or s.owner or s.id = p_person)) $$;
revoke all on function app.todo_seen(text, uuid) from public, anon, authenticated;
grant execute on function app.todo_seen(text, uuid) to service_role;
select pg_temp.patch_fn('app.d_todos(jsonb)'::regprocedure, $o$from app.todo where done_at is null$o$, $n$from app.todo where app.todo_seen(role, assignee_staff_id) and done_at is null$n$);
update app.schema_marker set version = 182, applied_at = now();
