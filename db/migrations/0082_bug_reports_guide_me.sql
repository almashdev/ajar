-- 0082 Report a bug and Guide me (kit sql/bug-report.sql.tmpl and sql/guide-me.sql.tmpl as they are; reference platform
-- release 37 (2340) and release 50 (3900, 3950, 4100)), as the Almash site has them (site 0019).
-- docs/changes/0082_bug_reports_guide_me.md. Changed for EJAR: pictures in kit storage (bug-reports/<id>/, private,
-- served by /api/bug-report after the database says the reader may see the report); members are person kind 'member'
-- (one account rents and lists); every new report is listed in the hub's Admin inbox (app.internal_approvals: kind
-- bug_report, approve = triaged, decline = won't fix); the inbox links to /staff/bug-reports.

-- Report a bug (kit bug-report; reference platform release 37, 2340, and r50 3900). After platform.sql.tmpl and
-- alerts.sql.tmpl (app.todo). A staff member or an Admin sends what happened (30 characters at least), what they
-- expected, the steps, how bad it is, the page (a path, never a query string), the browser's facts and its last 50
-- errors and failed calls (redacted in the browser and again on the server: kit bug-report/server.ts), and up to six
-- pictures (kit storage, private, bug-reports/<id>/). Staff read their own; an Admin reads and triages every one.
-- "Blocks my work" makes an urgent Admin To do at once. Every open report is also listed in the Almash hub's Admin inbox
-- (app.bug_report_approvals(), unioned into app.internal_approvals() by the business): approve marks it triaged,
-- decline (with the reason) marks it won't fix. Nothing is ever posted anywhere else.
-- Placeholders (as learn.sql.tmpl):
--   app.staff   the staff table, with id uuid, name text and role text
--   s.active  a condition on alias s: the staff member may sign in
--   (s.owner or s.role = 'admin')   a condition on alias s: an administrator

