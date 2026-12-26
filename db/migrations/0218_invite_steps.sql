-- 0218 support REQ-105: shop invitations grow from 25 to 200 a day, in office hours, stop by rate, and only a business that Boook lists
-- too waits for its turn. The owner, Dec 26: "10 a day isn't enough". Who may be invited (0200) stays. The switch stays off.
-- Test: db/tests/99_z154_trust_invites.sql, db/tests/99_zzzzzzzzzzzzzzzzzzzzz_invite_turn.sql.
-- From here to the next numbered part: @almash/kit sql/invite-who.sql.tmpl (kit 0.97.0). The text stays the same in both brands.
-- ------------------------------------------------------------------ two brands with overlapping lists (kit 0.97.0)
-- A server job (almash job ajar invites-compare, every morning) reads app.invite_domains() of both brands and gives each the hashes of the
-- other. THE BRAND WRITES that function: app.invite_domains() returns jsonb, {app.invite_domain_key(address or host): the last day it wrote
-- first to that domain, or null} for every business it lists, also one it may not write to today, and every one it wrote to in the last 40 days.
-- No name and no address leaves a brand. Copy this part unchanged: both brands must answer alike.
create table app.invite_compared (
  domain_key  text primary key check (domain_key ~ '^[0-9a-f]{64}$'),
  only_here   boolean not null,
  other_at    date,
  compared_at timestamptz not null default now()
);
create index invite_compared_at on app.invite_compared (compared_at);
alter table app.invite_compared enable row level security;
revoke all on app.invite_compared from public, anon, authenticated, service_role;
grant select on app.invite_compared to service_role;

create function app.invite_domain_key(p text) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select encode(sha256(convert_to(d, 'UTF8')), 'hex') from (select regexp_replace(regexp_replace(lower(btrim(p)), '^.*@', ''), '^www[.]', '') as d) x where d <> '' $$;

-- p_own and p_other: what app.invite_domains() of the two brands answered. The job calls 'tighten' on both brands first and 'replace' on both
-- after it: a job that fails half way leaves each brand with rules that are too strict, never with both free to write to one business.
create function app.invite_compare(p_step text, p_own jsonb, p_other jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if jsonb_typeof(p_own) is distinct from 'object' or jsonb_typeof(p_other) is distinct from 'object' or p_own = '{}'::jsonb or p_other = '{}'::jsonb then
    raise exception 'A list of domains is missing or empty.' using errcode = '22023'; end if;
  if p_step = 'tighten' then
    -- the first time: from here on a domain this brand adds waits, also when 'replace' never comes
    if not exists (select from app.invite_compared) then insert into app.invite_compared (domain_key, only_here) select k, false from jsonb_object_keys(p_own) k; end if;
    update app.invite_compared c set only_here = false, other_at = greatest(c.other_at, (p_other ->> c.domain_key)::date) where p_other ? c.domain_key;
  elsif p_step = 'replace' then
    delete from app.invite_compared where true;
    insert into app.invite_compared (domain_key, only_here, other_at) select k, not (p_other ? k), (p_other ->> k)::date from jsonb_object_keys(p_own) k;
  else raise exception 'The step is tighten or replace.' using errcode = '22023'; end if;
  return (select jsonb_build_object('domains', count(*), 'both', count(*) filter (where not only_here), 'other_wrote_30_days', count(*) filter (where other_at > (now() at time zone 'America/Toronto')::date - 30)) from app.invite_compared);
end $$;

-- may this brand write first to an address today? Never within 30 days of the other brand's email. A business that only this brand lists
-- needs no turn. One that both list waits for its turn. One added after the last comparison waits for the next.
-- No comparison yet: everybody takes turns. The last one more than 7 days ago: everybody it knows takes turns.
create function app.invite_may_write(p_email text, p_second boolean, p_day date) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(case when s.at is null then app.invite_turn(p_email, p_second, p_day) when c.domain_key is null or c.other_at > p_day - 30 then false
      when c.only_here and s.at > now() - interval '7 days' then true else app.invite_turn(p_email, p_second, p_day) end, false)
    from (select max(compared_at) as at from app.invite_compared) s left join app.invite_compared c on c.domain_key = app.invite_domain_key(p_email) $$;

-- how many first emails may leave today: p_start on the first day, doubled after each day on which some really went out, never above p_cap
create function app.invite_step(p_start integer, p_days_before integer, p_cap integer) returns integer language sql immutable set search_path = pg_catalog, pg_temp as $$
  select greatest(least(coalesce(p_start, 0)::numeric * power(2::numeric, least(greatest(coalesce(p_days_before, 0), 0), 12)), coalesce(p_cap, 0)), 0)::integer $$;
revoke all on function app.invite_domain_key(text), app.invite_compare(text, jsonb, jsonb), app.invite_may_write(text, boolean, date), app.invite_step(integer, integer, integer) from public, anon, authenticated;
grant execute on function app.invite_domain_key(text), app.invite_compare(text, jsonb, jsonb), app.invite_may_write(text, boolean, date), app.invite_step(integer, integer, integer) to service_role;

-- ------------------------------------------------------------------ 1. Ajar's list, for the comparison
-- both the address and the website: a shop may write from another host than its page
create function app.invite_domains() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with d as (select app.invite_domain_key(x.at) as k, (m.invited_at at time zone 'America/Toronto')::date as wrote
      from app.source_business b left join app.source_claim_mail m on m.business_id = b.id, lateral (values (m.to_email), (app.biz_claim_host(b.website))) x (at)
     where b.listed or m.invited_at > now() - interval '40 days')
  select coalesce(jsonb_object_agg(k, wrote), '{}'::jsonb) from (select k, max(wrote) as wrote from d where k is not null group by k) x $$;
revoke all on function app.invite_domains() from public, anon, authenticated;
grant execute on function app.invite_domains() to service_role;

-- ------------------------------------------------------------------ 2. how many, when, and to whom
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
-- 25, 50, 100, then 200 a day: a day counts only when invitations really went out on it
update app.setting set value = case key when 'invite_daily_cap' then '200' else '25' end::jsonb, updated_at = now() where key in ('invite_daily_cap', 'invite_warm_start');
update app.setting set label = 'Shop invitations: how many on the first day (twice as many after each day with invitations, up to the daily limit)' where key = 'invite_warm_start';
delete from app.setting where key = 'invite_warm_days';
insert into app.setting (key, value, label, grp, is_public) values
  ('invite_from_hour', '9', 'Shop invitations: the hour of the day they start to go out (0 to 23, Toronto time)', 'sourcing', false),
  ('invite_to_hour', '17', 'Shop invitations: the hour they end for the day (1 to 24, Toronto time)', 'sourcing', false);
create or replace function app.invite_room_today() returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select app.invite_step(app.setting_int('invite_warm_start'), (select count(distinct (sent_at at time zone 'America/Toronto')::date)::integer from app.source_claim_mail
    where (sent_at at time zone 'America/Toronto')::date < (now() at time zone 'America/Toronto')::date), app.setting_int('invite_daily_cap')) $$;
select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, $o$then 'bounce and complaint reports are not connected' end;$o$, $n$then 'bounce and complaint reports are not connected'
    when extract(hour from now() at time zone 'America/Toronto') < app.setting_int('invite_from_hour') or extract(hour from now() at time zone 'America/Toronto') >= app.setting_int('invite_to_hour') then 'outside the hours for invitations' end;$n$);
