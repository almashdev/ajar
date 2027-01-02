-- 0297_staff_list: staff access follows the hub's list (platform REQ-150). See docs/changes/0297_staff_list.md. Tests: db/tests/50_door_hub.sql.
-- Before, the sessions of a person ended for good: after a new authenticator they stayed locked out. Now an ending has a moment, and a
-- sign-in after it opens the portal. The hub counts "mv" up with every change: a message with a lower one is old and is skipped.
-- locks-ok: the table holds the few people of the team
-- pattern: almash site/db/migrations/0042_staff_list.sql
alter table app.staff add column sessions_from timestamptz;

-- what was ended for good before becomes a moment: who is staff today can sign in again
update app.staff s set sessions_from = r.at from (select substr(sid, 7) as id, max(revoked_at) as at from app.revoked_sessions where sid like 'staff:%' group by 1) r where s.id::text = r.id;
drop trigger revoked_push_gone on app.revoked_sessions;
delete from app.revoked_sessions where sid like 'staff:%';
create trigger staff_sessions_push_gone after update of sessions_from on app.staff for each row when (new.sessions_from is distinct from old.sessions_from) execute function app.push_team_gone();

create or replace function app.api_staff_gate(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with t as (update app.staff set last_active_at = now() where id = app.uuid_of(p, 'staff_id') and (last_active_at is null or last_active_at < now() - interval '1 minute') returning 1)
  select jsonb_build_object(
    'revoked', exists (select 1 from app.revoked_sessions where sid = p ->> 'sid') or coalesce(coalesce((p ->> 'started')::timestamptz, '-infinity') < s.sessions_from, false),
    'active', coalesce(s.active, false), 'role', s.role, 'name', s.name, 'owner', coalesce(s.owner, false), 'touched', (select count(*) from t))
  from (select 1) o left join app.staff s on s.id = app.uuid_of(p, 'staff_id') $$;

-- Ends one hub session (sid), or the sessions of one person: every one, or those from before a moment. Sent again later, it never touches a newer one.
create or replace function app.api_int_revoke(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if nullif(p ->> 'sid', '') is not null then insert into app.revoked_sessions (sid, reason) values (p ->> 'sid', 'hub') on conflict (sid) do nothing; end if;
  update app.staff set sessions_from = greatest(sessions_from, least(coalesce((p ->> 'before')::timestamptz, now()), now())) where id = app.uuid_of(p, 'staff_id');
  return jsonb_build_object('ok', true);
end $$;

create function app.api_int_staff_mv(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('mv', (select mv from app.staff where id = app.uuid_of(p, 'staff_id'))) $$;

create or replace function app.api_int_staff_sync(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := app.uuid_of(p, 'staff_id'); v_mv integer := (p ->> 'mv')::integer; k app.staff; v_email text := lower(nullif(btrim(p ->> 'email'), '')); v_name text := nullif(btrim(p ->> 'name'), '');
  v_role text := case when p ->> 'role' = any (array['admin', 'support', 'trust_safety', 'finance', 'marketing']) then p ->> 'role' end;
  v_functions text[] := coalesce(array(select jsonb_array_elements_text(case jsonb_typeof(p -> 'functions') when 'array' then p -> 'functions' end)), '{}');
  v_on boolean := coalesce(p ->> 'status', 'active') = 'active' and v_role is not null;   -- a role this business does not have opens nothing
begin
  if v_id is null then raise exception 'A staff id is required.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('staff:' || v_id));   -- a first sign-in and a first message at once take turns
  select * into k from app.staff where id = v_id for update;
  if v_mv < k.mv then return jsonb_build_object('ok', true, 'old', true); end if;
  if v_on and v_email is not null then
    insert into app.staff as t (id, email, name, role, functions, mv, active) values (v_id, v_email, coalesce(v_name, v_email), v_role, v_functions, coalesce(v_mv, 1), true)
    on conflict (id) do update set email = excluded.email, name = coalesce(v_name, t.name), role = excluded.role, functions = excluded.functions, mv = coalesce(v_mv, t.mv), active = true;
  elsif k.id is not null then
    update app.staff set active = v_on, role = coalesce(v_role, role), mv = coalesce(v_mv, mv) where id = v_id;
  elsif v_email is not null then
    -- nobody yet: kept as ended, so a sign-in that was under way at that moment opens nothing
    insert into app.staff (id, email, name, role, mv, active) values (v_id, v_email, coalesce(v_name, v_email), coalesce(v_role, 'support'), coalesce(v_mv, 1), false) on conflict do nothing;
  end if;
  if not v_on then
    update app.todo set assignee_staff_id = null where assignee_staff_id = v_id and done_at is null;
    perform app.api_int_revoke(jsonb_build_object('staff_id', v_id));
  end if;
  insert into app.audit_log (actor, action, subject, detail) values ('hub', 'staff_sync', v_id::text, jsonb_build_object('active', v_on, 'mv', v_mv));
  return jsonb_build_object('ok', true);
end $$;

-- A sign-in with an older membership than the one kept here is refused: the hub ended it while the person was signing in.
create or replace function app.api_staff_signin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.staff; v_owner boolean := coalesce((p ->> 'owner')::boolean, false); v_mv integer := coalesce((p ->> 'mv')::integer, 1);
begin
  perform pg_advisory_xact_lock(hashtext('staff:' || app.uuid_of(p, 'sub')));
  select * into s from app.staff where id = app.uuid_of(p, 'sub') for update;
  if s.id is not null and not v_owner and (v_mv < s.mv or (v_mv = s.mv and not s.active)) then raise exception 'You do not have access.' using errcode = '42501'; end if;
  insert into app.staff as t (id, email, name, role, owner, functions, mv, active, last_sign_in_at, last_active_at)
  values (app.uuid_of(p, 'sub'), lower(p ->> 'email'), p ->> 'name', p ->> 'role', v_owner, coalesce(array(select jsonb_array_elements_text(p -> 'functions')), '{}'), v_mv, true, now(), now())
  on conflict (id) do update set email = excluded.email, name = excluded.name, role = excluded.role, owner = excluded.owner, functions = excluded.functions, mv = greatest(t.mv, excluded.mv), active = true, last_sign_in_at = now(), last_active_at = now()
  returning * into s;
  insert into app.audit_log (actor, action, subject, detail) values (s.id::text, 'sign_in', 'sso', jsonb_build_object('sid', p ->> 'sid', 'role', s.role));
  return jsonb_build_object('id', s.id, 'role', s.role, 'name', s.name);
end $$;

insert into app.api_allow (name) values ('int_staff_mv');
revoke all on function app.api_int_staff_mv(jsonb) from public, anon, authenticated;
grant execute on function app.api_int_staff_mv(jsonb) to service_role;

-- two emails of the very same moment: always the same one is the newest in the inbox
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
select pg_temp.patch_fn('app._inbox_raw(text[])'::regprocedure, 'order by m.received_at desc)', 'order by m.received_at desc, m.id desc)');
select pg_temp.patch_fn('app._inbox_raw(text[])'::regprocedure, 'order by s.sent_at desc)', 'order by s.sent_at desc, s.id desc)');

update app.schema_marker set version = 297, applied_at = now();
