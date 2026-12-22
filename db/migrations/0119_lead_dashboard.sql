-- 0119 REQ-112: one leads dashboard for every way a person reaches the business (leads, requests, wins, money, discount games; today, 7, 30,
-- 90 days and all time), and a hot visitor alert says why the visitor is hot.
-- Kit 0.47.0 sql/lead-dashboard.sql.tmpl and sql/hot-reasons.sql.tmpl. Tests: db/tests, the lead dashboard file.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- What this business counts: a lead, a win and a game play. The kit function reads the three.
create function app.dash_leads(p_from timestamptz) returns table (id text, at timestamptz, label text, followed boolean, email text, phone text)
language sql stable security definer set search_path = app, pg_temp as $$
  select d.id::text, d.created_at, case when d.source = 'missed_call' then 'Missed calls' when d.form like '%game%' then 'Discount games' else coalesce(upper(left(btrim(d.form), 1)) || replace(substr(btrim(d.form), 2), '_', ' '), 'Website') || ' form' end,
         d.last_contact_at is not null or d.status not in ('new', 'spam'), d.email, d.phone
    from app.lead d where d.created_at >= p_from and d.status not in ('spam', 'merged') and d.merged_into is null and app.lead_seen(d.owner_id)
  union all
  -- a rental asked for by someone who was no lead before: the request itself is how they came
  select 'r:' || q.id, q.created_at, 'Rental requests', q.answered_at is not null, a.email, a.phone
    from app.rent_request q join app.account a on a.id = q.renter_id
   where q.created_at >= p_from and app.lead_seen(null)
     and not exists (select 1 from app.lead d where lower(d.email) = lower(a.email) and d.status not in ('spam', 'merged') and d.merged_into is null and d.created_at <= q.created_at and d.created_at > q.created_at - interval '60 days') $$;
create function app.dash_wins(p_from timestamptz) returns table (at timestamptz, lead_id text, email text, phone text, booked boolean, revenue_cents bigint, discount_cents bigint)
language sql stable security definer set search_path = app, pg_temp as $$
  -- money in the base currency, at the rate of the day it was asked for
  select q.created_at, null::text, a.email, a.phone, q.status in ('confirmed', 'active', 'returned', 'closed') and (q.paid_at is not null or q.payment_plan = 'pickup'), coalesce(app.to_base(q.total_cents, q.currency, q.created_at::date), 0)::bigint, coalesce(app.to_base(coalesce(q.discount_cents, 0), q.currency, q.created_at::date), 0)::bigint
    from app.rent_request q join app.account a on a.id = q.renter_id where q.created_at >= p_from $$;
create function app.dash_plays(p_from timestamptz) returns table (at timestamptz, game text, prize text, claimed boolean, lead_id text)
language sql stable security definer set search_path = app, pg_temp as $$
  select g.drawn_at, 'wheel'::text, z.label, g.claimed_at is not null, g.lead_id::text from app.game_play g left join app.game_prize z on z.id = g.prize_id where g.drawn_at >= p_from $$;
revoke all on function app.dash_leads(timestamptz), app.dash_wins(timestamptz), app.dash_plays(timestamptz) from public, anon, authenticated, service_role;

