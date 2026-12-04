-- 0088 Site errors, self-healing and the Admin's quiet inbox (kit 0.2.0 sql/site-errors.sql.tmpl, sql/self-heal.sql.tmpl and
-- sql/admin-email-quiet.sql.tmpl as they are). docs/changes/0088_r5_self_heal.md.
-- ported from carmacars 4701_r50_site_errors, 4800_r50_self_heal, 4801_r50_self_heal_guides, 5051_r50_admin_email_quiet, 5052_r50_crash_todo_groups, 5063_r50_admin_now_cap
-- Changed for Ajar: the scheduled jobs are the minute tick's (the tick reports each result and runs again what a fix asks
-- for), server fixes go to the Almash heal agent (almash heal), the site reaches the new functions only through its own
-- entries (app.api for the tick, app.door for the Admin), the outbox keeps the email's code as its template, and the card
-- jobs (extensions, instalments, plans) count as money.

-- ==================================================================== kit sql/site-errors.sql.tmpl
-- Site errors and crash To dos (kit 0.2.0; reference platform release 50, 4701 and 5052). After platform.sql.tmpl and
-- alerts.sql.tmpl. The server's own request errors (Next's onRequestError, kit client-error/server.ts) and the real
-- crashes in the browser (kit clientErrorKind 'crash') are kept here 30 days, at most 300 an hour. A crash or a server
-- error adds to the open To do of its error signature (app.crash_group: reports, the first 10 pages, first and last
-- seen) instead of one To do per page and day; the To do stays at priority 2, so it never emails an Admin. An open one
-- with no new report for 24 hours closes by itself (app.crash_todos_sweep, the minute tick, hourly). Self-healing
-- (self-heal.sql.tmpl) reads the spikes from app.site_error.
-- The business keeps its own browser error table for noise (network, stale build, translation): this one is only for
-- the errors a person must look at.

create table app.site_error (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  kind       text not null check (kind in ('crash', 'server')),
  path       text not null check (char_length(path) between 1 and 300),
  message    text not null check (char_length(message) between 1 and 500),
  digest     text check (digest is null or char_length(digest) <= 100),
  signature  text not null
);
create index site_error_at on app.site_error (at desc);

create table app.crash_group (
  todo_id    uuid primary key references app.todo (id) on delete cascade,
  signature  text not null,
  message    text not null,
  reports    integer not null default 0 check (reports >= 0),
  pages      text[] not null default '{}',
  first_at   timestamptz not null default now(),
  last_at    timestamptz not null default now()
);
create index crash_group_signature on app.crash_group (signature);
create index crash_group_last on app.crash_group (last_at);

do $$
declare t text;
begin
  foreach t in array array['site_error', 'crash_group'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to service_role', t);
  end loop;
end $$;

-- an error's message with addresses, page paths and numbers taken out (an error code like #441 kept): the same error on
-- every page is one signature
create function app.error_signature(p_message text) returns text
language sql immutable set search_path = app, pg_temp as $$
  select left(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(p_message, ''),
           'https?://\S+', '<url>', 'g'),
           '(^|[\s(''"`])/[^\s)''"`]*', '\1<path>', 'g'),
           '(?<![#\d])\d+', 'N', 'g'),
           '\s+', ' ', 'g')), 300)
$$;