create table app.bug_report (
  id                uuid primary key default gen_random_uuid(),
  number            bigint generated always as identity unique,
  reporter_id       uuid not null references app.staff (id) on delete cascade,
  portal            text not null default 'staff' check (portal ~ '^[a-z][a-z_-]{1,19}$'),
  happened          text not null check (char_length(btrim(happened)) between 30 and 4000),
  expected          text check (char_length(expected) <= 2000),
  steps             text check (char_length(steps) <= 4000),
  severity          text not null check (severity in ('blocks_work', 'annoying', 'cosmetic')),
  page_path         text not null check (char_length(page_path) between 1 and 500 and page_path !~ '[?#]'),
  context           jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object' and pg_column_size(context) <= 16384),
  client_logs       jsonb not null default '[]'::jsonb check (jsonb_typeof(client_logs) = 'array' and jsonb_array_length(client_logs) <= 50 and pg_column_size(client_logs) <= 65536),
  screenshots       jsonb not null default '[]'::jsonb check (jsonb_typeof(screenshots) = 'array' and jsonb_array_length(screenshots) <= 6),
  status            text not null default 'new' check (status in ('new', 'triaged', 'fixed', 'wont_fix')),
  admin_notes       text check (char_length(admin_notes) <= 8000),
  fixed_in          text check (char_length(fixed_in) <= 40),
  status_changed_at timestamptz,
  status_changed_by uuid references app.staff (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index bug_report_status_idx on app.bug_report (status, created_at desc);
create index bug_report_reporter_idx on app.bug_report (reporter_id, created_at desc);
create index bug_report_changed_by_idx on app.bug_report (status_changed_by);
alter table app.bug_report enable row level security;
revoke all on app.bug_report from public, anon, authenticated;
grant select on app.bug_report to service_role;

create function app.bug_report_staff(p_by uuid) returns table (ok boolean, admin boolean, name text)
language sql stable security definer set search_path = app, pg_temp as $$
  select true, coalesce((s.owner or s.role = 'admin'), false), s.name::text from app.staff s where s.id = p_by and s.active
$$;

create function app.bug_report_row(b app.bug_report, p_full boolean) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', b.id, 'number', 'BR-' || b.number, 'status', b.status, 'severity', b.severity, 'portal', b.portal, 'page_path', b.page_path,
      'happened', case when p_full then b.happened else left(b.happened, 200) end, 'created_at', b.created_at, 'updated_at', b.updated_at,
      'fixed_in', b.fixed_in, 'status_changed_at', b.status_changed_at, 'screenshot_count', jsonb_array_length(b.screenshots),
      'reporter', (select jsonb_build_object('id', s.id, 'name', s.name) from app.staff s where s.id = b.reporter_id))
    || case when p_full then jsonb_build_object('expected', b.expected, 'steps', b.steps, 'context', b.context, 'client_logs', b.client_logs,
           'screenshots', b.screenshots, 'admin_notes', b.admin_notes) else '{}'::jsonb end
$$;

-- p: id (one report: its reporter or an Admin), or a list: an Admin sees every report (status, since, mine), anyone else their own
create function app.bug_reports_read(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare
  b app.bug_report; w record;
  v_status text := nullif(p ->> 'status', '');
  v_since timestamptz := nullif(p ->> 'since', '')::timestamptz;
  v_mine boolean;
begin
  select * into w from app.bug_report_staff(p_by);
  if not coalesce(w.ok, false) then raise exception 'Bug reports are for staff' using errcode = '42501'; end if;
  v_mine := coalesce((p ->> 'mine')::boolean, false) or not w.admin;
  if v_status is not null and v_status not in ('new', 'triaged', 'fixed', 'wont_fix', 'open') then raise exception 'status: new, triaged, fixed, wont_fix or open' using errcode = '22023'; end if;
  if nullif(p ->> 'id', '') is not null then
    select * into b from app.bug_report where id::text = p ->> 'id' or 'BR-' || number = upper(btrim(p ->> 'id'));
    if b.id is null or (not w.admin and b.reporter_id <> p_by) then raise exception 'No such bug report' using errcode = 'P0002'; end if;
    return app.bug_report_row(b, true);
  end if;
  return jsonb_build_object('reports', coalesce((select jsonb_agg(app.bug_report_row(q.r, false) order by (q.r).created_at desc)
      from (select x as r from app.bug_report x
             where (not v_mine or x.reporter_id = p_by)
               and (v_status is null or (v_status = 'open' and x.status in ('new', 'triaged')) or x.status = v_status)
               and (v_since is null or x.created_at >= v_since)
             order by x.created_at desc limit least(greatest(coalesce((p ->> 'limit')::int, 100), 1), 200)) q), '[]'::jsonb),
    'counts', (select jsonb_build_object('new', count(*) filter (where status = 'new'), 'triaged', count(*) filter (where status = 'triaged'),
                 'fixed', count(*) filter (where status = 'fixed'), 'wont_fix', count(*) filter (where status = 'wont_fix'))
                 from app.bug_report x where not v_mine or x.reporter_id = p_by));
end $$;

-- p: id (made by the server, which stored the pictures under bug-reports/<id>/), happened, expected, steps, severity,
-- page_path, portal, context, client_logs, screenshots [{path, mime, bytes, kind}]
create function app.bug_report_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  b app.bug_report; w record;
  v_id uuid := coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid());
  v_shots jsonb := coalesce(p -> 'screenshots', '[]'::jsonb);
  v_logs jsonb := coalesce(p -> 'client_logs', '[]'::jsonb);
  v_sev text := coalesce(p ->> 'severity', '');
  s jsonb;
begin
  select * into w from app.bug_report_staff(p_by);
  if not coalesce(w.ok, false) then raise exception 'Bug reports are for staff' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p ->> 'happened', ''))) < 30 then raise exception 'Describe what happened in at least 30 characters' using errcode = '22023'; end if;
  if v_sev not in ('blocks_work', 'annoying', 'cosmetic') then raise exception 'Choose how bad it is: blocks work, annoying or cosmetic' using errcode = '22023'; end if;
  if jsonb_typeof(v_shots) <> 'array' or jsonb_typeof(v_logs) <> 'array' then raise exception 'screenshots and client_logs are lists' using errcode = '22023'; end if;
  for s in select * from jsonb_array_elements(v_shots) loop
    if coalesce(s ->> 'path', '') !~ ('^bug-reports/' || v_id || '/[0-9a-f-]{36}\.(png|jpg|webp)$') then raise exception 'A picture is not in this report''s folder' using errcode = '22023'; end if;
    if coalesce(s ->> 'mime', '') not in ('image/png', 'image/jpeg', 'image/webp') or coalesce((s ->> 'bytes')::bigint, 0) not between 1 and 5 * 1024 * 1024 then
      raise exception 'Pictures are PNG, JPEG or WebP images under 5 MB' using errcode = '22023';
    end if;
  end loop;
  -- at most 20 a day each: a loop in a browser cannot flood the Admins
  if (select count(*) from app.bug_report where reporter_id = p_by and created_at > now() - interval '1 day') >= 20 then
    raise exception 'That is 20 bug reports today: an Admin will look at them first' using errcode = '54000';
  end if;
  insert into app.bug_report (id, reporter_id, portal, happened, expected, steps, severity, page_path, context, client_logs, screenshots)
  values (v_id, p_by, case when coalesce(p ->> 'portal', '') ~ '^[a-z][a-z_-]{1,19}$' then p ->> 'portal' else 'staff' end,
          btrim(p ->> 'happened'), nullif(left(btrim(coalesce(p ->> 'expected', '')), 2000), ''), nullif(left(btrim(coalesce(p ->> 'steps', '')), 4000), ''), v_sev,
          coalesce(nullif(left(split_part(split_part(coalesce(p ->> 'page_path', ''), '?', 1), '#', 1), 500), ''), '/'),
          (case when jsonb_typeof(p -> 'context') = 'object' then p -> 'context' else '{}'::jsonb end) || jsonb_build_object('role', (select s2.role from app.staff s2 where s2.id = p_by)),
          (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select x from jsonb_array_elements(v_logs) x limit 50) q), v_shots)
  returning * into b;
  if b.severity = 'blocks_work' then
    insert into app.todo (title, due, priority, source)
    values (left(format('Bug BR-%s blocks %s''s work: %s', b.number, coalesce(w.name, 'a staff member'), b.happened), 200), current_date, 1, 'bug:' || b.id::text);
  end if;
  return jsonb_build_object('id', b.id, 'number', 'BR-' || b.number);
