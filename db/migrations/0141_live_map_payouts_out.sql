-- 0141: the Live map, and a way out for a payout that does not go (REQ-112, REQ-088).
--   1. Admin, Support and Marketing see who is on the site now, today and in the last 7 days on a street map, with the leads and
--      the rentals and sales of the week. Kit 0.54.0 sql/live-map.sql.tmpl. A place is rounded to about 1 km, no name, email or
--      address is kept, and a visit goes after 8 days (the minute tick's live_map job).
--   2. An Admin releases or cancels a payout that failed, was tried, is on hold, or was not approved in Airwallex, on Payout
--      approvals. Until now no screen could cancel one, and a transfer Airwallex refused to approve had no way back.
--   3. The hand To do "Pay out by e-Transfer": closing it never marks a payout Airwallex may hold as sent, and a payout that was
--      held and then released is asked for again.
-- Tests: db/tests/99_zzzzz_live_map.sql, db/tests/99_payouts_way_out.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ==================================================================== 1. the Live map
-- A lead, a rent request and a sale. The title is what was asked for, never a person's name; a rental stands at its listing's place.
create function app.live_map_pins(p_from timestamptz) returns table (id text, kind text, at timestamptz, level text, visitor text, title text, href text, source text,
  lat double precision, lng double precision, city text, region text, country text)
language sql stable security definer set search_path = app, pg_temp as $$
  select l.id::text, 'lead', l.created_at, case when exists (select 1 from app.visitor_hot h where h.visitor = l.visitor and h.level = 'hot') then 'hot' else 'warm' end, l.visitor,
         case l.form when 'contact' then 'Contact form' when 'missed_call' then 'Missed call' else upper(left(l.form, 1)) || replace(substr(l.form, 2), '_', ' ') end,
         '/staff/leads/' || l.id, null::text, null::double precision, null::double precision, null::text, null::text, null::text
    from app.lead l where l.created_at >= p_from and l.merged_into is null and l.status not in ('spam', 'merged')
  union all
  select q.id::text, 'order', q.created_at, null, null, i.title, '/staff/requests/' || q.id, null, c.lat, c.lng, c.name, c.region, c.country
    from app.rent_request q join app.listing i on i.id = q.listing_id left join app.place c on c.id = i.place_id
   where q.created_at >= p_from and q.status not in ('declined', 'cancelled', 'expired')
  union all
  select o.id::text, 'order', o.created_at, null, null, 'Sale: ' || o.title, '/staff/sales', null, c.lat, c.lng, c.name, c.region, c.country
    from app.sale_order o join app.listing i on i.id = o.listing_id left join app.place c on c.id = i.place_id
   where o.created_at >= p_from and o.paid_at is not null and o.status <> 'cancelled' $$;

create table app.visit_live (
  id         bigint generated always as identity primary key,
  session    text not null check (session ~ '^[A-Za-z0-9_-]{8,64}$'),
  visitor    text not null check (visitor ~ '^[A-Za-z0-9_-]{8,64}$'),
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  ended_at   timestamptz,
  path       text not null check (path ~ '^/[^?#[:space:]]*$' and length(path) <= 300),
  source     text check (source ~ '^[a-z0-9_]{1,20}$'),
  device     text check (device in ('phone', 'tablet', 'desktop')),
  country    text check (country ~ '^[A-Z]{2}$'),
  region     text check (region ~ '^[A-Z0-9]{1,3}$'),
  city       text check (length(city) <= 80),
  lat        numeric(5, 2) check (lat between -90 and 90),
  lng        numeric(5, 2) check (lng between -180 and 180),
  pages      integer not null default 1,
  check ((lat is null) = (lng is null))
);
create index visit_live_session on app.visit_live (session, last_seen desc);
create index visit_live_visitor on app.visit_live (visitor, last_seen desc);
create index visit_live_seen on app.visit_live (last_seen desc);
comment on table app.visit_live is 'The Live map: one visit (a new one after 30 quiet minutes). The visitor key is the daily anonymous hash; the place is rounded to 0.01 degree (about 1 km). Deleted after 8 days.';
alter table app.visit_live enable row level security;
revoke all on app.visit_live from public, anon, authenticated;
grant select on app.visit_live to service_role;

-- One sign of life from a page: event page (opened), beat (still open, every 45 seconds) or end (closed). Called by the brand's
-- beacon route after the bot check; false when it was not kept. One address starts at most 40 visits and opens 600 pages an hour.
create function app.visit_seen(p jsonb) returns boolean
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_session text := p ->> 'session';
  v_visitor text := p ->> 'visitor';
  v_event text := coalesce(p ->> 'event', 'page');
  v_path text := regexp_replace(split_part(split_part(coalesce(p ->> 'path', ''), '?', 1), '#', 1), '/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24,})', '/private', 'gi');
  v_lat numeric := case when p ->> 'lat' ~ '^-?\d{1,2}(\.\d+)?$' then round((p ->> 'lat')::numeric, 2) end;
  v_lng numeric := case when p ->> 'lng' ~ '^-?\d{1,3}(\.\d+)?$' then round((p ->> 'lng')::numeric, 2) end;
  r app.visit_live;
begin
  if v_event not in ('page', 'beat', 'end') or v_session is null or v_visitor is null
     or v_session !~ '^[A-Za-z0-9_-]{8,64}$' or v_visitor !~ '^[A-Za-z0-9_-]{8,64}$' then return false; end if;
  v_path := left(v_path, 300);
  if v_path !~ '^/[^?#[:space:]]*$' then v_path := null; end if;
  if v_lat is null or v_lng is null or abs(v_lat) > 90 or abs(v_lng) > 180 then v_lat := null; v_lng := null; end if;
  perform pg_advisory_xact_lock(hashtextextended('visit:' || v_session, 0));
  select * into r from app.visit_live where session = v_session and visitor = v_visitor and last_seen > now() - interval '30 minutes' order by last_seen desc limit 1;
  if v_event = 'end' then
    if r.id is null or r.ended_at is not null then return false; end if;
    update app.visit_live set ended_at = now(), last_seen = now() where id = r.id;
    perform app.live_bump(array['visitors']);
    return true;
  end if;
  if r.id is null then
    if v_path is null or not app.rate_limit('visit-new:' || v_visitor, 40, interval '1 hour') then return false; end if;
    insert into app.visit_live (session, visitor, path, source, device, country, region, city, lat, lng) values (v_session, v_visitor, v_path,
      case when p ->> 'source' ~ '^[a-z0-9_]{1,20}$' then p ->> 'source' end, case when p ->> 'device' in ('phone', 'tablet', 'desktop') then p ->> 'device' end,
      case when p ->> 'country' ~ '^[A-Z]{2}$' then p ->> 'country' end, case when p ->> 'region' ~ '^[A-Z0-9]{1,3}$' then p ->> 'region' end,
      nullif(left(btrim(p ->> 'city'), 80), ''), v_lat, v_lng);
    perform app.live_bump(array['visitors']);
    return true;
  end if;
  -- a beat: at most one write in 15 seconds, and it says nothing new unless the person had left the map
  if v_event = 'beat' then
    if r.ended_at is null and r.last_seen > now() - interval '15 seconds' then return true; end if;
    update app.visit_live set last_seen = now(), ended_at = null where id = r.id;
    if r.ended_at is not null or r.last_seen < now() - interval '2 minutes' then perform app.live_bump(array['visitors']); end if;
    return true;
  end if;
  if not app.rate_limit('visit:' || v_visitor, 600, interval '1 hour') then return false; end if;
  update app.visit_live set last_seen = now(), ended_at = null, path = coalesce(v_path, path), pages = pages + 1,
    lat = coalesce(lat, v_lat), lng = case when lat is null then v_lng else lng end, city = coalesce(city, nullif(left(btrim(p ->> 'city'), 80), '')) where id = r.id;
  perform app.live_bump(array['visitors']);
  return true;
end $$;

-- What the map shows. No sign-in check here: for the brand's own internal route to the hub (signed there), never a browser's.
create function app.live_map_data() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  with
  tz as (select ((now() at time zone 'America/Toronto')::date) as today),
  span as (select (today - 6)::timestamp at time zone 'America/Toronto' as from_at, today from tz),
  v as materialized (select x.*, (x.ended_at is null and x.last_seen > now() - interval '2 minutes') as live from app.visit_live x, span where x.last_seen >= span.from_at),
  person as materialized (select distinct on (visitor) * from v order by visitor, live desc, last_seen desc),
  mine as materialized (select * from (select m.*, row_number() over (partition by m.kind, m.id) as n from app.live_map_pins((select from_at from span)) m where m.kind in ('lead', 'order')) q where q.n = 1 order by q.at desc nulls last limit 400),
  pins as (
    select m.kind || ':' || m.id as id, m.kind, coalesce(round(m.lat::numeric, 2), p.lat) as lat, coalesce(round(m.lng::numeric, 2), p.lng) as lng,
      case when m.lat is null then p.city else m.city end as city, case when m.lat is null then p.region else m.region end as region, case when m.lat is null then p.country else m.country end as country,
      case when m.level in ('hot', 'warm', 'cool') then m.level end as level, coalesce(p.live, false) and row_number() over (partition by m.visitor order by m.at desc nulls last, m.id) = 1 as live, p.path, left(m.title, 120) as title,
      case when m.href ~ '^/[^/\\]' then m.href end as href, extract(epoch from (case when p.live then now() else p.last_seen end) - p.first_seen)::integer as seconds, p.device,
      coalesce(m.source, p.source) as source, m.at, 0 as ord
      from mine m left join person p on p.visitor = m.visitor
    union all
    select * from (
      select 'visit:' || p.id, 'visitor', p.lat, p.lng, p.city, p.region, p.country, null, p.live, p.path, null, null,
        extract(epoch from (case when p.live then now() else p.last_seen end) - p.first_seen)::integer, p.device, p.source, p.last_seen, 1
        from person p where not exists (select 1 from mine m where m.visitor = p.visitor) order by p.live desc, p.last_seen desc limit 600) q)
  select jsonb_build_object('at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'stale', false,
    'live_now', (select count(distinct visitor) from v where live),
    'today', (select count(distinct visitor) from v, span where (v.last_seen at time zone 'America/Toronto')::date = span.today),
    'days', (select jsonb_agg(jsonb_build_object('day', d.day, 'n', d.n) order by d.day) from (
               select g::date as day, count(distinct v.visitor) as n from span, generate_series(span.today - 6, span.today, interval '1 day') g
                 left join v on (v.last_seen at time zone 'America/Toronto')::date = g::date group by 1) d),
    'unplaced', (select count(*) from pins where lat is null or lng is null),
    'pins', coalesce((select jsonb_agg(to_jsonb(pins) - 'ord' order by live desc, ord, at desc nulls last) from pins), '[]'::jsonb))
$$;

-- The staff read: {by, aal}. The database checks the person again, whatever the route did.
create function app.live_map(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if p ->> 'aal' is distinct from 'aal2' then raise exception 'Confirm your second step to continue.' using errcode = '42501'; end if;
  if not exists (select 1 from app.staff s where s.id::text = p ->> 'by' and s.active and (s.owner or not exists (select 1 from app.staff_permission x where x.staff_id = s.id and x.area = 'users' and x.level = 'none')) and ((s.role = 'admin' or s.owner) or s.role in ('support', 'marketing'))) then
    raise exception 'You do not have access.' using errcode = '42501';
  end if;
  return app.live_map_data();
end $$;

-- The brand's daily job: visits older than 8 days go. Returns how many.
create function app.visit_live_purge() returns integer
language sql security definer set search_path = app, pg_temp as $$
  with d as (delete from app.visit_live where last_seen < now() - interval '8 days' returning 1) select count(*)::integer from d $$;

do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('visit_seen', 'live_map_pins', 'live_map_data', 'live_map', 'visit_live_purge') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;

-- ==================================================================== 2. a payout that does not go: release it or cancel it
-- Sent, and Airwallex did not approve the transfer: no money moved, and it can still be approved there until it is cancelled there.
create function app.payout_awx_back(o app.payout) returns boolean language sql immutable set search_path = pg_catalog, pg_temp as $$
  select o.status = 'sent' and o.transfer_id not like 'manual:%' and coalesce(o.awx_status, '') in ('APPROVAL_REJECTED', 'APPROVAL_BLOCKED', 'APPROVAL_RECALLED')
$$;
--   Tried, no answer kept: a release looks the first try up under the same request id, so it needs nothing. A cancel needs the
--     tick that Airwallex has no transfer with that request id.
--   Sent, not approved in Airwallex: both need the tick that the transfer was cancelled there; the next try has a new request id.
-- p: id, reason (a cancel says why), checked (the tick).
create function app.payout_out(p jsonb, p_cancel boolean) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare y app.payout; v_why text := nullif(left(btrim(coalesce(p ->> 'reason', '')), 300), ''); v_back boolean; v_checked boolean := coalesce((p ->> 'checked')::boolean, false);
begin
  perform app.need_role('admin');
  select * into y from app.payout where id = app.uuid_of(p, 'id') for update;
  if not found then raise exception 'That payout was not found.' using errcode = 'P0001'; end if;
  v_back := app.payout_awx_back(y);
  if y.status = 'sending' then raise exception 'It is being sent right now. Look again in 10 minutes.' using errcode = 'P0001'; end if;
  if not (v_back or y.status in ('failed', 'held') or (p_cancel and y.status = 'pending')) then raise exception 'This payout cannot be changed now. Load the page again.' using errcode = 'P0001'; end if;
  if p_cancel and length(coalesce(v_why, '')) < 3 then raise exception 'Write the reason.' using errcode = 'P0001'; end if;
  if v_back and not v_checked then raise exception 'Cancel the transfer % in Airwallex first, then tick the box.', y.transfer_id using errcode = 'P0001'; end if;
  if p_cancel and y.request_id is not null and not v_checked then
    raise exception 'Look in Airwallex for a transfer with the request id % first. When there is none, tick the box.', y.request_id using errcode = 'P0001';
  end if;
  if v_back or (p_cancel and y.request_id is not null) then
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'payout.airwallex_checked', y.id::text,
      jsonb_build_object('request_id', y.request_id, 'transfer_id', y.transfer_id, 'awx_status', y.awx_status, 'then', case when p_cancel then 'cancel' else 'release' end));
  end if;
  if v_back then
    update app.payout set status = 'failed', transfer_id = null, request_id = null, awx_status = null, awx_gen = awx_gen + 1, attempts = 0, sent_at = null, claimed_at = null,
        error = 'Transfer ' || y.transfer_id || ' was cancelled in Airwallex', updated_at = now() where id = y.id;
  end if;
  if p_cancel then
    perform app.payout_cancel(app.me(), y.id, v_why);
    -- the books: a payout that was posted as paid is taken back
    perform app.ledger_post('payout_cancel:' || y.id, 'payout_reversal', (now() at time zone 'America/Toronto')::date, y.reference, 'Payout for ' || y.reference || ' was cancelled',
        (select jsonb_agg(jsonb_build_object('a', l.account_code, 'party', l.party_id, 'cents', l.credit_cents - l.debit_cents)) from app.journal_line l where l.journal_id = j.id))
      from app.journal j where j.source_key = 'payout:' || y.id;
    update app.todo set done_at = now() where subject = 'payout-risk:' || y.id and done_at is null;
  else
    perform app.payout_hold(app.me(), y.id, false, v_why);
    -- the To do of a try nobody can look up yet (sending is off, no verified account) stays open
    if v_back or y.request_id is null or ((select on_ from app.payout_switch) and app.payout_bank_of(y.party_id) is not null) then perform app.payout_todos_close(y.id); end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;
create function app.d_payout_release(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.payout_out(p, false) $$;
create function app.d_payout_cancel(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.payout_out(p, true) $$;
insert into app.door_allow (name, call) values ('payout_release', 'admin_do'), ('payout_cancel', 'admin_do');
insert into app.door_area (name, area) select n, 'payments' from unnest(array['payout_release', 'payout_cancel']) n on conflict do nothing;

-- the page lists every payout with a way out: failed, on hold, tried and unsure, stopped by a refund or a dispute, not approved
select pg_temp.patch_fn('app.d_payout_approvals(jsonb)'::regprocedure, $old$'error', y.error) order by$old$,
  $new$'error', coalesce(y.error, y.hold_reason), 'status', y.status, 'request_id', y.request_id, 'transfer_id', y.transfer_id,
        'lister', (select a.name from app.account a where a.id = y.party_id)) order by$new$);
select pg_temp.patch_fn('app.d_payout_approvals(jsonb)'::regprocedure, $old$where y.status = 'failed')$old$,
  $new$where y.status in ('failed', 'held') or app.payout_awx_back(y) or (y.status = 'pending' and (y.request_id is not null or (y.approved_at is not null and app.payout_awx_refused(y.id)))))$new$);