-- the To do's title from its group
create function app.crash_todo_write(p_todo uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare g app.crash_group;
begin
  select * into g from app.crash_group where todo_id = p_todo;
  if g.todo_id is null then return; end if;
  update app.todo set title = left('Website crash' || case when g.reports > 1 then format(' (%s times on %s %s)', g.reports, cardinality(g.pages),
                                    case when cardinality(g.pages) = 1 then 'page' else 'pages' end) else '' end || ': ' || g.message, 200)
   where id = p_todo;
end $$;

-- p: kind (crash or server), path, message, digest. Answers ok, limited or skipped.
create function app.site_error_log(p jsonb) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_kind text := case when p ->> 'kind' in ('crash', 'server') then p ->> 'kind' end;
  v_msg  text := left(coalesce(nullif(btrim(p ->> 'message'), ''), 'Unknown error'), 500);
  v_path text := left(coalesce(nullif(split_part(split_part(btrim(coalesce(p ->> 'path', '')), '?', 1), '#', 1), ''), '/'), 300);
  v_sig  text := app.error_signature(v_msg);
  v_todo uuid;
begin
  if v_kind is null then return 'skipped'; end if;
  -- a flood (a loop in one browser, a bot) is cut at 300 an hour
  if (select count(*) from app.site_error where at > now() - interval '1 hour') >= 300 then return 'limited'; end if;
  delete from app.site_error where at < now() - interval '30 days';
  insert into app.site_error (kind, path, message, digest, signature) values (v_kind, v_path, v_msg, left(p ->> 'digest', 100), v_sig);
  select g.todo_id into v_todo from app.crash_group g join app.todo t on t.id = g.todo_id
   where g.signature = v_sig and t.done_at is null order by g.first_at desc limit 1;
  if v_todo is null then
    insert into app.todo (title, priority, source) values (left('Website crash: ' || v_msg, 200), 2, 'crash:' || md5(v_sig)) returning id into v_todo;
    insert into app.crash_group (todo_id, signature, message) values (v_todo, v_sig, v_msg);
  end if;
  update app.crash_group set reports = reports + 1, last_at = now(), message = v_msg,
         pages = case when v_path = any (pages) or cardinality(pages) >= 10 then pages else pages || v_path end
   where todo_id = v_todo;
  perform app.crash_todo_write(v_todo);
  return 'ok';
end $$;

-- an open crash To do whose error has not come back for 24 hours closes by itself; a later report opens a new one
create function app.crash_todos_sweep(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_n integer;
begin
  update app.todo t set done_at = p_now
    from app.crash_group g
   where g.todo_id = t.id and t.done_at is null and g.last_at < p_now - interval '24 hours';
  get diagnostics v_n = row_count;
  if v_n > 0 then
    insert into app.audit_log (actor, action, subject, detail) values ('system', 'crash_todos_sweep', null, jsonb_build_object('closed', v_n, 'note', 'No new reports for 24 hours'));
  end if;
  return v_n;
end $$;

-- the Admin's view: the error groups of the last days, newest first (no person, no query string)
create function app.site_errors_read(p jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(x order by x ->> 'last_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('signature', e.signature, 'kind', min(e.kind), 'message', (array_agg(e.message order by e.at desc))[1], 'count', count(*),
             'pages', (array_agg(distinct e.path))[1:10], 'first_at', min(e.at), 'last_at', max(e.at)) x
      from app.site_error e
     where e.at > now() - make_interval(hours => least(greatest(coalesce(nullif(p ->> 'hours', '')::integer, 72), 1), 720))
     group by e.signature limit 100) q
$$;

do $$
declare f text;
begin
  foreach f in array array['app.error_signature(text)', 'app.crash_todo_write(uuid)', 'app.site_error_log(jsonb)', 'app.crash_todos_sweep(timestamptz)', 'app.site_errors_read(jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ==================================================================== kit sql/self-heal.sql.tmpl
-- Self-healing (kit 0.2.0; reference platform release 50, 4800 and 4801). The site fixes its own problems: a library of
-- fixes (playbooks), each a signature and one action from a fixed whitelist, matched to the problems the engine sees every
-- minute and run automatically, then checked. What no fix clears is escalated once: one urgent alert to each Admin, one
-- top To do and one bug report with the evidence. Money is never fixed automatically: it is escalated at once.
-- After platform.sql.tmpl, alerts.sql.tmpl and site-errors.sql.tmpl. bug-report.sql.tmpl is optional (the escalation
-- files a bug report when app.bug_report is there).
-- Placeholders (as learn.sql.tmpl):
--   app.staff   the staff table, with id uuid and name text
--   s.active  a condition on alias s: the staff member may sign in
--   (s.owner or s.role = 'admin')   a condition on alias s: an administrator
--
-- Changed for Almash: the scheduled jobs are the minute tick's (kit platform/tick.ts), not pg_cron: the tick reports each
-- job's result (app.heal_tick_report) and runs a job again when a fix asks (app.heal_rerun). Sources: tick (a job whose
-- latest run failed), queue (the email outbox), site_error (spikes in app.site_error), server (the heal agent on the
-- Almash server, infra/bin/almash-heal-agent, and errors right after a deploy), gsc (Google reports server errors).
-- Server actions are queued for the agent (one agent for every business database on the server).

create table app.heal_setting (
  id                         boolean primary key default true check (id),
  enabled                    boolean not null default true,
  error_spike_count          integer not null default 12 check (error_spike_count between 2 and 10000),
  error_window_minutes       integer not null default 15 check (error_window_minutes between 5 and 240),
  max_attempts_per_incident  integer not null default 4 check (max_attempts_per_incident between 1 and 20),
  breaker_failures           integer not null default 4 check (breaker_failures between 2 and 50),
  rollback_window_minutes    integer not null default 30 check (rollback_window_minutes between 5 and 240),
  agent_answer_minutes       integer not null default 10 check (agent_answer_minutes between 2 and 120),
  max_new_per_tick           integer not null default 20 check (max_new_per_tick between 1 and 200),
  updated_at                 timestamptz not null default now()
);
insert into app.heal_setting default values;

-- the whitelist: kind db runs in app.heal_run_action, kind server is queued for the heal agent
create table app.heal_action (
  key          text primary key check (key ~ '^[a-z][a-z0-9_]{2,40}$'),
  label        text not null,
  kind         text not null check (kind in ('db', 'server')),
  description  text not null,
  sort         integer not null default 100
);
insert into app.heal_action (key, label, kind, description, sort) values
  ('rerun_job', 'Run the failed job again', 'db', 'The minute tick runs the failed job again at its next minute, once (never a money job).', 10),
  ('requeue_outbox', 'Send failed emails again', 'db', 'Emails that failed in the last day on a passing error (a timeout, a limit, the provider down) go back to the queue for one more try, once each.', 20),
  ('purge_expired', 'Clear expired limits and sign-in tokens', 'db', 'Rate limit counts and used sign-in tokens past their time are removed.', 30),
  ('resync_sequences', 'Repair id counters', 'db', 'A table''s id counter left behind its highest id (after a restore or a copy every insert failed with a duplicate key) is moved past it. Never lowers a counter.', 40),
  ('recheck', 'Wait and check again', 'db', 'Nothing is changed: the problem is checked again after the wait (a single failure is often a passing hiccup).', 50),
  ('restart_web', 'Restart the website', 'server', 'The heal agent restarts this business''s website container and waits for it to be healthy.', 110),
  ('restart_caddy', 'Restart Caddy', 'server', 'The heal agent reloads Caddy (the web server in front), and restarts it if the reload fails.', 120),
  ('renew_certs', 'Renew certificates', 'server', 'The heal agent asks Caddy to load and renew its certificates.', 130),
  ('free_disk', 'Free disk space', 'server', 'The heal agent trims the system journal, old Docker images and build cache and rotated logs. Never a database, a backup or an uploaded file.', 140),
  ('reset_db_connections', 'End idle database connections', 'server', 'The heal agent ends this database''s connections idle in a transaction over 10 minutes (never an active query).', 150),
  ('rollback_web', 'Go back to the previous build', 'server', 'The heal agent starts the build that ran before the last deploy (kept on the server). Always escalated after, so the bad build is looked at.', 160);

create table app.heal_playbook (
  id                    uuid primary key default gen_random_uuid(),
  key                   text not null unique check (key ~ '^[a-z0-9][a-z0-9_.-]{2,80}$'),
  title                 text not null check (char_length(title) between 3 and 200),
  source                text not null check (source in ('tick', 'queue', 'site_error', 'server', 'gsc')),
  match_key             text check (match_key is null or char_length(match_key) <= 300),
  match_pattern         text check (match_pattern is null or char_length(match_pattern) <= 300),
  match_state           text check (match_state is null or char_length(match_state) <= 100),
  action                text not null references app.heal_action (key),
  params                jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object'),
  priority              integer not null default 100,
  max_attempts          integer not null default 1 check (max_attempts between 1 and 10),
  cooldown_minutes      integer not null default 10 check (cooldown_minutes between 0 and 1440),
  verify_minutes        integer not null default 2 check (verify_minutes between 1 and 240),
  enabled               boolean not null default true,
  successes             integer not null default 0,
  failures              integer not null default 0,
  consecutive_failures  integer not null default 0,
  last_run_at           timestamptz,
  disabled_at           timestamptz,
  disabled_reason       text,
  builtin               boolean not null default false,
  learned_from          text,
  created_by            uuid references app.staff (id) on delete set null,
  from_incident         uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table app.heal_incident (
  id                uuid primary key default gen_random_uuid(),
  number            bigint generated always as identity unique,
  fingerprint       text not null check (char_length(fingerprint) <= 400),
  source            text not null check (source in ('tick', 'queue', 'site_error', 'server', 'gsc')),
  key               text not null,
  title             text not null,
  detail            text,
  state             text,
  path              text,
  evidence          jsonb not null default '{}'::jsonb,
  money             boolean not null default false,
  status            text not null default 'open' check (status in ('open', 'healing', 'healed', 'escalated')),
  first_seen        timestamptz not null default now(),
  last_seen         timestamptz not null default now(),
  seen_count        integer not null default 1,
  attempts          integer not null default 0,
  next_try_at       timestamptz not null default now(),
  healed_at         timestamptz,
  healed_by         text check (healed_by is null or healed_by in ('playbook', 'itself', 'staff')),
  escalated_at      timestamptz,
  escalation_reason text,
  todo_id           uuid references app.todo (id) on delete set null,
  bug_report_id     uuid,
  resolved_by       uuid references app.staff (id) on delete set null,
  resolution_note   text,
  saved_playbook_id uuid references app.heal_playbook (id) on delete set null,
  keep_open         boolean not null default false,
  updated_at        timestamptz not null default now(),
  check ((status = 'healed') = (healed_at is not null)),
  check (status <> 'escalated' or escalated_at is not null)
);
create unique index heal_incident_open_uq on app.heal_incident (fingerprint) where status <> 'healed';
create index heal_incident_status_idx on app.heal_incident (status, last_seen desc);
create index heal_incident_fp_idx on app.heal_incident (fingerprint, healed_at desc);

create table app.heal_attempt (
  id            uuid primary key default gen_random_uuid(),
  incident_id   uuid not null references app.heal_incident (id) on delete cascade,
  playbook_id   uuid references app.heal_playbook (id) on delete set null,
  action        text not null references app.heal_action (key),
  params        jsonb not null default '{}'::jsonb,
  started_at    timestamptz not null default now(),
  result        text not null check (result in ('ok', 'error', 'queued', 'refused')),
  verified      boolean,
  verified_at   timestamptz,
  check_after   timestamptz,
  details       jsonb not null default '{}'::jsonb
);
create index heal_attempt_incident_idx on app.heal_attempt (incident_id, started_at desc);
create index heal_attempt_pending_idx on app.heal_attempt (check_after) where verified is null;

-- server actions waiting for the heal agent, and what it answered
create table app.heal_request (
  id           bigint generated always as identity primary key,
  attempt_id   uuid references app.heal_attempt (id) on delete set null,
  action       text not null references app.heal_action (key),
  params       jsonb not null default '{}'::jsonb,
  status       text not null default 'pending' check (status in ('pending', 'claimed', 'done', 'failed', 'expired')),
  created_at   timestamptz not null default now(),
  claimed_at   timestamptz,
  finished_at  timestamptz,
  ok           boolean,
  result       text
);
create index heal_request_pending_idx on app.heal_request (status, created_at) where status in ('pending', 'claimed');

-- what the heal agent last reported about this business on the server
create table app.heal_server_state (
  id             boolean primary key default true check (id),
  reported_at    timestamptz,
  web_tag        text,
  previous_tag   text,
  deployed_at    timestamptz,
  web_health     text,
  disk_pct       integer,
  cert_days      integer,
  problems       jsonb not null default '[]'::jsonb,
  local_actions  jsonb not null default '[]'::jsonb
);
insert into app.heal_server_state default values;

-- the minute tick's last result per job, and the jobs a fix asked to run again
create table app.heal_tick_run (
  job        text primary key check (job ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  ok         boolean not null,
  error      text,
  at         timestamptz not null default now(),
  fails_24h  integer not null default 0
);
create table app.heal_rerun (
  job          text primary key check (job ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  requested_at timestamptz not null default now()
);

create index heal_playbook_action_idx on app.heal_playbook (action);
create index heal_playbook_created_by_idx on app.heal_playbook (created_by);
create index heal_incident_todo_idx on app.heal_incident (todo_id);
create index heal_incident_resolved_by_idx on app.heal_incident (resolved_by);
create index heal_incident_saved_playbook_idx on app.heal_incident (saved_playbook_id);
create index heal_attempt_playbook_idx on app.heal_attempt (playbook_id);
create index heal_attempt_action_idx on app.heal_attempt (action);
create index heal_request_attempt_idx on app.heal_request (attempt_id);
create index heal_request_action_idx on app.heal_request (action);

do $$
declare t text;
begin
  foreach t in array array['heal_setting', 'heal_action', 'heal_playbook', 'heal_incident', 'heal_attempt', 'heal_request', 'heal_server_state', 'heal_tick_run', 'heal_rerun'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to service_role', t);
  end loop;
end $$;

insert into app.alert_rule (rule, label, grp, who, tier, topic, enabled, fixed, hint) values
  ('self_heal_escalated', 'Self-healing could not fix a problem', 'site', array['admin'], 'urgent', 'site', true, true, 'Once per problem: what was tried is on Admin > Self-healing.'),
  ('self_heal_breaker', 'A self-healing fix switched itself off', 'site', array['admin'], 'urgent', 'site', true, true, 'It failed 4 times in a row: switch it on again when the cause is fixed.')
on conflict (rule) do nothing;

-- ================================================================ helpers
-- money is never fixed automatically
create function app.heal_is_money(p_source text, p_key text, p_detail text) returns boolean
language sql immutable set search_path = app, pg_temp as $$
  select coalesce(p_key, '') ~* '(payment|deposit|payout|refund|charge|capture|stripe|helcim|invoice|statement|commission|reconcil|ledger|debit|bank|gift.?card|finance|money|payroll|reimburs|reward|tip|etransfer|card)'
      or (p_source = 'tick' and coalesce(p_detail, '') ~* '(payment|deposit|payout|refund|charge|capture|invoice|statement|commission|reconcil|ledger)')
$$;

create function app.heal_audit(p_action text, p_subject text, p_detail jsonb, p_by uuid default null) returns void
language sql security definer set search_path = app, pg_temp as $$
  insert into app.audit_log (actor, action, subject, detail) values (coalesce(p_by::text, 'self-healing'), p_action, p_subject, coalesce(p_detail, '{}'::jsonb))
$$;

create function app.heal_admin(p_by uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.staff s where s.id = p_by and s.active and coalesce((s.owner or s.role = 'admin'), false))
$$;

-- the first active Admin: the reporter of the bug reports the engine files
create function app.heal_reporter() returns uuid
language sql stable security definer set search_path = app, pg_temp as $$
  select s.id from app.staff s where s.active and coalesce((s.owner or s.role = 'admin'), false) order by s.id limit 1
$$;

-- one alert to every active Admin (the kit alerts; the bell and the phone pick it up)
create function app.heal_alert_admins(p_code text, p_title text, p_body text) returns void
language sql security definer set search_path = app, pg_temp as $$
  insert into app.alert (staff_id, code, tier, title, body, url, grp)
  select s.id, p_code, 'urgent', left(p_title, 140), left(p_body, 400), '/admin/self-healing', 'site'
    from app.staff s where s.active and coalesce((s.owner or s.role = 'admin'), false)
$$;

-- the tick reports each job's result; it gets back the jobs a fix asked to run again (claimed, so each runs once)
create function app.heal_tick_report(p jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare r jsonb; v_out jsonb;
begin
  for r in select x from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x limit 200 loop
    continue when coalesce(r ->> 'name', '') !~ '^[A-Za-z0-9_.:-]{1,80}$';
    insert into app.heal_tick_run as t (job, ok, error, at, fails_24h)
    values (r ->> 'name', coalesce((r ->> 'ok')::boolean, false), left(r ->> 'error', 300), p_now, case when coalesce((r ->> 'ok')::boolean, false) then 0 else 1 end)
    on conflict (job) do update set ok = excluded.ok, error = excluded.error, at = excluded.at,
       fails_24h = case when excluded.ok then t.fails_24h * (case when t.at > p_now - interval '24 hours' then 1 else 0 end)
                        else (case when t.at > p_now - interval '24 hours' then t.fails_24h else 0 end) + 1 end;
  end loop;
  with c as (delete from app.heal_rerun returning job) select coalesce(jsonb_agg(job order by job), '[]'::jsonb) into v_out from c;
  return v_out;
end $$;

-- ================================================================ the signals: every problem now, one row each
create function app.heal_signals(p_now timestamptz default now())
returns table (source text, key text, fingerprint text, title text, detail text, state text, path text, evidence jsonb)
language plpgsql security definer set search_path = app, pg_temp as $$
#variable_conflict use_column
declare
  s app.heal_setting;
  ss app.heal_server_state;
begin
  select * into s from app.heal_setting;
  select * into ss from app.heal_server_state;
  -- the minute tick: a job whose latest run failed in the last 2 hours
  return query
    select 'tick'::text, t.job, 'tick:' || t.job, 'Scheduled job failed: ' || t.job, left(coalesce(t.error, 'error'), 500), 'failed'::text, null::text,
           jsonb_build_object('at', t.at, 'failures_24h', t.fails_24h)
      from app.heal_tick_run t where not t.ok and t.at > p_now - interval '2 hours' and t.job <> 'heal';
  -- the email outbox: failures on a passing error, and mail an hour past due
  return query
    select 'queue'::text, q.k, 'queue:' || q.k, q.t, format('%s emails, the oldest since %s', q.n, to_char(q.oldest at time zone 'America/Toronto', 'Mon DD HH24:MI')),
           q.st, null::text, jsonb_build_object('count', q.n, 'oldest', q.oldest)
      from (
        select 'outbox_failed' k, 'Emails failed to send' t, 'failed' st, count(*) n, min(o.created_at) oldest from app.notification_outbox o
         where o.status = 'failed' and o.created_at > p_now - interval '24 hours' and coalesce(o.last_error, '') !~* 'self-healing'
           and coalesce(o.last_error, '') ~* '(timeout|timed out|throttl|rate|limit|429|5[0-9][0-9]|unavailable|network|fetch failed|ECONN|socket|account)'
        union all
        select 'outbox_backlog', 'Emails not going out', 'backlog', count(*), min(o.send_after) from app.notification_outbox o
         where o.status = 'queued' and o.send_after < p_now - interval '60 minutes' and o.created_at > p_now - interval '2 days'
      ) q where q.n >= case when q.st = 'backlog' then 5 else 1 end;
  -- error spikes: real errors (the server's, and crashes in the browser) on one page in the window
  if to_regclass('app.site_error') is not null then
    return query execute $q$
      with e as (
        select regexp_replace(split_part(x.path, '?', 1), '/([0-9a-fA-F-]{36}|[A-Za-z]{1,4}-[0-9]{3,}|[0-9]{3,}|[A-Za-z0-9_-]{20,})(?=/|$)', '/:id', 'g') pg,
               x.kind, x.message, x.digest, x.at
          from app.site_error x where x.at > $1 - make_interval(mins => $2))
      select 'site_error'::text, e.pg, 'site_error:' || e.pg, format('Error spike on %s', e.pg),
             left((array_agg(e.message order by e.at desc))[1], 500),
             case when bool_or(e.kind = 'server') then 'server' else 'crash' end, e.pg,
             jsonb_build_object('count', count(*), 'window_minutes', $2, 'kinds', to_jsonb(array_agg(distinct e.kind)),
               'messages', (select jsonb_agg(m) from (select distinct left(y.message, 200) m from e y where y.pg = e.pg limit 5) mm))
        from e group by e.pg having count(*) >= $3$q$ using p_now, s.error_window_minutes, s.error_spike_count;
    -- right after a deploy: server errors well above the hour before it (the agent goes back to the previous build)
    if ss.deployed_at is not null and ss.deployed_at > p_now - make_interval(mins => s.rollback_window_minutes) and ss.previous_tag is not null then
      return query execute $q$
        select 'server'::text, 'deploy_errors'::text, 'server:deploy_errors:' || coalesce($2, '?'), format('Errors after the deploy of %s', coalesce($2, 'the new build')),
               format('%s server errors since the deploy (%s in the hour before)', n_after, n_before), 'spike'::text, null::text,
               jsonb_build_object('after', n_after, 'before', n_before, 'tag', $2, 'previous', $3)
          from (select count(*) filter (where x.at >= $1) n_after, count(*) filter (where x.at < $1 and x.at >= $1 - interval '1 hour') n_before
                  from app.site_error x where x.kind = 'server' and x.at >= $1 - interval '1 hour') q
         where n_after >= $4 and n_after > 3 * n_before$q$ using ss.deployed_at, ss.web_tag, ss.previous_tag, s.error_spike_count;
    end if;
  end if;
  -- Search Console: pages Google reports with server errors (5xx) in the last 3 days
  if to_regclass('app.gsc_url_inspection') is not null then
    return query execute $q$
      select 'gsc'::text, 'server_error'::text, 'gsc:server_error'::text, 'Google reports server errors (5xx)'::text,
             format('%s pages, for example %s', count(*), min(g.path)), '5xx'::text, min(g.path),
             jsonb_build_object('count', count(*), 'paths', (array_agg(g.path order by g.inspected_at desc))[1:50])
        from app.gsc_url_inspection g where g.state ~* '(5xx|server error)' and g.inspected_at > $1 - interval '3 days' having count(*) > 0$q$ using p_now;
  end if;
  -- the server, as the heal agent reported it in the last 10 minutes
  if ss.reported_at > p_now - interval '10 minutes' then
    return query
      select 'server'::text, p ->> 'key', 'server:' || (p ->> 'key'), coalesce(p ->> 'title', p ->> 'key'), left(p ->> 'detail', 500), coalesce(p ->> 'state', 'problem'),
             null::text, p
        from jsonb_array_elements(ss.problems) p where p ->> 'key' ~ '^[a-z_]{2,40}$';
  end if;
end $$;

-- ================================================================ the actions (the whitelist; every one idempotent)
create function app.heal_run_action(p_action text, p_params jsonb, i app.heal_incident, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  a app.heal_action;
  v_n integer := 0; v_m integer := 0; v_k integer := 0;
  v_job text := coalesce(nullif(p_params ->> 'job', ''), i.key);
  r record;
begin
  select * into a from app.heal_action where key = p_action;
  if a.key is null then raise exception 'Not a whitelisted action: %', p_action using errcode = '42501'; end if;
  if i.money or app.heal_is_money(i.source, i.key, i.detail) then raise exception 'Money is never fixed automatically' using errcode = '42501'; end if;
  case p_action
  when 'rerun_job' then
    if v_job !~ '^[A-Za-z0-9_.:-]{1,80}$' or not exists (select 1 from app.heal_tick_run where job = v_job) then
      raise exception 'No tick job named %', v_job using errcode = 'P0002';
    end if;
    if app.heal_is_money('tick', v_job, v_job) then raise exception 'Money is never fixed automatically' using errcode = '42501'; end if;
    insert into app.heal_rerun (job, requested_at) values (v_job, p_now) on conflict (job) do update set requested_at = excluded.requested_at;
    return jsonb_build_object('job', v_job, 'queued', true);
  when 'requeue_outbox' then
    update app.notification_outbox set status = 'queued', send_after = p_now, attempts = least(attempts, 5),
           last_error = left(coalesce(last_error, '') || ' (sent again by self-healing)', 1000)
     where status = 'failed' and created_at > p_now - interval '24 hours' and coalesce(last_error, '') !~* 'self-healing'
       and coalesce(last_error, '') ~* '(timeout|timed out|throttl|rate|limit|429|5[0-9][0-9]|unavailable|network|fetch failed|ECONN|socket|account)';
    get diagnostics v_n = row_count;
    return jsonb_build_object('emails', v_n);
  when 'purge_expired' then
    delete from app.rate_limit_hits where at < p_now - interval '1 day';
    get diagnostics v_n = row_count;
    delete from app.sso_jti where expires_at < p_now;
    get diagnostics v_m = row_count;
    return jsonb_build_object('rate_limit_hits', v_n, 'sso_jti', v_m);
  when 'resync_sequences' then
    for r in select s.oid::regclass seq, t.oid::regclass tbl, c.attname col
               from pg_class s join pg_depend d on d.objid = s.oid and d.deptype in ('a', 'i')
               join pg_class t on t.oid = d.refobjid join pg_attribute c on c.attrelid = t.oid and c.attnum = d.refobjsubid
               join pg_namespace n on n.oid = t.relnamespace
              where s.relkind = 'S' and n.nspname in ('app', 'public') loop
      execute format('select coalesce(max(%I), 0) from %s', r.col, r.tbl) into v_n;
      execute format('select last_value from %s', r.seq) into v_m;
      if v_n > v_m then execute format('select setval(%L, %s)', r.seq, v_n); v_k := v_k + 1; end if;
    end loop;
    return jsonb_build_object('counters_moved', v_k);
  when 'recheck' then
    return jsonb_build_object('waited', true);
  else
    if a.kind <> 'server' then raise exception 'No runner for %', p_action using errcode = '42501'; end if;
    return jsonb_build_object('queued', true);
  end case;
end $$;

-- ================================================================ escalation (once per incident)
create function app.heal_escalate(p_incident uuid, p_reason text, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  i app.heal_incident;
  v_todo uuid;
  v_bug uuid;
  v_rep uuid := app.heal_reporter();
  v_tried text;
begin
  select * into i from app.heal_incident where id = p_incident for update;
  if i.id is null or i.escalated_at is not null or i.status = 'healed' then return; end if;
  select string_agg(format('%s: %s%s', to_char(t.started_at at time zone 'America/Toronto', 'Mon DD HH24:MI'), coalesce(p.title, t.action),
                           case when t.verified then ' (cleared)' when t.verified is false then ' (did not clear)' else ' (' || t.result || ')' end), '; ' order by t.started_at)
    into v_tried from app.heal_attempt t left join app.heal_playbook p on p.id = t.playbook_id where t.incident_id = i.id;
  insert into app.todo (title, priority, source)
  values (left('Self-healing could not fix: ' || i.title, 200), 1, 'heal:' || i.id)
  returning id into v_todo;
  -- the bug report with the evidence, as the first Admin, when this build has the kit's bug reports
  if v_rep is not null and to_regclass('app.bug_report') is not null
     and exists (select 1 from pg_attribute where attrelid = 'app.bug_report'::regclass and attname = 'reporter_id' and not attisdropped) then
    execute $q$insert into app.bug_report (reporter_id, portal, happened, expected, steps, severity, page_path, context)
               values ($1, 'admin', $2, 'The site fixes this by itself, or it does not happen.', $3, $4, $5, $6) returning id$q$
      into v_bug
      using v_rep,
            left(rpad(format('Self-healing incident #%s (%s): %s. %s', i.number, i.source, coalesce(i.detail, i.title), p_reason), 30, '.'), 4000),
            left('Tried: ' || coalesce(v_tried, 'nothing (no safe fix)') || '. Seen ' || i.seen_count || ' times from ' || i.first_seen || ' to ' || i.last_seen || '.', 4000),
            case when i.source = 'server' or i.money then 'blocks_work' else 'annoying' end,
            left(coalesce(nullif(split_part(split_part(i.path, '?', 1), '#', 1), ''), '/admin/self-healing'), 500),
            jsonb_build_object('filed_by', 'self-healing', 'incident', i.id, 'number', i.number, 'source', i.source, 'key', i.key, 'state', i.state,
                               'evidence', case when pg_column_size(i.evidence) < 12000 then i.evidence else jsonb_build_object('truncated', true) end);
  end if;
  update app.heal_incident set status = 'escalated', escalated_at = p_now, escalation_reason = left(p_reason, 500), todo_id = v_todo, bug_report_id = v_bug, updated_at = p_now
   where id = i.id;
  perform app.heal_alert_admins('self_heal_escalated', 'Needs you: ' || i.title, p_reason || ' ' || coalesce(i.detail, ''));
  perform app.heal_audit('heal_escalated', 'heal_incident:' || i.id, jsonb_build_object('reason', p_reason, 'todo', v_todo, 'bug_report', v_bug));
end $$;

-- the circuit breaker: a playbook failing breaker_failures times in a row switches itself off, once
create function app.heal_breaker(p_playbook uuid, p_now timestamptz default now()) returns boolean
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  p app.heal_playbook;
  s app.heal_setting;
begin
  select * into s from app.heal_setting;
  select * into p from app.heal_playbook where id = p_playbook for update;
  if p.id is null or not p.enabled or p.consecutive_failures < s.breaker_failures then return false; end if;
  update app.heal_playbook set enabled = false, disabled_at = p_now, updated_at = p_now,
         disabled_reason = format('Failed %s times in a row: switched off by the circuit breaker', p.consecutive_failures)
   where id = p.id;
  insert into app.todo (title, priority, source) values (left('A self-healing fix switched itself off: ' || p.title, 200), 1, 'heal_breaker:' || p.id);
  perform app.heal_alert_admins('self_heal_breaker', 'Fix switched off: ' || p.title,
    format('It failed %s times in a row. Self-healing no longer runs it until you switch it on.', p.consecutive_failures));
  perform app.heal_audit('heal_breaker', 'heal_playbook:' || p.id, jsonb_build_object('consecutive_failures', p.consecutive_failures));
  return true;
end $$;

-- one attempt finished: the playbook's counts and the incident
create function app.heal_settle(p_attempt uuid, p_ok boolean, p_note text, p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  t app.heal_attempt;
begin
  update app.heal_attempt set verified = p_ok, verified_at = p_now, details = details || jsonb_build_object('check', p_note)
   where id = p_attempt and verified is null returning * into t;
  if t.id is null then return; end if;
  if t.playbook_id is not null then
    update app.heal_playbook set successes = successes + case when p_ok then 1 else 0 end, failures = failures + case when p_ok then 0 else 1 end,
           consecutive_failures = case when p_ok then 0 else consecutive_failures + 1 end, updated_at = p_now
     where id = t.playbook_id;
  end if;
  if p_ok then
    update app.heal_incident set status = 'healed', healed_at = p_now, healed_by = 'playbook', updated_at = p_now where id = t.incident_id and status <> 'healed';
    -- a rollback is escalated after it all the same (the bad build is looked at)
    if t.action = 'rollback_web' then
      update app.heal_incident set status = 'open', healed_at = null, healed_by = null, keep_open = true where id = t.incident_id;
      perform app.heal_escalate(t.incident_id, 'The site went back to the previous build after the deploy. Look at the new build before deploying it again.', p_now);
    end if;
  else
    update app.heal_incident set status = case when status = 'healing' then 'open' else status end, next_try_at = p_now, updated_at = p_now where id = t.incident_id;
    if t.playbook_id is not null then perform app.heal_breaker(t.playbook_id, p_now); end if;
  end if;
  perform app.heal_audit(case when p_ok then 'heal_attempt_cleared' else 'heal_attempt_failed' end, 'heal_attempt:' || t.id,
                         jsonb_build_object('incident', t.incident_id, 'playbook', t.playbook_id, 'action', t.action, 'note', p_note));
end $$;

-- ================================================================ the engine (the minute tick's `heal` job)
create function app.job_heal(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  s app.heal_setting;
  sig record;
  i app.heal_incident;
  t app.heal_attempt;
  p app.heal_playbook;
  q app.heal_request;
  v_present text[];
  v_new integer := 0; v_ran integer := 0; v_healed integer := 0; v_esc integer := 0;
  v_res jsonb;
  v_err text;
  v_kind text;
  v_back integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('almash-heal')) then return jsonb_build_object('skipped', 'already running'); end if;
  select * into s from app.heal_setting;
  if not s.enabled then return jsonb_build_object('enabled', false); end if;

  -- 1. the problems now: open or update their incidents
  create temp table if not exists heal_now (source text, key text, fingerprint text primary key, title text, detail text, state text, path text, evidence jsonb) on commit drop;
  truncate heal_now;
  insert into heal_now select distinct on (x.fingerprint) x.* from app.heal_signals(p_now) x where x.fingerprint is not null;
  select coalesce(array_agg(fingerprint), '{}') into v_present from heal_now;
  for sig in select * from heal_now order by source, fingerprint loop
    select * into i from app.heal_incident where fingerprint = sig.fingerprint and status <> 'healed';
    if i.id is not null then
      update app.heal_incident set last_seen = p_now, seen_count = seen_count + 1, detail = sig.detail, evidence = coalesce(sig.evidence, '{}'::jsonb),
             state = sig.state, updated_at = p_now where id = i.id;
      continue;
    end if;
    continue when v_new >= s.max_new_per_tick;
    insert into app.heal_incident (fingerprint, source, key, title, detail, state, path, evidence, money, first_seen, last_seen, next_try_at)
    values (sig.fingerprint, sig.source, sig.key, sig.title, sig.detail, sig.state, sig.path, coalesce(sig.evidence, '{}'::jsonb),
            app.heal_is_money(sig.source, sig.key, sig.detail), p_now, p_now, p_now)
    returning * into i;
    v_new := v_new + 1;
    perform app.heal_audit('heal_incident_opened', 'heal_incident:' || i.id, jsonb_build_object('fingerprint', i.fingerprint, 'title', i.title, 'money', i.money));
    if i.money then
      perform app.heal_escalate(i.id, 'It is about money: self-healing never changes payments, deposits, payouts, refunds, statements or charges.', p_now);
      v_esc := v_esc + 1;
    else
      select count(*) into v_back from app.heal_incident where fingerprint = i.fingerprint and status = 'healed' and healed_at > p_now - interval '24 hours';
      if v_back >= 3 then
        perform app.heal_escalate(i.id, format('It came back %s times in 24 hours after being fixed.', v_back), p_now);
        v_esc := v_esc + 1;
      end if;
    end if;
  end loop;

  -- 2. server actions the agent never answered
  for q in select * from app.heal_request where status in ('pending', 'claimed') and created_at < p_now - make_interval(mins => s.agent_answer_minutes) loop
    update app.heal_request set status = 'expired', finished_at = p_now, ok = false, result = 'The heal agent did not answer in time' where id = q.id;
    if q.attempt_id is not null then
      update app.heal_attempt set result = 'error', details = details || jsonb_build_object('agent', 'no answer') where id = q.attempt_id and verified is null;
      perform app.heal_settle(q.attempt_id, false, 'The heal agent on the server did not answer', p_now);
    end if;
  end loop;

  -- 3. the checks after the attempts: cleared or not
  for t in select a.* from app.heal_attempt a where a.verified is null and a.check_after is not null and a.check_after <= p_now order by a.started_at loop
    select * into i from app.heal_incident where id = t.incident_id;
    if t.result = 'queued' then
      select * into q from app.heal_request where attempt_id = t.id order by id desc limit 1;
      if q.status in ('pending', 'claimed') then continue; end if;
      if q.status = 'done' and q.ok then
        update app.heal_attempt set result = 'ok', details = details || jsonb_build_object('agent', q.result),
               check_after = q.finished_at + make_interval(mins => coalesce((select verify_minutes from app.heal_playbook where id = t.playbook_id), 2))
         where id = t.id;
        continue;
      end if;
      perform app.heal_settle(t.id, false, coalesce(q.result, 'The server action failed'), p_now);
      continue;
    end if;
    if i.fingerprint = any (v_present) then
      perform app.heal_settle(t.id, false, 'Still there after the fix', p_now);
    else
      perform app.heal_settle(t.id, true, 'Gone after the fix', p_now);
      v_healed := v_healed + 1;
    end if;
  end loop;

  -- 4. incidents whose problem is gone with nothing pending: healed by itself (an escalated one closes its To do)
  for i in select * from app.heal_incident h where h.status in ('open', 'escalated') and not h.keep_open and not (h.fingerprint = any (v_present))
              and not exists (select 1 from app.heal_attempt a where a.incident_id = h.id and a.verified is null) loop
    update app.heal_incident set status = 'healed', healed_at = p_now, healed_by = case when i.status = 'escalated' then 'itself' else coalesce(healed_by, 'itself') end, updated_at = p_now
     where id = i.id;
    if i.todo_id is not null then update app.todo set done_at = p_now where id = i.todo_id and done_at is null; end if;
    perform app.heal_audit('heal_incident_cleared', 'heal_incident:' || i.id, jsonb_build_object('after_escalation', i.status = 'escalated'));
    v_healed := v_healed + 1;
  end loop;

  -- 5. the open incidents due a try: the matching playbook with the best success rate
  for i in select * from app.heal_incident h where h.status = 'open' and h.next_try_at <= p_now and h.fingerprint = any (v_present)
              and not exists (select 1 from app.heal_attempt a where a.incident_id = h.id and a.verified is null)
            order by h.first_seen limit 50 loop
    if i.money then perform app.heal_escalate(i.id, 'It is about money: self-healing never changes it.', p_now); v_esc := v_esc + 1; continue; end if;
    if i.attempts >= s.max_attempts_per_incident then
      perform app.heal_escalate(i.id, format('%s fixes were tried and the problem is still there.', i.attempts), p_now); v_esc := v_esc + 1; continue;
    end if;
    p := null;
    select pb.* into p from app.heal_playbook pb
     where pb.enabled and pb.source = i.source
       and (pb.match_key is null or i.key ~ pb.match_key)
       and (pb.match_pattern is null or coalesce(i.detail, '') || ' ' || coalesce(i.evidence::text, '') ~* pb.match_pattern)
       and (pb.match_state is null or pb.match_state = i.state)
       and (select count(*) from app.heal_attempt a where a.incident_id = i.id and a.playbook_id = pb.id) < pb.max_attempts
     order by (pb.successes + 1)::numeric / (pb.successes + pb.failures + 2) desc, pb.priority, pb.created_at
     limit 1;
    if p.id is null then
      perform app.heal_escalate(i.id, case when i.attempts = 0 then 'No safe fix is known for it.' else format('Every known fix was tried (%s) and the problem is still there.', i.attempts) end, p_now);
      v_esc := v_esc + 1; continue;
    end if;
    if p.last_run_at is not null and p.last_run_at > p_now - make_interval(mins => p.cooldown_minutes) then
      update app.heal_incident set next_try_at = p.last_run_at + make_interval(mins => p.cooldown_minutes) where id = i.id;
      continue;
    end if;
    select kind into v_kind from app.heal_action where key = p.action;
    v_err := null; v_res := null;
    begin
      v_res := app.heal_run_action(p.action, p.params, i, p_now);
    exception when others then
      get stacked diagnostics v_err = message_text;
    end;
    insert into app.heal_attempt (incident_id, playbook_id, action, params, started_at, result, check_after, details)
    values (i.id, p.id, p.action, p.params, p_now,
            case when v_err is not null then 'error' when v_kind = 'server' then 'queued' else 'ok' end,
            case when v_err is not null then null when v_kind = 'server' then p_now else p_now + make_interval(mins => p.verify_minutes) end,
            coalesce(v_res, '{}'::jsonb) || case when v_err is not null then jsonb_build_object('error', left(v_err, 500)) else '{}'::jsonb end)
    returning * into t;
    if v_kind = 'server' and v_err is null then
      insert into app.heal_request (attempt_id, action, params) values (t.id, p.action, p.params || jsonb_build_object('incident', i.number));
    end if;
    update app.heal_playbook set last_run_at = p_now, updated_at = p_now where id = p.id;
    update app.heal_incident set attempts = attempts + 1, status = case when v_err is null then 'healing' else 'open' end, updated_at = p_now, next_try_at = p_now where id = i.id;
    perform app.heal_audit('heal_attempt', 'heal_attempt:' || t.id, jsonb_build_object('incident', i.id, 'playbook', p.key, 'action', p.action, 'result', t.result, 'error', v_err));
    if v_err is not null then perform app.heal_settle(t.id, false, 'The fix could not run: ' || left(v_err, 200), p_now); end if;
    v_ran := v_ran + 1;
  end loop;

  delete from app.heal_request where finished_at < p_now - interval '30 days';
  return jsonb_build_object('problems', cardinality(v_present), 'opened', v_new, 'ran', v_ran, 'healed', v_healed, 'escalated', v_esc);
end $$;

-- ================================================================ the Admin's side (Admin > Self-healing)
create function app.heal_status(p_by uuid, p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare
  v_limit integer := least(greatest(coalesce(nullif(p ->> 'limit', '')::integer, 40), 1), 200);
begin
  if not app.heal_admin(p_by) then raise exception 'Only an Admin reads self-healing' using errcode = '42501'; end if;
  return jsonb_build_object(
    'enabled', (select enabled from app.heal_setting),
    'counts', jsonb_build_object(
      'open', (select count(*) from app.heal_incident where status in ('open', 'healing')),
      'escalated', (select count(*) from app.heal_incident where status = 'escalated'),
      'healed_7d', (select count(*) from app.heal_incident where status = 'healed' and healed_at > now() - interval '7 days'),
      'healed_by_playbook_7d', (select count(*) from app.heal_incident where status = 'healed' and healed_by = 'playbook' and healed_at > now() - interval '7 days'),
      'attempts_7d', (select count(*) from app.heal_attempt where started_at > now() - interval '7 days')),
    'incidents', coalesce((select jsonb_agg(q.x order by q.ord, q.last_seen desc) from (
        select case h.status when 'escalated' then 0 when 'healing' then 1 when 'open' then 2 else 3 end ord, h.last_seen,
               jsonb_build_object('id', h.id, 'number', h.number, 'source', h.source, 'key', h.key, 'title', h.title, 'detail', h.detail,
                 'state', h.state, 'path', h.path, 'status', h.status, 'money', h.money, 'first_seen', h.first_seen, 'last_seen', h.last_seen,
                 'seen_count', h.seen_count, 'attempts', h.attempts, 'healed_at', h.healed_at, 'healed_by', h.healed_by, 'escalated_at', h.escalated_at,
                 'escalation_reason', h.escalation_reason, 'resolution_note', h.resolution_note, 'bug_report_id', h.bug_report_id,
                 'tried', coalesce((select jsonb_agg(jsonb_build_object('at', a.started_at, 'action', a.action, 'playbook', pb.title, 'result', a.result,
                                      'verified', a.verified) order by a.started_at)
                                    from app.heal_attempt a left join app.heal_playbook pb on pb.id = a.playbook_id where a.incident_id = h.id), '[]'::jsonb)) x
          from app.heal_incident h
         where h.status <> 'healed' or h.healed_at > now() - interval '7 days'
         order by 1, h.last_seen desc limit v_limit) q(ord, last_seen, x)), '[]'::jsonb),
    'playbooks', coalesce((select jsonb_agg(jsonb_build_object('id', pb.id, 'key', pb.key, 'title', pb.title, 'source', pb.source, 'action', pb.action,
                  'action_label', ha.label, 'action_kind', ha.kind, 'enabled', pb.enabled, 'successes', pb.successes, 'failures', pb.failures,
                  'consecutive_failures', pb.consecutive_failures, 'last_run_at', pb.last_run_at, 'disabled_reason', pb.disabled_reason,
                  'builtin', pb.builtin, 'learned_from', pb.learned_from)
                  order by pb.source, pb.priority, pb.title) from app.heal_playbook pb join app.heal_action ha on ha.key = pb.action), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('key', a.key, 'label', a.label, 'kind', a.kind, 'description', a.description) order by a.sort) from app.heal_action a), '[]'::jsonb),
    'server', (select jsonb_build_object('reported_at', reported_at, 'web_tag', web_tag, 'previous_tag', previous_tag, 'deployed_at', deployed_at,
                 'web_health', web_health, 'disk_pct', disk_pct, 'cert_days', cert_days, 'problems', problems, 'local_actions', local_actions) from app.heal_server_state),
    'note', 'The site fixes what a whitelisted, reversible action can fix (a retry, a restart, the previous build). It cannot rewrite its own code: a code bug is mitigated and filed as a bug report with the evidence. Money is never fixed automatically.');
end $$;

create function app.heal_playbook_toggle(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_id uuid := case when coalesce(p ->> 'id', '') ~* '^[0-9a-f-]{36}$' then (p ->> 'id')::uuid end;
  v_on boolean := coalesce((p ->> 'enabled')::boolean, true);
  b app.heal_playbook;
begin
  if not app.heal_admin(p_by) then raise exception 'Only an Admin changes self-healing' using errcode = '42501'; end if;
  select * into b from app.heal_playbook where id = v_id;
  if b.id is null then raise exception 'That fix is not in the library' using errcode = 'P0002'; end if;
  update app.heal_playbook set enabled = v_on, updated_at = now(),
         consecutive_failures = case when v_on then 0 else consecutive_failures end,
         disabled_at = case when v_on then null else now() end,
         disabled_reason = case when v_on then null else 'Switched off by an Admin' end
   where id = b.id;
  perform app.heal_audit('heal_playbook_toggle', 'heal_playbook:' || b.id, jsonb_build_object('enabled', v_on, 'was', b.enabled), p_by);
  return jsonb_build_object('id', b.id, 'enabled', v_on);
end $$;

-- an Admin resolves an escalated (or open) incident by hand, with a line for the next person
create function app.heal_resolve(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_id uuid := case when coalesce(p ->> 'incident', p ->> 'id', '') ~* '^[0-9a-f-]{36}$' then coalesce(p ->> 'incident', p ->> 'id')::uuid end;
  v_note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  i app.heal_incident;
begin
  if not app.heal_admin(p_by) then raise exception 'Only an Admin resolves self-healing incidents' using errcode = '42501'; end if;
  select * into i from app.heal_incident where id = v_id for update;
  if i.id is null then raise exception 'That incident is not there' using errcode = 'P0002'; end if;
  if i.status = 'healed' then return jsonb_build_object('id', i.id, 'status', 'healed'); end if;
  if v_note is null then raise exception 'Say what fixed it (a line for the next person)' using errcode = '22023'; end if;
  update app.heal_attempt set verified = false, verified_at = now(), details = details || jsonb_build_object('check', 'Resolved by an Admin first')
   where incident_id = i.id and verified is null;
  update app.heal_incident set status = 'healed', healed_at = now(), healed_by = 'staff', resolved_by = p_by, resolution_note = left(v_note, 1000), updated_at = now() where id = i.id;
  if i.todo_id is not null then update app.todo set done_at = now() where id = i.todo_id and done_at is null; end if;
  perform app.heal_audit('heal_resolve', 'heal_incident:' || i.id, jsonb_build_object('note', v_note), p_by);
  return jsonb_build_object('id', i.id, 'status', 'healed');
end $$;

-- "Save as fix": what fixed an incident becomes a playbook (a whitelisted action only), and the incident is resolved
create function app.heal_save_fix(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_id uuid := case when coalesce(p ->> 'incident', '') ~* '^[0-9a-f-]{36}$' then (p ->> 'incident')::uuid end;
  v_action text := btrim(coalesce(p ->> 'action', ''));
  v_title text := nullif(btrim(coalesce(p ->> 'title', '')), '');
  v_pattern text := nullif(btrim(coalesce(p ->> 'match_pattern', '')), '');
  i app.heal_incident;
  b app.heal_playbook;
begin
  if not app.heal_admin(p_by) then raise exception 'Only an Admin adds fixes to the library' using errcode = '42501'; end if;
  select * into i from app.heal_incident where id = v_id;
  if i.id is null then raise exception 'That incident is not there' using errcode = 'P0002'; end if;
  if not exists (select 1 from app.heal_action where key = v_action) then raise exception 'Choose one of the listed actions' using errcode = '22023'; end if;
  if i.money or app.heal_is_money(i.source, i.key, i.detail) then
    raise exception 'A problem about money is never fixed automatically: resolve it instead' using errcode = '42501';
  end if;
  if v_pattern is not null then
    begin perform '' ~ v_pattern; exception when others then raise exception 'The message pattern is not a valid pattern' using errcode = '22023'; end;
  end if;
  insert into app.heal_playbook (key, title, source, match_key, match_pattern, match_state, action, params, priority, max_attempts, cooldown_minutes, verify_minutes,
                                 learned_from, created_by, from_incident)
  values (left('learned-' || i.source || '-' || regexp_replace(lower(i.key), '[^a-z0-9]+', '-', 'g'), 70) || '-' || substr(md5(gen_random_uuid()::text), 1, 6),
          coalesce(left(v_title, 200), left((select label from app.heal_action where key = v_action) || ' for ' || i.title, 200)),
          i.source, '^' || regexp_replace(i.key, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') || '$', v_pattern, i.state, v_action, '{}'::jsonb, 50, 1, 10,
          case when i.source = 'site_error' then (select error_window_minutes from app.heal_setting) else 2 end,
          format('Incident #%s, saved by an Admin', i.number), p_by, i.id)
  returning * into b;
  perform app.heal_audit('heal_save_fix', 'heal_playbook:' || b.id, jsonb_build_object('incident', i.id, 'action', v_action), p_by);
  if i.status <> 'healed' then
    perform app.heal_resolve(p_by, jsonb_build_object('incident', i.id, 'note', coalesce(nullif(btrim(coalesce(p ->> 'note', '')), ''), 'Fixed with: ' || b.title)));
  end if;
  update app.heal_incident set saved_playbook_id = b.id where id = i.id;
  return jsonb_build_object('playbook', b.id, 'key', b.key, 'title', b.title);
end $$;

-- ================================================================ the heal agent on the server (a narrow role)
-- infra/bin/almash-heal-agent reports each business's container and claims its server actions as the role heal_agent,
-- which may call these two functions and nothing else.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'heal_agent') then
    begin
      create role heal_agent nologin;
    exception when insufficient_privilege then raise notice 'heal_agent role not created (no CREATEROLE here)';
    end;
  end if;
end $$;

create function app.heal_agent_tick(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_claimed jsonb;
  v_known text[] := array['restart_web', 'restart_caddy', 'renew_certs', 'free_disk', 'reset_db_connections', 'rollback_web'];
begin
  update app.heal_server_state set
    reported_at = now(),
    web_tag = left(nullif(p ->> 'web_tag', ''), 40),
    previous_tag = left(nullif(p ->> 'previous_tag', ''), 40),
    deployed_at = case when coalesce(p ->> 'deployed_at', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then (p ->> 'deployed_at')::timestamptz else deployed_at end,
    web_health = left(nullif(p ->> 'web_health', ''), 40),
    disk_pct = case when coalesce(p ->> 'disk_pct', '') ~ '^[0-9]{1,3}$' then (p ->> 'disk_pct')::integer end,
    cert_days = case when coalesce(p ->> 'cert_days', '') ~ '^-?[0-9]{1,5}$' then (p ->> 'cert_days')::integer end,
    problems = case when jsonb_typeof(p -> 'problems') = 'array' and jsonb_array_length(p -> 'problems') <= 20 then p -> 'problems' else '[]'::jsonb end,
    local_actions = case when jsonb_typeof(p -> 'local_actions') = 'array' and jsonb_array_length(p -> 'local_actions') > 0
                         then (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select x from jsonb_array_elements((p -> 'local_actions') || local_actions) x limit 20) y)
                         else local_actions end
   where id;
  with c as (
    update app.heal_request r set status = 'claimed', claimed_at = now()
     where r.id in (select id from app.heal_request where status = 'pending' and action = any (v_known) order by id limit 5 for update skip locked)
    returning r.id, r.action, r.params)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'action', action, 'params', params) order by id), '[]'::jsonb) into v_claimed from c;
  return jsonb_build_object('actions', v_claimed);
end $$;

create function app.heal_agent_done(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_id bigint := case when coalesce(p ->> 'id', '') ~ '^[0-9]{1,18}$' then (p ->> 'id')::bigint end;
  r app.heal_request;
begin
  update app.heal_request set status = case when coalesce((p ->> 'ok')::boolean, false) then 'done' else 'failed' end,
         ok = coalesce((p ->> 'ok')::boolean, false), finished_at = now(), result = left(coalesce(p ->> 'result', ''), 1000)
   where id = v_id and status = 'claimed' returning * into r;
  if r.id is null then return jsonb_build_object('ok', false); end if;
  perform app.heal_audit('heal_agent_done', 'heal_request:' || r.id, jsonb_build_object('action', r.action, 'ok', r.ok, 'result', r.result));
  return jsonb_build_object('ok', true);
end $$;

-- ================================================================ the fix library, seeded
insert into app.heal_playbook (key, title, source, match_key, match_pattern, match_state, action, params, priority, max_attempts, cooldown_minutes, verify_minutes, builtin, learned_from) values
  ('tick.sequences', 'Repair id counters when a job fails with a duplicate key', 'tick', null, 'duplicate key value violates unique constraint', null, 'resync_sequences', '{}', 10, 1, 60, 2, true, 'Reference platform 0970: a sequence left at 1 after a copy made every insert fail'),
  ('tick.rerun', 'Run a failed job again', 'tick', null, null, null, 'rerun_job', '{}', 50, 2, 5, 3, true, 'Reference platform 0075: a run that failed once'),
  ('queue.outbox', 'Send emails that failed on a passing error again', 'queue', '^outbox_failed$', null, null, 'requeue_outbox', '{}', 10, 1, 30, 10, true, 'Reference platform hotfix of November 6: the email backlog'),
  ('queue.backlog-restart', 'Restart the website when emails stop going out (its minute tick sends them)', 'queue', '^outbox_backlog$', null, null, 'restart_web', '{}', 20, 1, 60, 15, true, 'Reference platform hotfix of November 6: hiring emails were not going out'),
  ('site-error.socket', 'End idle database connections when pages fail with closed sockets or no free connection', 'site_error', null, '(socket has been closed|too many clients|remaining connection slots|connection terminated|ECONNRESET)', null, 'reset_db_connections', '{}', 10, 1, 30, 15, true, 'Reference platform 4701: a closed database socket'),
  ('site-error.restart-web', 'Restart the website on a spike of server errors', 'site_error', null, null, 'server', 'restart_web', '{}', 50, 1, 60, 15, true, 'Reference platform hotfix of November 6: the site down'),
  ('site-error.wait', 'Wait out a spike of browser crashes (a bad build is rolled back by the deploy check)', 'site_error', null, null, 'crash', 'recheck', '{}', 90, 1, 30, 30, true, 'Reference platform 5052: crash To dos grouped by error'),
  ('server.deploy-rollback', 'Go back to the previous build when errors spike right after a deploy', 'server', '^deploy_errors$', null, null, 'rollback_web', '{}', 10, 1, 60, 5, true, 'Reference platform release 50: the automatic rollback after a deploy'),
  ('server.web-unhealthy', 'Restart the website when its container is unhealthy', 'server', '^web_unhealthy$', null, null, 'restart_web', '{}', 10, 2, 10, 3, true, 'The container health check'),
  ('server.web-rollback', 'Go back to the previous build when the site stays unhealthy after a deploy', 'server', '^web_unhealthy$', '"recent_deploy": true', null, 'rollback_web', '{}', 20, 1, 60, 5, true, 'Reference platform release 50: the automatic rollback after a deploy'),
  ('server.disk', 'Free disk space when the disk is nearly full', 'server', '^disk_full$', null, null, 'free_disk', '{}', 10, 2, 60, 2, true, 'Disk over 85%'),
  ('server.certs', 'Renew certificates that expire soon', 'server', '^cert_expiring$', null, null, 'renew_certs', '{}', 10, 2, 360, 10, true, 'Reference platform release 48 and 50: certificates'),
  ('server.caddy', 'Restart Caddy when it is down', 'server', '^caddy_down$', null, null, 'restart_caddy', '{}', 10, 2, 10, 2, true, 'Caddy down'),
  ('server.db-connections', 'End idle database connections when they pile up', 'server', '^db_connections$', null, null, 'reset_db_connections', '{}', 10, 2, 15, 2, true, 'Connections near the limit'),
  ('server.limits', 'Clear expired limits and sign-in tokens when they pile up', 'server', '^stale_rows$', null, null, 'purge_expired', '{}', 10, 1, 60, 2, true, 'Rate limit rows the purge job left'),
  ('gsc.server-errors', 'Restart the website when Google sees server errors', 'gsc', '^server_error$', null, null, 'restart_web', '{}', 50, 1, 360, 60, true, 'Reference platform 4701: Google''s 5xx')
on conflict (key) do nothing;

-- ================================================================ grants
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['heal_is_money', 'heal_audit', 'heal_admin', 'heal_reporter', 'heal_alert_admins', 'heal_tick_report',
              'heal_signals', 'heal_run_action', 'heal_escalate', 'heal_breaker', 'heal_settle', 'job_heal', 'heal_status', 'heal_playbook_toggle',
              'heal_resolve', 'heal_save_fix', 'heal_agent_tick', 'heal_agent_done']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'heal_agent') then
    grant usage on schema app to heal_agent;
    grant execute on function app.heal_agent_tick(jsonb) to heal_agent;
    grant execute on function app.heal_agent_done(jsonb) to heal_agent;
  end if;
end $$;

-- ==================================================================== kit sql/admin-email-quiet.sql.tmpl
-- The Admin's inbox goes quiet (kit 0.2.0; reference platform release 50, 5051 and 5063). After platform.sql.tmpl.
-- Every staff email to an Admin (notification_outbox, category staff, a template code) passes the gate before it is
-- queued:
--   now      it goes at once, at most 3 an hour per Admin; past the cap it waits in that Admin's daily email
--   digest   (the default) it becomes one line in the Admin's daily email at 07:00 Toronto, one line per subject and day
--   off      nothing is sent and no line is kept
-- Locked kinds always go at once: sign-in codes and security, legal and agreements, receipts, pay and payouts, and the
-- digest itself. The business seeds its urgent templates (a dispute, a failed payment, the site down) as `now` in
-- app.admin_email_rule; each Admin may choose now, digest or off per template for themself (app.admin_email_pref).
-- Mail to customers, owners, investors and other staff is never touched.
-- A held row stays in the outbox as status suppressed with last_error 'admin digest' or 'admin off', so a caller that
-- reads back its id still gets one and nothing sends it.
-- Placeholders (as learn.sql.tmpl):
--   app.staff   the staff table, with id uuid, email text and name text
--   s.active  a condition on alias s: the staff member may sign in
--   (s.owner or s.role = 'admin')   a condition on alias s: an administrator

create table app.admin_email_rule (
  template   text primary key check (template ~ '^[a-z0-9_.:-]{2,80}$'),
  mode       text not null check (mode in ('now', 'digest', 'off')),
  label      text,
  updated_at timestamptz not null default now()
);
create table app.admin_email_pref (
  staff_id   uuid not null references app.staff (id) on delete cascade,
  template   text not null check (template ~ '^[a-z0-9_.:-]{2,80}$'),
  mode       text not null check (mode in ('now', 'digest', 'off')),
  updated_at timestamptz not null default now(),
  primary key (staff_id, template)
);
create table app.admin_digest_line (
  id         bigint generated always as identity primary key,
  staff_id   uuid not null references app.staff (id) on delete cascade,
  template   text not null,
  subject    text not null,
  times      integer not null default 1 check (times >= 1),
  day        date not null default (now() at time zone 'America/Toronto')::date,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  unique (staff_id, day, subject)
);
create index admin_digest_line_due on app.admin_digest_line (staff_id) where sent_at is null;
-- the immediate emails each Admin got, for the cap
create table app.admin_email_sent (
  staff_id uuid not null references app.staff (id) on delete cascade,
  at       timestamptz not null default now()
);
create index admin_email_sent_staff on app.admin_email_sent (staff_id, at desc);

do $$
declare t text;
begin
  foreach t in array array['admin_email_rule', 'admin_email_pref', 'admin_digest_line', 'admin_email_sent'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to service_role', t);
  end loop;
end $$;

create function app.admin_email_locked(p_template text) returns boolean
language sql immutable set search_path = app, pg_temp as $$
  select p_template = 'admin_digest' or p_template ~* '(code|otp|security|sign.?in|password|2fa|totp|legal|agreement|terms|contract|receipt|payslip|pay_stub|payout|invoice|calendar|invite)'
$$;

-- the gate: what happens to one staff email (now, digest or off); a definer function the trigger calls, because a
-- trigger function runs as whoever inserts and is never SECURITY DEFINER
create function app.admin_email_route(p_to text, p_template text, p_subject text) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_staff uuid;
  v_mode text;
begin
  if p_template is null or app.admin_email_locked(p_template) then return 'now'; end if;
  select s.id into v_staff from app.staff s where lower(s.email) = lower(p_to) and s.active and coalesce((s.owner or s.role = 'admin'), false) limit 1;
  if v_staff is null then return 'now'; end if;
  v_mode := coalesce((select mode from app.admin_email_pref where staff_id = v_staff and template = p_template),
                     (select mode from app.admin_email_rule where template = p_template), 'digest');
  if v_mode = 'now' then
    delete from app.admin_email_sent where at < now() - interval '1 day';
    if (select count(*) from app.admin_email_sent where staff_id = v_staff and at > now() - interval '1 hour') < 3 then
      insert into app.admin_email_sent (staff_id) values (v_staff);
      return 'now';
    end if;
    v_mode := 'digest';
  end if;
  if v_mode = 'digest' then
    insert into app.admin_digest_line (staff_id, template, subject)
    values (v_staff, p_template, left(coalesce(nullif(btrim(p_subject), ''), initcap(replace(regexp_replace(p_template, '^staff_', ''), '_', ' '))), 200))
    on conflict (staff_id, day, subject) do update set times = app.admin_digest_line.times + 1;
  end if;
  return v_mode;
end $$;

create function app.admin_email_gate() returns trigger
language plpgsql set search_path = app, pg_temp as $$
declare v_mode text;
begin
  if new.category <> 'staff' or new.template is null or new.status <> 'queued' then return new; end if;
  -- a business that renders the subject at send time keeps a title in its vars
  v_mode := app.admin_email_route(new.to_address, new.template, coalesce(nullif(new.subject, ''), to_jsonb(new) -> 'vars' ->> 'title'));
  if v_mode = 'now' then return new; end if;
  new.status := 'suppressed';
  new.last_error := 'admin ' || v_mode;
  return new;
end $$;
revoke all on function app.admin_email_gate() from public, anon, authenticated;
create trigger notification_outbox_admin_gate before insert on app.notification_outbox for each row execute function app.admin_email_gate();

-- the daily emails due now: from 07:00 Toronto, the lines held before today's 07:00 (later ones wait for tomorrow), one
-- row per Admin; the minute tick renders each in the business's own email layout, queues it as template admin_digest
-- and calls admin_digest_sent, so each Admin gets one a day
create function app.admin_digest_due(p_now timestamptz default now()) returns table (staff_id uuid, email text, name text, lines jsonb)
language sql stable security definer set search_path = app, pg_temp as $$
  select s.id, s.email::text, s.name::text,
         jsonb_agg(jsonb_build_object('id', l.id, 'template', l.template, 'subject', l.subject, 'times', l.times, 'day', l.day) order by l.created_at)
    from app.admin_digest_line l join app.staff s on s.id = l.staff_id
   where l.sent_at is null and s.active and (p_now at time zone 'America/Toronto')::time >= time '07:00'
     and l.created_at < ((p_now at time zone 'America/Toronto')::date + time '07:00') at time zone 'America/Toronto'
   group by s.id, s.email, s.name
$$;

create function app.admin_digest_sent(p_staff uuid, p_ids bigint[]) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_n integer;
begin
  update app.admin_digest_line set sent_at = now() where staff_id = p_staff and id = any (p_ids) and sent_at is null;
  get diagnostics v_n = row_count;
  delete from app.admin_digest_line where sent_at < now() - interval '30 days';
  return v_n;
end $$;

-- an Admin's Notifications page: each template seen in the last 30 days (and every rule), the business default and
-- their own choice
create function app.admin_email_rules_read(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff s where s.id = p_by and s.active and coalesce((s.owner or s.role = 'admin'), false)) then
    raise exception 'Only an Admin sets Admin email rules' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('template', t.template, 'label', r.label, 'default', coalesce(r.mode, 'digest'),
                     'mine', p.mode, 'locked', app.admin_email_locked(t.template)) order by t.template)
    from (select template from app.admin_email_rule
          union select template from app.notification_outbox where category = 'staff' and template is not null and created_at > now() - interval '30 days') t
    left join app.admin_email_rule r on r.template = t.template
    left join app.admin_email_pref p on p.template = t.template and p.staff_id = p_by), '[]'::jsonb);
end $$;

-- p: template, mode (now, digest, off, or null to follow the business default), scope (me, or all: the business default)
create function app.admin_email_rule_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_t text := btrim(coalesce(p ->> 'template', ''));
  v_mode text := nullif(p ->> 'mode', '');
  v_all boolean := coalesce(p ->> 'scope', 'me') = 'all';
begin
  if not exists (select 1 from app.staff s where s.id = p_by and s.active and coalesce((s.owner or s.role = 'admin'), false)) then
    raise exception 'Only an Admin sets Admin email rules' using errcode = '42501';
  end if;
  if v_t !~ '^[a-z0-9_.:-]{2,80}$' then raise exception 'Choose an email from the list' using errcode = '22023'; end if;
  if app.admin_email_locked(v_t) then raise exception 'This email always goes at once (security, legal, pay or receipts)' using errcode = '22023'; end if;
  if v_mode is not null and v_mode not in ('now', 'digest', 'off') then raise exception 'Choose now, daily email or off' using errcode = '22023'; end if;
  if v_all then
    if v_mode is null then delete from app.admin_email_rule where template = v_t;
    else insert into app.admin_email_rule (template, mode) values (v_t, v_mode) on conflict (template) do update set mode = excluded.mode, updated_at = now(); end if;
  else
    if v_mode is null then delete from app.admin_email_pref where staff_id = p_by and template = v_t;
    else insert into app.admin_email_pref (staff_id, template, mode) values (p_by, v_t, v_mode) on conflict (staff_id, template) do update set mode = excluded.mode, updated_at = now(); end if;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (p_by::text, 'admin_email_rule_set', v_t, jsonb_build_object('mode', v_mode, 'scope', case when v_all then 'all' else 'me' end));
  return jsonb_build_object('template', v_t, 'mode', v_mode, 'scope', case when v_all then 'all' else 'me' end);
end $$;

do $$
declare f text;
begin
  foreach f in array array['app.admin_email_locked(text)', 'app.admin_email_route(text, text, text)', 'app.admin_digest_due(timestamptz)', 'app.admin_digest_sent(uuid, bigint[])',
                           'app.admin_email_rules_read(uuid)', 'app.admin_email_rule_set(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ==================================================================== Ajar wiring
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the outbox keeps the email's code as its template, so the Admin's gate knows the kind
select pg_temp.patch_fn('app.api_notify(jsonb)'::regprocedure,
  $old$insert into app.notification_outbox (to_address, subject, html, body_text, category, unsubscribe_url, from_name, send_after)
        values (lower(r ->> 'to'), r ->> 'subject', r ->> 'html', r ->> 'text', coalesce(r ->> 'category', 'transactional'), r ->> 'unsubscribe_url',$old$,
  $new$insert into app.notification_outbox (to_address, subject, html, body_text, category, unsubscribe_url, template, from_name, send_after)
        values (lower(r ->> 'to'), r ->> 'subject', r ->> 'html', r ->> 'text', coalesce(r ->> 'category', 'transactional'), r ->> 'unsubscribe_url',
                nullif(left(r ->> 'code', 80), ''),$new$);

-- the card jobs are money too (escalated, never fixed automatically)
select pg_temp.patch_fn('app.heal_is_money(text, text, text)'::regprocedure, $old$|etransfer|card)'$old$, $new$|etransfer|card|instalment|^extensions?$|^plans$)'$new$);

-- the tick's entries (app.api): crashes, the sweep, the tick report, the engine and the Admin's daily email
create function app.api_site_error_log(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select to_jsonb(app.site_error_log(coalesce(p, '{}'::jsonb))) $$;
create function app.api_crash_todos_sweep(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select to_jsonb(app.crash_todos_sweep()) $$;
create function app.api_heal_tick_report(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.heal_tick_report(coalesce(p -> 'jobs', '[]'::jsonb)) $$;
create function app.api_job_heal(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.job_heal() $$;
create function app.api_admin_digest_due(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select coalesce((select jsonb_agg(to_jsonb(d)) from app.admin_digest_due() d), '[]'::jsonb) $$;
create function app.api_admin_digest_sent(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select to_jsonb(app.admin_digest_sent((p ->> 'staff_id')::uuid, array(select jsonb_array_elements_text(coalesce(p -> 'ids', '[]'::jsonb))::bigint))) $$;
insert into app.api_allow (name) values ('site_error_log'), ('crash_todos_sweep'), ('heal_tick_report'), ('job_heal'), ('admin_digest_due'), ('admin_digest_sent');

-- the Admin's entries (app.door, which checks the Admin, sets app.staff_id and audits each change)
create function app.d_self_healing(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.heal_status(current_setting('app.staff_id')::uuid, coalesce(p, '{}'::jsonb)) $$;
create function app.d_heal_resolve(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.heal_resolve(current_setting('app.staff_id')::uuid, p) $$;
create function app.d_heal_save_fix(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.heal_save_fix(current_setting('app.staff_id')::uuid, p) $$;
create function app.d_heal_playbook_toggle(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.heal_playbook_toggle(current_setting('app.staff_id')::uuid, p) $$;
create function app.d_email_rules(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.admin_email_rules_read(current_setting('app.staff_id')::uuid) $$;
create function app.d_email_rule_set(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.admin_email_rule_set(current_setting('app.staff_id')::uuid, p) $$;
insert into app.door_allow (call, name) values ('admin_read', 'self_healing'), ('admin_do', 'heal_resolve'), ('admin_do', 'heal_save_fix'), ('admin_do', 'heal_playbook_toggle'),
  ('admin_read', 'email_rules'), ('admin_do', 'email_rule_set');
insert into app.door_area (name, area) values ('self_healing', 'settings'), ('heal_resolve', 'settings'), ('heal_save_fix', 'settings'), ('heal_playbook_toggle', 'settings'),
  ('email_rules', 'settings'), ('email_rule_set', 'settings') on conflict do nothing;

-- grants: the server role reaches nothing new directly (only through app.api and app.door)
do $$
declare f regprocedure; t text;
begin
  foreach t in array array['site_error', 'crash_group', 'heal_setting', 'heal_action', 'heal_playbook', 'heal_incident', 'heal_attempt', 'heal_request',
                           'heal_server_state', 'heal_tick_run', 'heal_rerun', 'admin_email_rule', 'admin_email_pref', 'admin_digest_line', 'admin_email_sent'] loop
    execute format('revoke all on app.%I from service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and (p.proname like 'heal\_%' or p.proname like 'api\_heal\_%' or p.proname like 'd\_heal\_%'
              or p.proname in ('job_heal', 'error_signature', 'crash_todo_write', 'site_error_log', 'crash_todos_sweep', 'site_errors_read', 'admin_email_locked', 'admin_email_route',
                'admin_email_gate', 'admin_digest_due', 'admin_digest_sent', 'admin_email_rules_read', 'admin_email_rule_set', 'api_site_error_log', 'api_crash_todos_sweep',
                'api_job_heal', 'api_admin_digest_due', 'api_admin_digest_sent', 'd_self_healing', 'd_email_rules', 'd_email_rule_set')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'heal_agent') then
    grant execute on function app.heal_agent_tick(jsonb) to heal_agent;
    grant execute on function app.heal_agent_done(jsonb) to heal_agent;
  end if;
end $$;

-- the staff emails an Admin gets at once (each Admin may change their own): disputes, failed payments, refunds to approve,
-- site health, privacy deadlines, access changes, late returns, claims, stuck orders, and the morning summary (one a day)
insert into app.admin_email_rule (template, mode, label) values
  ('staff_dispute_opened', 'now', 'A card dispute was opened'),
  ('staff_payment_failed', 'now', 'A card was declined'),
  ('staff_instalment_failed', 'now', 'A monthly payment failed'),
  ('staff_refund_approval', 'now', 'A refund waits for your approval'),
  ('staff_site_health', 'now', 'Site health'),
  ('staff_digest', 'now', 'The morning summary'),
  ('staff_privacy_request', 'now', 'A privacy request'),
  ('staff_privacy_due', 'now', 'A privacy request is due soon'),
  ('staff_access_changed', 'now', 'Your access changed'),
  ('staff_late_return_alert', 'now', 'A late return'),
  ('staff_claim_opened', 'now', 'A new claim'),
  ('staff_sale_stuck', 'now', 'An order is not handed over')
on conflict (template) do nothing;

update app.schema_marker set version = 88, applied_at = now();