-- The leads dashboard (REQ-112, reference platform REQ-1249 and 1254): one read for every way a person reaches the business, by
-- the hour today and by the day for 7, 30 and 90 days, by the month for all time. The kit function does the counting; the brand
-- first creates the three functions it reads, each from its own tables:
--   app.dash_leads(p_from)  one row per lead (spam and merged ones left out): id, at, label (the source in words), followed (a
--                           person took it up), email, phone
--   app.dash_wins(p_from)   one row per order, booking or sale: at (when it was asked for), lead_id (when it is known), email,
--                           phone, booked (won and not cancelled), revenue_cents, discount_cents
--   app.dash_plays(p_from)  one row per game play: at, game, prize, claimed, lead_id
-- A win belongs to the lead it names, else to the latest lead with the same email or phone in the 60 days before it: one lead per
-- win, so a person with two leads is not counted twice. Each lead counts once, with its best win.
create function app.lead_dashboard(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare
  v_range text := case when p ->> 'range' in ('today', '7', '30', '90', 'all') then p ->> 'range' else '30' end;
  v_tz constant text := 'America/Toronto';
  v_today date := (now() at time zone v_tz)::date;
  v_from timestamptz := case v_range when 'today' then v_today::timestamp at time zone v_tz when 'all' then '2000-01-01'::timestamptz
                                     else (v_today - (v_range::integer - 1))::timestamp at time zone v_tz end;
  v_unit text := case v_range when 'today' then 'hour' when 'all' then 'month' else 'day' end;
  v jsonb;
begin
  with
  people as materialized (select l.id, l.at, l.label, l.followed, nullif(lower(btrim(l.email)), '') as email, nullif(right(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g'), 10), '') as phone from app.dash_leads(v_from) l),
  wins as materialized (select row_number() over () as n, w.at, w.lead_id, nullif(lower(btrim(w.email)), '') as email, nullif(right(regexp_replace(coalesce(w.phone, ''), '\D', '', 'g'), 10), '') as phone, w.booked, w.revenue_cents, w.discount_cents from app.dash_wins(v_from) w),
  cand as (
    select p.id, p.at as lead_at, w.* from people p join wins w on w.lead_id = p.id
    union all select p.id, p.at, w.* from people p join wins w on w.lead_id is null and w.email = p.email and w.at >= p.at and w.at < p.at + interval '60 days'
    union all select p.id, p.at, w.* from people p join wins w on w.lead_id is null and w.phone = p.phone and w.at >= p.at and w.at < p.at + interval '60 days'),
  one as (select distinct on (c.n) c.* from cand c order by c.n, c.lead_at desc, c.id),
  best as (select distinct on (c.id) c.id, c.booked, c.revenue_cents, c.discount_cents from one c order by c.id, c.booked desc, c.at),
  plays as materialized (select * from app.dash_plays(v_from)),
  ev as (
    select 'Discount games'::text as label, pl.at, 1 as seen, 0 as captured, 0 as followed, 0 as requested, 0 as booked, 0::bigint as revenue, 0::bigint as discount from plays pl
    union all
    select pe.label, pe.at, 0, 1, pe.followed::int, (b.id is not null)::int, coalesce(b.booked, false)::int, case when b.booked then coalesce(b.revenue_cents, 0) else 0 end, case when b.booked then coalesce(b.discount_cents, 0) else 0 end
      from people pe left join best b on b.id = pe.id),
  src as (select label, sum(seen)::int as seen, sum(captured)::int as captured, sum(followed)::int as followed, sum(requested)::int as requested, sum(booked)::int as booked, sum(revenue)::bigint as revenue_cents, sum(discount)::bigint as discount_cents from ev group by label),
  buckets as (select gs as b from generate_series(date_trunc(v_unit, (case when v_range = 'all' then coalesce((select min(at) from ev), now()) else v_from end) at time zone v_tz), date_trunc(v_unit, now() at time zone v_tz), ('1 ' || v_unit)::interval) gs),
  ser as (select bk.b, coalesce(sum(e.seen), 0)::int as seen, coalesce(sum(e.captured), 0)::int as captured, coalesce(sum(e.requested), 0)::int as requested, coalesce(sum(e.booked), 0)::int as booked
            from buckets bk left join ev e on date_trunc(v_unit, e.at at time zone v_tz) = bk.b group by bk.b)
  select jsonb_build_object('range', v_range, 'unit', v_unit,
    'sources', coalesce((select jsonb_agg(to_jsonb(s) order by s.captured desc, s.label) from src s), '[]'::jsonb),
    'totals', (select jsonb_build_object('seen', coalesce(sum(seen), 0), 'captured', coalesce(sum(captured), 0), 'followed', coalesce(sum(followed), 0), 'requested', coalesce(sum(requested), 0), 'booked', coalesce(sum(booked), 0),
                 'revenue_cents', coalesce(sum(revenue_cents), 0), 'discount_cents', coalesce(sum(discount_cents), 0)) from src),
    'series', coalesce((select jsonb_agg(jsonb_build_object('at', to_char(b, 'YYYY-MM-DD"T"HH24:MI'), 'seen', seen, 'captured', captured, 'requested', requested, 'booked', booked) order by b) from ser), '[]'::jsonb),
    'games', jsonb_build_object('plays', (select count(*) from plays), 'claims', (select count(*) from plays where claimed),
      'by_game', coalesce((select jsonb_agg(to_jsonb(g) order by g.plays desc, g.game) from (select pl.game, count(*)::int as plays, (count(*) filter (where pl.claimed))::int as claims, (count(*) filter (where b.booked))::int as booked
                   from plays pl left join best b on b.id = pl.lead_id group by pl.game) g), '[]'::jsonb),
      'by_prize', coalesce((select jsonb_agg(to_jsonb(g) order by g.claims desc, g.prize) from (select pl.prize, count(*)::int as plays, (count(*) filter (where pl.claimed))::int as claims, (count(*) filter (where b.booked))::int as booked
                   from plays pl left join best b on b.id = pl.lead_id where pl.prize is not null group by pl.prize) g), '[]'::jsonb)))
    into v;
  return v;
end $$;
revoke all on function app.lead_dashboard(jsonb) from public, anon, authenticated;
revoke all on function app.lead_dashboard(jsonb) from service_role; -- read through the door only

create function app.d_lead_dashboard(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if coalesce(current_setting('app.staff_role', true), '') not in ('admin', 'marketing', 'support', 'finance') then raise exception 'This is for Marketing, Support, Finance and administrators.' using errcode = '42501'; end if;
  return app.lead_dashboard(p);
end $$;
revoke all on function app.d_lead_dashboard(jsonb) from public, anon, authenticated, service_role;
insert into app.door_allow (call, name) values ('staff_read', 'lead_dashboard');
insert into app.door_area (name, area) values ('lead_dashboard', (select area from app.door_area where name = 'leads'));

-- Mark read takes every alert of a card at once (ids, comma separated); one id and no id work as before.
select pg_temp.patch_fn('app.d_alert_read(jsonb)'::regprocedure, $o$(app.uuid_of(p, 'id') is null or id = app.uuid_of(p, 'id'))$o$,
  $n$(case when nullif(p ->> 'ids', '') is not null then id::text = any(string_to_array(p ->> 'ids', ',')) else app.uuid_of(p, 'id') is null or id = app.uuid_of(p, 'id') end)$n$);

-- Why a visitor is hot, in words (kit alerts, REQ-112): the body of a hot visitor alert, "Score 82: Tapped to call or write; Asked
-- for a price". The strongest three kinds of the last 7 days in app.visitor_signal, never what the visitor typed.
create function app.hot_reasons(p_visitor text, p_score integer) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select 'Score ' || least(100, greatest(0, coalesce(p_score, 0))) || coalesce(': ' || string_agg(w, '; ' order by r desc), '')
  from (select k.r, case when k.w = 'pages' then 'Looked at ' || s.n || ' pages' else k.w end as w
    from (select kind, count(*) as n from app.visitor_signal where visitor = p_visitor and at > now() - interval '7 days' group by kind) s
    join (values ('contact_click', 25, 'Tapped to call or write'), ('pay_left', 20, 'Left at the payment step'), ('form_started', 15, 'Started a form'), ('request_started', 15, 'Started a request'),
      ('quote_seen', 12, 'Asked for a price'), ('form_abandoned', 10, 'Left a form unfinished'), ('chat_opened', 10, 'Opened the chat'), ('email_link_opened', 10, 'Came back from an email'),
      ('step', 8, 'Went through the steps of a form'), ('cta_click', 6, 'Tapped a main button'), ('search', 3, 'Searched the site'), ('browse', 2, 'Browsed the lists'), ('page_view', 1, 'pages')) k(kind, r, w) using (kind)
    where k.w <> 'pages' or s.n > 1
    order by k.r desc limit 3) x $$;
revoke all on function app.hot_reasons(text, integer) from public, anon, authenticated;
revoke all on function app.hot_reasons(text, integer) from service_role;

select pg_temp.patch_fn('app.api_tick_signals(jsonb)'::regprocedure, $o$'Open Visitors to see what they looked at. Offer help if they call or write.'$o$, $n$app.hot_reasons(r.visitor, app.intent_score(r.visitor))$n$);

update app.schema_marker set version = 119, applied_at = now();