-- the To dos name only what the page has
select pg_temp.patch_fn('app.payout_awx_blocked(uuid)'::regprocedure, 'Hold it or cancel it on Payouts.', 'Cancel it on Payout approvals. A dispute that is won lets it go by itself.');
select pg_temp.patch_fn('app.payout_awx_watch()'::regprocedure,
  $old$case when o.status = 'sent' then 'The payout for %s was sent but is not paid. Look at the transfer in Airwallex before anything is sent again.'$old$,
  $new$case when app.payout_awx_back(o) then 'Airwallex did not approve the transfer for %s. Approve it there, or cancel it there and then release or cancel it on Payout approvals.'
      when o.status = 'sent' then 'The payout for %s was sent but is not paid. Look at the transfer in Airwallex: once it is cancelled there, it shows on Payout approvals as failed.'$new$);
select pg_temp.patch_fn('app.payout_awx_watch()'::regprocedure,
  'Do not pay it by hand: release and approve it with Airwallex payouts on, and the first try is looked up. Or cancel it after a look in Airwallex.',
  'Do not pay it by hand. On Payout approvals turn sending on, then release it if it failed and approve it: the first try is looked up. Or cancel it there after a look in Airwallex.');
select pg_temp.patch_fn('app.payout_awx_watch()'::regprocedure, $old$o.awx_status in ('APPROVAL_REJECTED', 'APPROVAL_BLOCKED', 'APPROVAL_RECALLED')$old$, $new$app.payout_awx_back(o)$new$);
select pg_temp.patch_fn('app.payout_awx_result(uuid, jsonb)'::regprocedure, 'Check the bank details, then release it.', 'Check the bank details, then release or cancel it on Payout approvals.');
select pg_temp.patch_fn('app.payout_awx_result(uuid, jsonb)'::regprocedure, 'Nothing was sent twice.', 'Nothing was sent twice. Release or cancel it on Payout approvals.');
select pg_temp.patch_fn('app.payout_awx_result(uuid, jsonb)'::regprocedure, 'Release it to send again after approval.', 'Release it on Payout approvals to send it again, or cancel it there.');

-- ==================================================================== 3. the hand To do
-- one that was tried may already be at Airwallex: a closed e-Transfer To do says nothing about it
select pg_temp.patch_fn('app.payout_manual_mark(uuid, text, boolean)'::regprocedure,
  $old$status in ('pending', 'failed', 'sending') and transfer_id is null$old$, $new$status in ('pending', 'failed') and transfer_id is null and request_id is null$new$);
-- held or cancelled: the To do is closed under another name, so a released payout is asked for again
select pg_temp.patch_fn('app.payout_manual_close(uuid)'::regprocedure,
  $old$update app.todo set done_at = now() where$old$, $new$update app.todo set source = 'payout_closed:' || p_payout::text, done_at = now() where$new$);
update app.todo t set source = 'payout_closed:' || o.id::text from app.payout o where t.source = 'payout:' || o.id::text and t.done_at is not null and o.transfer_id is null;

do $$ declare f text; begin
  foreach f in array array['app.payout_awx_back(app.payout)', 'app.payout_out(jsonb, boolean)', 'app.d_payout_release(jsonb)', 'app.d_payout_cancel(jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f); end loop;
end $$;
update app.schema_marker set version = 141, applied_at = now();