end $$;

-- An Admin triages: p {id, status?, note?, fixed_in?}
create function app.bug_report_update(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.bug_report; w record; v_status text := nullif(p ->> 'status', '');
begin
  select * into w from app.bug_report_staff(p_by);
  if not coalesce(w.admin, false) then raise exception 'Only an Admin triages bug reports' using errcode = '42501'; end if;
  if v_status is not null and v_status not in ('new', 'triaged', 'fixed', 'wont_fix') then raise exception 'status: new, triaged, fixed or wont_fix' using errcode = '22023'; end if;
  select * into b from app.bug_report where id::text = p ->> 'id' or 'BR-' || number = upper(btrim(coalesce(p ->> 'id', ''))) for update;
  if b.id is null then raise exception 'No such bug report' using errcode = 'P0002'; end if;
  update app.bug_report set
    status = coalesce(v_status, status),
    admin_notes = case when p ? 'note' then nullif(left(btrim(coalesce(p ->> 'note', '')), 8000), '') else admin_notes end,
    fixed_in = case when p ? 'fixed_in' then nullif(left(btrim(coalesce(p ->> 'fixed_in', '')), 40), '') else fixed_in end,
    status_changed_at = case when v_status is distinct from null and v_status <> b.status then now() else status_changed_at end,
    status_changed_by = case when v_status is distinct from null and v_status <> b.status then p_by else status_changed_by end,
    updated_at = now()
  where id = b.id returning * into b;
  -- a report that is no longer new or triaged closes its urgent To do
  if b.status in ('fixed', 'wont_fix') then update app.todo set done_at = now() where source = 'bug:' || b.id::text and done_at is null; end if;
  return app.bug_report_row(b, true);
end $$;

-- The hub's Admin inbox (kit internal/bridge.ts APPROVAL shape, kind bug_report): every report still new.
create function app.bug_report_approvals() returns setof jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', 'bug_report:' || b.id, 'kind', 'bug_report', 'title', left(format('Bug BR-%s (%s): %s', b.number, replace(b.severity, '_', ' '), b.happened), 140),
      'detail', b.page_path, 'money', false, 'decide', 'hub', 'role', 'admin', 'requested_by', (select s.name from app.staff s where s.id = b.reporter_id),
      'url', '/staff/bug-reports?id=' || b.id, 'raised_at', b.created_at)
    from app.bug_report b where b.status = 'new' order by b.created_at desc limit 200
