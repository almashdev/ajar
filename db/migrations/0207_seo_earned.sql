-- 0207 Pages people found in search stay in search (almash REQ-112)
-- Pages people found in search stay in search (REQ-112). Copy into the business's next migration after search_console
-- (gsc.sql.tmpl). Replace app.gsc_page_totals with the table the daily Search Console read fills (app.gsc_page_totals).
-- A business keeps weak pages out of search with a gate (seo/quality.ts). A page search already showed people is not kept
-- out by it: a click, or 5 showings at average place 20 or better, puts the page here for good (seo/earned.ts EARNED_RULE).
-- The page and the sitemap ask app.seo_earned_paths() through seo/earned.ts. Not readable by browsers.
create table if not exists app.seo_earned (
  path        text primary key check (path ~ '^/[^ ?#]*$' and length(path) <= 500),
  clicks      integer not null default 0,
  impressions integer not null default 0,
  position    numeric,
  first_at    timestamptz not null default now(),
  last_at     timestamptz not null default now()
);
alter table app.seo_earned enable row level security;
revoke all on app.seo_earned from public, anon, authenticated, service_role; -- the trigger below runs inside app.api_gsc_finish

-- A trigger, so a business's own daily job needs no change. The best numbers of any window are kept.
create or replace function app._seo_earned_keep() returns trigger
language plpgsql set search_path = public, app, pg_temp as $$
begin
  insert into app.seo_earned as e (path, clicks, impressions, position)
  select t.path, t.clicks, t.impressions, t.position from app.gsc_page_totals t
   where t.path !~ '[?#]' and (t.clicks >= 1 or (t.impressions >= 5 and t.position <= 20))
  on conflict (path) do update set clicks = greatest(e.clicks, excluded.clicks), impressions = greatest(e.impressions, excluded.impressions),
    position = least(e.position, excluded.position), last_at = now();
  return null;
end $$;
drop trigger if exists seo_earned_keep on app.gsc_page_totals;
create trigger seo_earned_keep after insert or update on app.gsc_page_totals for each statement execute function app._seo_earned_keep();
-- the pages of the last read count from today
insert into app.seo_earned (path, clicks, impressions, position)
select t.path, t.clicks, t.impressions, t.position from app.gsc_page_totals t
 where t.path !~ '[?#]' and (t.clicks >= 1 or (t.impressions >= 5 and t.position <= 20)) on conflict do nothing;

-- The most found first, at most 5,000: what the site keeps in memory.
create function app.api_seo_earned_paths(p jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(x.path), '[]'::jsonb) from (select path from app.seo_earned order by clicks desc, impressions desc, path limit 5000) x;
$$;
revoke all on function app._seo_earned_keep(), app.api_seo_earned_paths(jsonb) from public, anon, authenticated;
insert into app.api_allow (name) values ('seo_earned_paths');

