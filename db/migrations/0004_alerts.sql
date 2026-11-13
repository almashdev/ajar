-- from @almash/kit src/sql/alerts.sql.tmpl (see packages/kit/VENDORED_FROM)
-- Alerts, the owner's to-do list and the activity feed (kit/alerts). Staff read them through app.door.
create table app.alert (
  id           uuid primary key default gen_random_uuid(),
  staff_id     uuid not null references app.staff (id) on delete cascade,
  code         text not null,
  tier         text not null check (tier in ('urgent', 'normal', 'digest')),
  title        text not null,
  body         text,
  url          text not null default '/',
  grp          text not null default 'general',
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  snoozed_until timestamptz
);
create index alert_staff_unread on app.alert (staff_id, created_at desc) where read_at is null;
create table app.alert_prefs (
  staff_id     uuid primary key references app.staff (id) on delete cascade,
  quiet_on     boolean not null default true,
  quiet_from   integer not null default 1260 check (quiet_from between 0 and 1439),
  quiet_until  integer not null default 480 check (quiet_until between 0 and 1439),
  focus_until  timestamptz
);
create table app.alert_rule (
  rule     text primary key,
  label    text not null,
  grp      text not null,
  who      text[] not null,
  tier     text not null check (tier in ('urgent', 'normal', 'digest')),
  topic    text not null,
  enabled  boolean not null default true,
  fixed    boolean not null default false,
  hint     text
);
create table app.todo (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  due           date,
  priority      integer not null default 2 check (priority between 1 and 3),
  done_at       timestamptz,
  snoozed_until timestamptz,
  source        text,
  created_at    timestamptz not null default now()
);
create table app.activity (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  kind       text not null,
  summary    text not null,
  url        text,
  actor      text
);
create index activity_at on app.activity (at desc);
do $$
declare t text;
begin
  foreach t in array array['alert', 'alert_prefs', 'alert_rule', 'todo', 'activity'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
update app.schema_marker set version = 4, applied_at = now();