$$;
-- approve: triaged; decline (reason): won't fix, the reason kept in the notes
create function app.bug_report_decide(p_by uuid, p_id uuid, p_approve boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  return app.bug_report_update(p_by, jsonb_build_object('id', p_id, 'status', case when p_approve then 'triaged' else 'wont_fix' end)
    || case when p_reason is not null then jsonb_build_object('note', p_reason) else '{}'::jsonb end);
end $$;

do $$ declare f text; begin
  foreach f in array array['app.bug_report_staff(uuid)', 'app.bug_report_row(app.bug_report, boolean)', 'app.bug_reports_read(uuid, jsonb)', 'app.bug_report_create(uuid, jsonb)',
                           'app.bug_report_update(uuid, jsonb)', 'app.bug_report_approvals()', 'app.bug_report_decide(uuid, uuid, boolean, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Guide me (kit guide-me; reference platform release 50, 3950 and 4100): an optional coach that walks a person through a
-- real workflow while they do it. What it keeps on the server:
--   app.guide_me_pref  one row a person: keep Guide me on (off by default);
--   app.guide_me_run   one row a run: who, which workflow, the portal, the steps, the step reached, the steps skipped,
--                      how it ended (active, completed, exited). No page content.
-- A person is (kind, id): staff (the staff table) or any portal's people (customer, owner, lister, investor, partner,
-- ...), checked by the business's own route before it calls here (the signed-in person, never an id from the browser).
-- The public site keeps nothing. Functions (the server role alone runs them, through the business's /api/guide-me):
--   app.guide_me_state(kind, id)     the preference and the run to resume (active, last 7 days)
--   app.guide_me_do(kind, id, p)     op pref | start | step | end; 400 writes a person a day
--   app.guide_me_report(p_by)        an Admin: per staff member and per person kind, and the drop-off step per workflow (30 days)
-- Placeholders (as learn.sql.tmpl): app.staff, s.active, (s.owner or s.role = 'admin').

create table app.guide_me_pref (
  person_kind text not null check (person_kind ~ '^[a-z][a-z_]{1,19}$'),
  person_id   uuid not null,
  keep_on     boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (person_kind, person_id)
);
create table app.guide_me_run (
  id           uuid primary key default gen_random_uuid(),
  person_kind  text not null check (person_kind ~ '^[a-z][a-z_]{1,19}$'),
  person_id    uuid not null,
  flow         text not null check (flow ~ '^[a-z0-9-]{2,60}$'),
  portal       text not null check (portal ~ '^[a-z][a-z_-]{1,19}$'),
  steps_total  int not null check (steps_total between 1 and 60),
  step_index   int not null default 0 check (step_index >= 0 and step_index <= steps_total),
  step_id      text check (step_id is null or step_id ~ '^[a-z0-9-]{1,60}$'),
  skipped      text[] not null default '{}' check (cardinality(skipped) <= 60),
  status       text not null default 'active' check (status in ('active', 'completed', 'exited')),
  started_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  finished_at  timestamptz,
  check ((status = 'active') = (finished_at is null))
);
create index guide_me_run_person_idx on app.guide_me_run (person_kind, person_id, updated_at desc);
create index guide_me_run_started_idx on app.guide_me_run (started_at desc);
alter table app.guide_me_pref enable row level security;
alter table app.guide_me_run enable row level security;
revoke all on app.guide_me_pref, app.guide_me_run from public, anon, authenticated;
grant select on app.guide_me_pref, app.guide_me_run to service_role;

create function app.guide_me_state(p_kind text, p_id uuid) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'on', coalesce((select keep_on from app.guide_me_pref where person_kind = p_kind and person_id = p_id), false),
    'run', (select jsonb_build_object('id', r.id, 'flow', r.flow, 'portal', r.portal, 'index', r.step_index, 'step', r.step_id, 'skipped', to_jsonb(r.skipped), 'started_at', r.started_at)
              from app.guide_me_run r where r.person_kind = p_kind and r.person_id = p_id and r.status = 'active' and r.updated_at > now() - interval '7 days'
             order by r.updated_at desc limit 1))
$$;

create function app.guide_me_do(p_kind text, p_id uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = app, pg_temp as $$
declare
  v_op text := coalesce(p ->> 'op', '');
  v_run app.guide_me_run;
  v_index int := nullif(p ->> 'index', '')::int;
  v_step text := nullif(left(coalesce(p ->> 'step', ''), 60), '');
  v_skipped text[] := coalesce((select array_agg(left(x, 60)) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'skipped') = 'array' then p -> 'skipped' else '[]'::jsonb end) x), '{}');
