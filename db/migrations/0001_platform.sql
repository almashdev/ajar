-- from @almash/kit src/sql/platform.sql.tmpl (see packages/kit/VENDORED_FROM)
-- The platform tables every Almash business database carries (spec sections 3, 6, 7, 9). First migration of a new
-- business, after the app schema exists. ajar is the slug, 1 the number of the newest migration
-- (each later migration ends with: update app.schema_marker set version = NNNN, applied_at = now();).
create schema if not exists app;

-- Schema marker: /api/health reports it; the deploy refuses to serve when it differs from the build's.
create table app.schema_marker (
  id         boolean primary key default true check (id),
  version    integer not null,
  applied_at timestamptz not null default now()
);
insert into app.schema_marker (version) values (1);

-- Staff: one row per person who may sign in, keyed by the hub's subject id. Roles are the business's own list.
create table app.staff (
  id         uuid primary key,
  email      text not null unique check (email = lower(email)),
  name       text not null,
  role       text not null,
  owner      boolean not null default false,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);

-- Sessions the hub or an admin ended: the business checks this on every request (spec 6.5).
create table app.revoked_sessions (
  sid        text primary key,
  revoked_at timestamptz not null default now(),
  reason     text
);

-- SSO assertions already used: a jti is accepted once (spec 6.4 step 7). Rows older than 10 minutes are deleted by the tick.
create table app.sso_jti (
  jti        text primary key,
  expires_at timestamptz not null
);
create index sso_jti_expires on app.sso_jti (expires_at);
create function app.sso_jti_remember(p_jti text, p_expires timestamptz) returns boolean
language plpgsql security definer set search_path = app as $$
begin
  delete from app.sso_jti where expires_at < now();
  insert into app.sso_jti (jti, expires_at) values (p_jti, p_expires);
  return true;
exception when unique_violation then return false;
end $$;

-- The break-glass admin (spec 6.6): a local account used only while the hub is unreachable; every use is in the audit log.
create table app.local_admin (
  id            boolean primary key default true check (id),
  password_hash text,
  totp_secret   text,
  enabled       boolean not null default false,
  updated_at    timestamptz not null default now()
);
insert into app.local_admin (id) values (true);

-- Audit log: append only. Staff actions, sign-ins, refusals, exports. No personal data beyond ids and short labels.
create table app.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      text not null,
  action     text not null,
  subject    text,
  detail     jsonb not null default '{}'::jsonb
);
create index audit_log_at on app.audit_log (at desc);
create index audit_log_actor on app.audit_log (actor, at desc);
create function app.audit_log_no_change() returns trigger language plpgsql as $$ begin raise exception 'The audit log cannot be changed.'; end $$;
create trigger audit_log_no_update before update or delete on app.audit_log for each row execute function app.audit_log_no_change();

-- Email outbox (kit/email outbox.ts reads due rows, the minute tick sends, results are written back).
create table app.notification_outbox (
  id              uuid primary key default gen_random_uuid(),
  to_address      text not null,
  subject         text not null,
  html            text not null,
  body_text       text not null,
  category        text not null check (category in ('transactional', 'marketing', 'staff')),
  status          text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'suppressed')),
  attempts        integer not null default 0,
  send_after      timestamptz not null default now(),
  unsubscribe_url text,
  provider        text,
  message_id      text,
  last_error      text,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz
);
create index notification_outbox_due on app.notification_outbox (send_after) where status = 'queued';
create table app.email_suppression (
  address    text primary key check (address = lower(address)),
  reason     text not null check (reason in ('bounce', 'complaint', 'unsubscribe')),
  created_at timestamptz not null default now()
);

-- Rate limits (kit/security rate.ts calls app.rate_check).
create table app.rate_limit_hits (
  key           text not null,
  window_start  timestamptz not null,
  window_length interval not null,
  hits          integer not null default 0,
  last_hit_at   timestamptz not null default now(),
  primary key (key, window_start)
);
create index rate_limit_hits_age_idx on app.rate_limit_hits (window_start);
create function app.rate_limit(p_key text, p_max integer, p_window interval) returns boolean
language plpgsql security definer set search_path = app as $$
declare
  v_secs bigint := greatest(1, extract(epoch from p_window)::bigint);
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / v_secs) * v_secs);
  v_hits integer;
begin
  insert into app.rate_limit_hits as h (key, window_start, window_length, hits) values (p_key, v_start, p_window, 1)
  on conflict (key, window_start) do update set hits = h.hits + 1, last_hit_at = now()
  returning h.hits into v_hits;
  return v_hits <= p_max;
end $$;
create function app.rate_check(p_key text, p_max integer, p_window text) returns boolean
language sql security definer set search_path = app as $$ select app.rate_limit(p_key, p_max, p_window::interval) $$;
create function app.rate_limit_purge() returns integer language sql security definer set search_path = app as $$
  with d as (delete from app.rate_limit_hits where window_start < now() - interval '2 days' returning 1) select count(*)::integer from d $$;

-- Live topics (kit/live): one counter per topic; a write bumps it, a screen asks for the ones it shows.
create table app.live_topic (topic text primary key, version bigint not null default 0, bumped_at timestamptz not null default now());
create function app.live_bump(p_topics text[]) returns void language sql security definer set search_path = app as $$
  insert into app.live_topic as t (topic, version) select unnest(p_topics), 1
  on conflict (topic) do update set version = t.version + 1, bumped_at = now() $$;

-- Nothing here is reachable from a browser role.
do $$
declare t text;
begin
  foreach t in array array['schema_marker', 'staff', 'revoked_sessions', 'sso_jti', 'local_admin', 'audit_log', 'notification_outbox', 'email_suppression', 'rate_limit_hits', 'live_topic'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on function app.sso_jti_remember(text, timestamptz), app.rate_limit(text, integer, interval), app.rate_check(text, integer, text), app.rate_limit_purge(), app.live_bump(text[]) from public, anon, authenticated;