select pg_temp.patch_fn(f, 'app.invite_turn(', 'app.invite_may_write(') from unnest(array['app.source_claim_release(jsonb)', 'app.invite_counts()']::regprocedure[]) f;

-- An invitation leaves on the day it was released or not at all: after a pause or a fault with the email service, yesterday's do not go out
-- beside today's, and none goes out weeks after its turn. It is held again, as if it was never released: nothing was sent.
create function app.invite_take_back() returns void language sql security definer set search_path = app, pg_temp as $$
  with o as (update app.notification_outbox set status = 'suppressed', last_error = 'not sent on its day' where template = 'business_claim_invite' and status = 'queued'
      and (created_at at time zone 'America/Toronto')::date < (now() at time zone 'America/Toronto')::date returning to_address)
  update app.source_claim_mail set status = 'held', released_at = null, invited_at = null where status = 'queued' and invited_at is not null and sent_at is null and to_email in (select to_address from o) $$;
revoke all on function app.invite_take_back() from public, anon, authenticated;
select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, $o$  c := app.invite_counts();$o$, $n$  perform app.invite_take_back();
  c := app.invite_counts();$n$);
select pg_temp.patch_fn('app.api_outbox_due(jsonb)'::regprocedure, $o$coalesce(app.setting_bool('sourced_claim_email_on'), false))$o$,
  $n$coalesce(app.setting_bool('sourced_claim_email_on'), false) and (created_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date)$n$);

-- ------------------------------------------------------------------ 3. the stop, the same as Boook's
-- complaints: Amazon asks for fewer than 1 in 1,000, so up to 1,000 sent the first one ends it, as before. Returned: more than 3 in 100,
-- and at least 3, of the last 100 or of all since then: some mailboxes answer only hours later. An Admin who turns it on again starts a new count, as before.
create or replace function app.invite_stop() returns text language sql stable security definer set search_path = app, pg_temp as $$
  with s as (select updated_at from app.setting where key = 'sourced_claim_email_on'),
    m as (select x.bounced_at >= s.updated_at as back, x.sent_at >= s.updated_at as since, row_number() over (order by x.sent_at desc) as n from app.source_claim_mail x, s where x.sent_at is not null),
    r as (select count(*) as sent, count(*) filter (where back) as back from m where n <= 100 union all select count(*), count(*) filter (where back) from m where since)
  select case when (select count(*) from app.source_claim_mail, s where complained_at >= s.updated_at) > (select count(*) / 1000 from app.source_claim_mail where sent_at is not null) then 'a shop marked an invitation as unwanted'
    when exists (select from r where r.back >= 3 and r.back * 100 > r.sent * 3) then 'more than 3 in 100 invitations came back' end $$;

update app.schema_marker set version = 218, applied_at = now();