begin
  if p_id is null or coalesce(p_kind, '') !~ '^[a-z][a-z_]{1,19}$' then raise exception 'Guide me needs the signed-in person' using errcode = '42501'; end if;
  if v_op not in ('pref', 'start', 'step', 'end') then raise exception 'Unknown Guide me operation' using errcode = '22023'; end if;
  if v_op = 'end' and coalesce(p ->> 'status', '') not in ('completed', 'exited') then raise exception 'Not a way to end a run' using errcode = '22023'; end if;
  if (select count(*) from app.guide_me_run where person_kind = p_kind and person_id = p_id and updated_at > now() - interval '1 day') >= 400 then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
  if v_op = 'pref' then
    insert into app.guide_me_pref (person_kind, person_id, keep_on) values (p_kind, p_id, coalesce((p ->> 'on')::boolean, false))
    on conflict (person_kind, person_id) do update set keep_on = excluded.keep_on, updated_at = now() where app.guide_me_pref.keep_on is distinct from excluded.keep_on;
    return jsonb_build_object('ok', true, 'on', coalesce((p ->> 'on')::boolean, false));
  end if;
  if v_op = 'start' then
    update app.guide_me_run set status = 'exited', finished_at = now(), updated_at = now() where person_kind = p_kind and person_id = p_id and status = 'active';
    insert into app.guide_me_run (person_kind, person_id, flow, portal, steps_total, step_index, step_id)
    values (p_kind, p_id, p ->> 'flow', p ->> 'portal', (p ->> 'total')::int, 0, v_step) returning * into v_run;
    return jsonb_build_object('ok', true, 'id', v_run.id);
  end if;
  select * into v_run from app.guide_me_run where id::text = coalesce(p ->> 'run', '') and person_kind = p_kind and person_id = p_id;
  if v_run.id is null then return jsonb_build_object('ok', false, 'reason', 'no_run'); end if;
  if v_run.status <> 'active' then return jsonb_build_object('ok', true, 'id', v_run.id, 'status', v_run.status); end if;
  if v_op = 'step' then
    update app.guide_me_run set step_index = least(greatest(coalesce(v_index, step_index), 0), steps_total), step_id = coalesce(v_step, step_id), skipped = v_skipped, updated_at = now()
     where id = v_run.id;
    return jsonb_build_object('ok', true, 'id', v_run.id);
  end if;
  update app.guide_me_run set status = p ->> 'status', finished_at = now(), skipped = v_skipped, updated_at = now(),
         step_index = case when p ->> 'status' = 'completed' then steps_total else least(greatest(coalesce(v_index, step_index), 0), steps_total) end,
         step_id = coalesce(v_step, step_id)
   where id = v_run.id;
  return jsonb_build_object('ok', true, 'id', v_run.id, 'status', p ->> 'status');
