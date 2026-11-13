-- from @almash/kit src/sql/gsc.sql.tmpl (see packages/kit/VENDORED_FROM)
-- Search Console tables and vault helpers for a business database. Copy into the business's next migration
-- (NNNN_search_console.sql). Replace app.staff with the table staff ids live in (or drop connected_by's foreign key).
-- The site reads Search Console once a day (seo/gsc-sync.ts): Search Analytics by page and by page and query for the last
-- 28 days, the sitemap submission and URL Inspection of pages with no impressions. The refresh token lives in the vault
-- only. Nothing here is readable by browsers: the server job uses the service role and the admin portal reads
-- through the door.
set local check_function_bodies = off;

create table if not exists app.gsc_link (
  id              boolean primary key default true check (id),
  status          text not null default 'not_connected' check (status in ('not_connected', 'connected', 'error')),
  account_email   text,
  property        text check (property is null or length(property) <= 300),
  connected_at    timestamptz,
  connected_by    uuid references app.staff (id) on delete set null,
  last_attempt_at timestamptz,
  last_sync_at    timestamptz,
  last_sync_day   date,
  last_error      text,
  last_error_at   timestamptz,
  window_start    date,
  window_end      date,
  clicks          bigint not null default 0 check (clicks >= 0),
  impressions     bigint not null default 0 check (impressions >= 0),
  ctr             numeric,
  position        numeric,
  sitemap_path    text,
  sitemap_at      timestamptz,
  sitemap_error   text,
  inspected_last  integer not null default 0 check (inspected_last >= 0),
  updated_at      timestamptz not null default now()
);
insert into app.gsc_link (id) values (true) on conflict do nothing;
create index if not exists gsc_link_connected_by on app.gsc_link (connected_by);

create table if not exists app.gsc_page_totals (
  path         text primary key check (path ~ '^/[^ ]*$' and length(path) <= 500),
  clicks       integer not null default 0 check (clicks >= 0),
  impressions  integer not null default 0 check (impressions >= 0),
  ctr          numeric,
  position     numeric,
  window_start date not null,
  window_end   date not null,
  stored_at    timestamptz not null default now()
);

create table if not exists app.gsc_page_queries (
  page         text not null check (page ~ '^/[^ ]*$' and length(page) <= 500),
  query        text not null check (length(query) between 1 and 300),
  clicks       integer not null default 0 check (clicks >= 0),
  impressions  integer not null default 0 check (impressions >= 0),
  ctr          numeric,
  position     numeric,
  window_start date not null,
  window_end   date not null,
  stored_at    timestamptz not null default now(),
  primary key (page, query)
);
create index if not exists gsc_page_queries_query on app.gsc_page_queries (query);

create table if not exists app.gsc_url_inspection (
  path           text primary key check (path ~ '^/[^ ]*$'),
  state          text not null,
  bucket         text not null check (bucket in ('indexed', 'crawled', 'discovered', 'unknown', 'other')),
  sitemap        text,
  last_crawl     timestamptz,
  inspected_at   timestamptz not null default now(),
  pings          integer not null default 0 check (pings >= 0),
  next_ping_at   timestamptz
);

-- Pages worth writing again: ranking at position 8 to 20, or shown at least 50 times with a click rate under 1%.
-- A business with a copy queue fills this from the daily sync (seo/gsc-plan.ts decides); one without may drop it.
create table if not exists app.gsc_rewrite_queue (
  id          bigint generated always as identity primary key,
  ref         text not null check (length(ref) between 1 and 200),
  path        text not null check (path ~ '^/[^ ]*$' and length(path) <= 500),
  reason      text not null check (reason in ('position', 'low_ctr')),
  clicks      integer not null default 0 check (clicks >= 0),
  impressions integer not null default 0 check (impressions >= 0),
  ctr         numeric,
  position    numeric,
  queries     jsonb not null default '[]'::jsonb check (jsonb_typeof(queries) = 'array'),
  status      text not null default 'queued' check (status in ('queued', 'written', 'dropped')),
  queued_at   timestamptz not null default now(),
  queued_day  date not null,
  done_at     timestamptz
);
create index if not exists gsc_rewrite_queue_ref on app.gsc_rewrite_queue (ref, queued_at desc);
create index if not exists gsc_rewrite_queue_day on app.gsc_rewrite_queue (queued_day);

do $$
declare t text;
begin
  foreach t in array array['gsc_link', 'gsc_page_totals', 'gsc_page_queries', 'gsc_url_inspection', 'gsc_rewrite_queue'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant all on app.%I to service_role', t);
  end loop;
end $$;

create or replace function app.gsc_token_set(p_token text) returns void
language plpgsql security definer set search_path = public, app as $$
declare v_id uuid;
begin
  if to_regnamespace('vault') is null then
    if p_token is null then return; end if;
    raise exception 'The vault is not available on this database' using errcode = '55000';
  end if;
  execute 'select id from vault.secrets where name = $1' into v_id using 'google_search_console_refresh_token';
  if p_token is null then
    if v_id is not null then execute 'delete from vault.secrets where id = $1' using v_id; end if;
  elsif v_id is null then
    execute 'select vault.create_secret($1, $2, $3)' using p_token, 'google_search_console_refresh_token', 'Google Search Console for the daily SEO sync';
  else
    execute 'select vault.update_secret($1, $2)' using v_id, p_token;
  end if;
end $$;

create or replace function app.gsc_token() returns text
language plpgsql stable security definer set search_path = public, app as $$
declare v text;
begin
  if to_regnamespace('vault') is null then return null; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1' into v using 'google_search_console_refresh_token';
  return v;
end $$;
revoke all on function app.gsc_token_set(text), app.gsc_token() from public, anon, authenticated;
grant execute on function app.gsc_token_set(text), app.gsc_token() to service_role;
update app.schema_marker set version = 6, applied_at = now();
