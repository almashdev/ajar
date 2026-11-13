-- from @almash/kit src/sql/signals.sql.tmpl (see packages/kit/VENDORED_FROM)
-- Leads and visitor signals (kit/track). The browser posts to the business's own /api/track; the server inserts here
-- with the service role. Nothing identifies a person by itself: the visitor key is a salted daily hash (security/rate.ts addressKey).
create table app.visitor_signal (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  visitor    text not null,
  kind       text not null,
  path       text not null check (path ~ '^/[^ ]*$' and length(path) <= 500),
  referrer   text,
  utm        jsonb not null default '{}'::jsonb,
  detail     jsonb not null default '{}'::jsonb
);
create index visitor_signal_at on app.visitor_signal (at desc);
create index visitor_signal_visitor on app.visitor_signal (visitor, at desc);
create table app.lead (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name       text,
  email      text,
  phone      text,
  message    text,
  source     text not null default 'website',
  path       text,
  visitor    text,
  status     text not null default 'new' check (status in ('new', 'contacted', 'won', 'lost', 'spam')),
  owner_id   uuid references app.staff (id) on delete set null
);
create index lead_status on app.lead (status, created_at desc);
do $$
declare t text;
begin
  foreach t in array array['visitor_signal', 'lead'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
update app.schema_marker set version = 3, applied_at = now();