exception when check_violation or not_null_violation or invalid_text_representation then
  raise exception 'Not a Guide me event' using errcode = '22023';
end $$;

-- An Admin: the last 30 days, per staff member (started, completed, exited, open, last), per person kind, and per
-- workflow (started, completed, the step people stop at most)
create function app.guide_me_report(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff s where s.id = p_by and s.active and (s.owner or s.role = 'admin')) then
    raise exception 'Only an Admin sees the Guide me report' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'staff', coalesce((select jsonb_agg(x order by x ->> 'name') from (
      select jsonb_build_object('id', s.id, 'name', s.name, 'on', coalesce(pf.keep_on, false),
        'started', count(r.id), 'completed', count(r.id) filter (where r.status = 'completed'), 'exited', count(r.id) filter (where r.status = 'exited'),
        'active', count(r.id) filter (where r.status = 'active'), 'last', max(r.started_at),
        'flows', coalesce(jsonb_agg(distinct r.flow) filter (where r.status = 'completed'), '[]'::jsonb)) x
        from app.staff s join app.guide_me_run r on r.person_kind = 'staff' and r.person_id = s.id and r.started_at > now() - interval '30 days'
        left join app.guide_me_pref pf on pf.person_kind = 'staff' and pf.person_id = s.id
       group by s.id, s.name, pf.keep_on) q), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('kind', k.person_kind, 'people', k.people, 'started', k.started, 'completed', k.completed) order by k.person_kind)
        from (select person_kind, count(distinct person_id) people, count(*) started, count(*) filter (where status = 'completed') completed
                from app.guide_me_run where person_kind <> 'staff' and started_at > now() - interval '30 days' group by person_kind) k), '[]'::jsonb),
    'flows', coalesce((select jsonb_agg(x order by x ->> 'flow') from (
      select jsonb_build_object('flow', r.flow, 'started', count(*), 'completed', count(*) filter (where r.status = 'completed'),
        'drop_off', (select jsonb_build_object('step', d.step_id, 'n', count(*)) from app.guide_me_run d
                      where d.flow = r.flow and d.status <> 'completed' and d.started_at > now() - interval '30 days' and d.step_id is not null
                        and (d.status = 'exited' or d.updated_at < now() - interval '1 day')
                      group by d.step_id order by count(*) desc, d.step_id limit 1)) x
        from app.guide_me_run r where r.started_at > now() - interval '30 days' group by r.flow) q), '[]'::jsonb));
end $$;

do $$ declare f text; begin
  foreach f in array array['app.guide_me_state(text, uuid)', 'app.guide_me_do(text, uuid, jsonb)', 'app.guide_me_report(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- The hub's Admin inbox: new bug reports, decided there (approve = triaged, decline = won't fix).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.internal_approvals()'::regprocedure,
  $old$    limit 200) q(x)$old$,
  $new$    union all
    select x from app.bug_report_approvals() x
    limit 200) q(x)$new$);
select pg_temp.patch_fn('app.internal_approval_decide(uuid, text, boolean, text, text)'::regprocedure,
  $old$    else raise exception 'That item was not found.' using errcode = 'P0001';$old$,
  $new$    when 'bug_report' then perform app.bug_report_decide(p_staff, v_ref, p_approve, p_reason);
    else raise exception 'That item was not found.' using errcode = 'P0001';$new$);

update app.schema_marker set version = 82, applied_at = now();
