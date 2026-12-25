-- 0168 REQ-120: the phone's widget and the Lock Screen and Dynamic Island card of a pickup and a return.
-- The tables and functions of the kit (sql/glance.sql.tmpl), the facts of one person (app.glance_facts), the four calls of the
-- server, and the triggers that make the next minute look at a person's phones. The words are the server's
-- (src/features/mobile/glance-view.ts): these facts carry ids, numbers, states, times and counts, never a name, an item, a place or money.

-- Glance (kit 0.55.0, REQ-120): the phones that show the brand's widget and its Lock Screen and Dynamic Island card.
-- After platform.sql.tmpl. The tokens are device secrets: server only. No words of a card but its last one are kept.
--   app.glance_phone      one row a phone: its Firebase token, whose it is, the app's version, Apple's push-to-start token, and
--                         the running card (Apple's token for it, what it is about, what it last said)
--   app.glance_card       every card a phone was given. A card is given once: one that was swiped away stays away
--   app.glance_send       what was sent and how it went, 14 days
--   app.glance_phone_put  the app, each time it opens. Answers the cards this phone was given
--   app.glance_card_put   the app: a card runs, or the one the server knows of is gone
--   app.glance_phone_drop sign-out. With no `who`: nobody is signed in on that phone any more, and its token is the only proof it can give
--   app.glance_due        the minute tick: the iPhones to look at, claimed so two ticks never send the same card
--   app.glance_result     what happened to each send
--   app.glance_nudge      something changed for this person: look at their phones on the next tick. The business calls it from
--                         the function or trigger that writes the change
-- `who` is the business's own key for a person: 'client:<id>', 'staff:<id>'. The server checks who is signed in before it calls.
create table app.glance_phone (
  token          text primary key check (length(token) between 20 and 4096 and token !~ '\s'),
  who            text not null check (who ~ '^[a-z][a-z_]{1,19}:\S.{0,199}$'),
  platform       text not null check (platform in ('ios', 'android')),
  app            text check (length(app) <= 40),
  start_token    text check (start_token ~ '^[0-9a-f]{20,}$' and length(start_token) <= 600),
  activity       text check (length(activity) between 1 and 80),
  activity_token text check (activity_token ~ '^[0-9a-f]{20,}$' and length(activity_token) <= 600),
  activity_at    timestamptz,
  key            text check (length(key) <= 100),
  said           text check (length(said) <= 4096),
  checked_at     timestamptz,
  opened_at      timestamptz not null default now(),
  created_at     timestamptz not null default now()
);
create index glance_phone_who on app.glance_phone (who);
create index glance_phone_due on app.glance_phone (checked_at nulls first) where platform = 'ios';
create table app.glance_card (
  token    text not null references app.glance_phone (token) on delete cascade,
  key      text not null check (key ~ '^[a-z][a-z_]{1,23}:[A-Za-z0-9-]{1,64}$'),
  given_at timestamptz not null default now(),
  ended_at timestamptz,
  ended    text check (ended in ('done', 'swiped', 'eight_hours', 'refused')),
  primary key (token, key)
);
create table app.glance_send (
  id      bigint generated always as identity primary key,
  token   text not null references app.glance_phone (token) on delete cascade,
  event   text not null check (event in ('start', 'update', 'end')),
  key     text not null,
  outcome text not null check (outcome in ('sent', 'gone', 'refused', 'retry')),
  error   text check (length(error) <= 300),
  at      timestamptz not null default now()
);
create index glance_send_token on app.glance_send (token);
create index glance_send_at on app.glance_send (at);
alter table app.glance_phone enable row level security;
alter table app.glance_card enable row level security;
alter table app.glance_send enable row level security;
revoke all on app.glance_phone, app.glance_card, app.glance_send from public, anon, authenticated;
grant select on app.glance_phone, app.glance_card, app.glance_send to service_role;

-- the running card of a phone is over: why goes on the card, the phone's slot is free
create function app.glance_over(p_token text, p_why text) returns void
language sql security definer set search_path = app, pg_temp as $$
  update app.glance_card c set ended_at = now(), ended = p_why from app.glance_phone g where g.token = p_token and c.token = g.token and c.key = g.key and c.ended_at is null;
  update app.glance_phone set activity = null, activity_token = null, activity_at = null, key = null, said = null where token = p_token;
$$;

-- p: who, token, platform, app, start (or null), draws (false: the phone does not keep the card's drawing code, so none is started)
create function app.glance_phone_put(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_token text := btrim(coalesce(p ->> 'token', ''));
  v_who   text := p ->> 'who';
  v_draws boolean := coalesce((p ->> 'draws')::boolean, true);
  v_start text := lower(nullif(p ->> 'start', ''));
  v_old   text;
  g       app.glance_phone;
begin
  if coalesce(p ->> 'platform', '') not in ('ios', 'android') or length(v_token) < 20 or v_token ~ '\s' or coalesce(v_who, '') !~ '^[a-z][a-z_]{1,19}:\S' then
    raise exception 'This phone could not be set up. Update the app and try again.' using errcode = '22023';
  end if;
  if v_start !~ '^[0-9a-f]{20,}$' or length(v_start) > 600 then v_start := null; end if;
  select who into v_old from app.glance_phone where token = v_token for update;
  -- another person signed in on the phone: the cards of the one before are not theirs
  if v_old is distinct from v_who then delete from app.glance_phone where token = v_token; end if;
  insert into app.glance_phone as t (token, who, platform, app, start_token) values (v_token, v_who, p ->> 'platform', left(p ->> 'app', 40), case when v_draws then v_start end)
  on conflict (token) do update set platform = excluded.platform, app = excluded.app, opened_at = now(),
    -- the app hands the start token over when Apple gives it, which is not at every open
    start_token = case when v_draws then coalesce(excluded.start_token, t.start_token) end
  returning * into g;
  -- ten phones a person, the ones opened last: nobody can fill the tick with phones
  delete from app.glance_phone where token in (select token from app.glance_phone where who = v_who and token <> v_token order by opened_at desc, token offset 9);
  if g.activity_at < now() - interval '8 hours' then perform app.glance_over(v_token, 'eight_hours'); g.key := null; end if;
  return jsonb_build_object('showing', g.key, 'seen', (select coalesce(jsonb_agg(c.key order by c.given_at), '[]'::jsonb) from app.glance_card c where c.token = v_token));
end $$;

-- p: who, token, and either {key, activity, live} (the card runs; `live` is Apple's token, which can come later) or {over: 'swiped'} (it is not on
-- the phone any more) or {over: 'done'} (the app ended it: nothing is in progress)
create function app.glance_card_put(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  g      app.glance_phone;
  v_key  text := p ->> 'key';
  v_id   text := left(p ->> 'activity', 80);
  v_live text := lower(nullif(p ->> 'live', ''));
begin
  select * into g from app.glance_phone where token = p ->> 'token' and who = p ->> 'who' for update;
  if g.token is null then return jsonb_build_object('ok', false); end if;
  if p ->> 'over' in ('swiped', 'done') then
    perform app.glance_over(g.token, p ->> 'over');
    return jsonb_build_object('ok', true);
  end if;
  if coalesce(v_key, '') !~ '^[a-z][a-z_]{1,23}:[A-Za-z0-9-]{1,64}$' or coalesce(v_id, '') = '' or v_live !~ '^[0-9a-f]{20,}$' or length(v_live) > 600 then
    raise exception 'This card could not be kept.' using errcode = '22023';
  end if;
  insert into app.glance_card (token, key) values (g.token, v_key) on conflict do nothing;
  update app.glance_phone set key = v_key, said = case when key = v_key and activity = v_id then said end, activity = v_id,
    activity_token = coalesce(v_live, case when activity = v_id then activity_token end),
    -- a card the server started has no token until the app has seen it: its 8 hours began when it was sent
    activity_at = case when activity = v_id or (activity is null and key = v_key) then coalesce(activity_at, now()) else now() end
  where token = g.token;
  return jsonb_build_object('ok', true);
end $$;

create function app.glance_phone_drop(p_who text, p_token text) returns void
language sql security definer set search_path = app, pg_temp as $$ delete from app.glance_phone where token = p_token and who = coalesce(p_who, who) $$;

create function app.glance_nudge(p_who text) returns void
language sql security definer set search_path = app, pg_temp as $$ update app.glance_phone set checked_at = null where who = p_who and platform = 'ios' and checked_at is not null $$;

create function app.glance_due(p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  delete from app.glance_phone where opened_at < now() - interval '90 days';
  delete from app.glance_send where at < now() - interval '14 days';
  perform app.glance_over(token, 'eight_hours') from app.glance_phone where activity_at < now() - interval '8 hours';
  with due as (
    select token from app.glance_phone
     where platform = 'ios' and (start_token is not null or activity_token is not null) and (checked_at is null or checked_at < now() - interval '5 minutes')
     order by checked_at nulls first limit least(greatest(coalesce(p_limit, 100), 1), 500) for update skip locked),
  u as (update app.glance_phone g set checked_at = now() from due where g.token = due.token returning g.*)
  select coalesce(jsonb_agg(jsonb_build_object('token', u.token, 'who', u.who, 'app', u.app, 'start', u.start_token, 'activity', u.activity_token, 'activity_at', u.activity_at,
           'key', u.key, 'hash', u.said, 'seen', (select coalesce(jsonb_agg(c.key), '[]'::jsonb) from app.glance_card c where c.token = u.token)) order by u.token), '[]'::jsonb)
    into v from u;
  return v;
end $$;

-- p: [{token, event, key, hash, outcome, error}] (kit glance runLive)
create function app.glance_result(p jsonb) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare r jsonb; n integer := 0; v_token text; v_event text; v_out text;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    v_token := r ->> 'token'; v_event := r ->> 'event'; v_out := r ->> 'outcome';
    continue when not exists (select 1 from app.glance_phone where token = v_token);
    insert into app.glance_send (token, event, key, outcome, error) values (v_token, v_event, left(coalesce(r ->> 'key', ''), 100), v_out, left(r ->> 'error', 300));
    n := n + 1;
    continue when v_out = 'retry'; -- our side or an outage: nothing changed, the next look tries again
    if v_event = 'start' then
      -- a refused start is not repeated either; the phone's start token goes only when Apple no longer knows it
      insert into app.glance_card (token, key, ended_at, ended) values (v_token, r ->> 'key', case when v_out <> 'sent' then now() end, case when v_out <> 'sent' then 'refused' end) on conflict do nothing;
      if v_out = 'sent' then update app.glance_phone set key = r ->> 'key', said = r ->> 'hash', activity = null, activity_token = null, activity_at = now() where token = v_token;
      elsif v_out = 'gone' then update app.glance_phone set start_token = null where token = v_token; end if;
    elsif v_out <> 'sent' then
      perform app.glance_over(v_token, 'swiped'); -- Apple no longer knows the card: it was swiped away or it ended
    elsif v_event = 'end' then
      perform app.glance_over(v_token, 'done');
    else
      insert into app.glance_card (token, key) values (v_token, r ->> 'key') on conflict do nothing;
      update app.glance_phone set key = r ->> 'key', said = r ->> 'hash' where token = v_token;
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.glance_over(text, text), app.glance_phone_put(jsonb), app.glance_card_put(jsonb), app.glance_phone_drop(text, text), app.glance_nudge(text), app.glance_due(integer), app.glance_result(jsonb) from public, anon, authenticated;
grant execute on function app.glance_over(text, text), app.glance_phone_put(jsonb), app.glance_card_put(jsonb), app.glance_phone_drop(text, text), app.glance_nudge(text), app.glance_due(integer), app.glance_result(jsonb) to service_role;

-- A person is 'member:<id>' or 'staff:<id>'. Someone suspended, deleted or no longer on the team has nothing to show.
create function app.glance_facts(p_who text) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare
  v_id    uuid := substr(p_who, strpos(p_who, ':') + 1)::uuid;
  v_today date := (now() at time zone 'America/Toronto')::date;
  s       app.staff;
begin
  if p_who like 'member:%' then
    if not exists (select 1 from app.account where id = v_id and suspended_at is null and deleted_at is null) then return jsonb_build_object('kind', 'member', 'rentals', '[]'::jsonb, 'asks', '[]'::jsonb); end if;
    return jsonb_build_object('kind', 'member',
      -- booked and not back yet, the next thing to do first. A timed rental has its clock, any other one its day
      'rentals', (select coalesce(jsonb_agg(to_jsonb(x) - 'due' order by x.due, x.number), '[]'::jsonb) from (
        select q.id, q.number, q.status, q.handoff, case when q.renter_id = v_id then 'renter' else 'lister' end as side,
               case when q.status = 'active' then q.end_date else q.start_date end as day,
               case when q.status = 'active' then q.end_at else q.start_at end as at,
               coalesce(case when q.status = 'active' then q.end_at else q.start_at end, (case when q.status = 'active' then q.end_date else q.start_date end)::timestamp at time zone 'America/Toronto') as due
          from app.rent_request q where (q.renter_id = v_id or q.lister_id = v_id) and (q.status = 'active' or (q.status = 'confirmed' and q.end_date >= v_today)) order by due, q.number limit 6) x),
      -- what waits for this person: a lister's new requests, a renter's offers, questions and rentals to pay
      'asks', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'number', x.number, 'status', x.status) order by x.created_at, x.number), '[]'::jsonb) from (
        select q.id, q.number, q.status, q.created_at from app.rent_request q
         where (q.lister_id = v_id and q.status = 'new') or (q.renter_id = v_id and q.status in ('needs_info', 'offered', 'accepted')) order by q.created_at, q.number limit 20) x));
  elsif p_who like 'staff:%' then
    select * into s from app.staff where id = v_id and active;
    if s.id is null then return jsonb_build_object('kind', 'none'); end if;
    return jsonb_build_object('kind', 'staff', 'role', case when s.owner then 'admin' else s.role end,
      -- an area turned off for this person is not counted for them either
      'off', case when s.owner then '[]'::jsonb else (select coalesce(jsonb_agg(area order by area), '[]'::jsonb) from app.staff_permission where staff_id = s.id and level = 'none') end,
      'handovers', (select count(*) from app.rent_request where (status = 'confirmed' and start_date = v_today) or (status = 'active' and end_date = v_today)),
      'late', (select count(*) from app.rent_request where status = 'active' and end_date < v_today),
      'requests', (select count(*) from app.rent_request where status in ('new', 'needs_info')),
      'chats', (select count(*) from app.chat_conversation where status = 'waiting'),
      'ids', (select count(*) from app.id_check where status = 'pending'),
      'claims', (select count(*) from app.claim where status = 'open'),
      'collect', (select count(*) from app.claim where status = 'approved'),
      'refunds', (select count(*) from app.refund_ask where status = 'waiting' and request_id is not null),
      'leads', (select count(*) from app.lead where status = 'new' and (owner_id is null or owner_id = s.id)));
  end if;
  return jsonb_build_object('kind', 'none');
end $$;

-- p: account_id or staff_id (from the signed-in session, never from the phone's own body) and what the phone says about itself
create function app.glance_who(p jsonb) returns text language sql immutable set search_path = app, pg_temp as $$
  select case when app.uuid_of(p, 'account_id') is not null then 'member:' || app.uuid_of(p, 'account_id') when app.uuid_of(p, 'staff_id') is not null then 'staff:' || app.uuid_of(p, 'staff_id') end $$;
create function app.api_glance_open(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_who text := app.glance_who(p); v jsonb := jsonb_build_object('showing', null, 'seen', '[]'::jsonb);
begin
  if v_who is null then raise exception 'Sign in to continue.'; end if;
  -- the card is for a rental of the person's own: a team phone gets the widget only
  if p ->> 'token' is not null then v := app.glance_phone_put((p - 'account_id' - 'staff_id') || jsonb_build_object('who', v_who) || case when v_who like 'staff:%' then '{"start": null}'::jsonb else '{}'::jsonb end); end if;
  return v || jsonb_build_object('facts', app.glance_facts(v_who));
end $$;
create function app.api_glance_card(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.glance_card_put((p - 'account_id' - 'staff_id') || jsonb_build_object('who', app.glance_who(p))) $$;
create function app.api_glance_forget(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  -- nobody is signed in on that phone: no card and no alert of the person before. A team member's sign-in ends by itself every
  -- half day (`expired`): the alerts of the desk go on, and stop with push_team_gone below
  perform app.glance_phone_drop(null, p ->> 'token');
  delete from app.push_device where token = p ->> 'token' and (staff_id is null or not coalesce((p ->> 'expired')::boolean, false));
  return jsonb_build_object('ok', true); end $$;
create function app.api_glance_due(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.glance_due((p ->> 'limit')::integer) $$;
create function app.api_glance_facts(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.glance_facts(p ->> 'who') $$;
create function app.api_glance_result(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select to_jsonb(app.glance_result(p -> 'results')) $$;
insert into app.api_allow (name) values ('glance_open'), ('glance_card'), ('glance_forget'), ('glance_due'), ('glance_facts'), ('glance_result');

create function app.glance_on_request() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin perform app.glance_nudge('member:' || new.renter_id), app.glance_nudge('member:' || new.lister_id); return null; end $$;
create trigger rent_request_glance after insert or update of status, start_date, end_date, start_at, end_at, handoff on app.rent_request for each row execute function app.glance_on_request();
-- signed out everywhere (a new password, a hand-over of the account, a suspension, a deletion): no phone keeps the person's cards
create function app.glance_on_sign_out() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  delete from app.glance_phone g using (select distinct account_id from gone) x where g.who = 'member:' || x.account_id and not exists (select 1 from app.account_session s where s.account_id = x.account_id);
  return null;
end $$;
create trigger account_session_glance after delete on app.account_session referencing old table as gone for each statement execute function app.glance_on_sign_out();

-- a phone that changes hands: alerts still waiting for the person before are not for the next one
create function app.push_new_owner() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin delete from app.push_outbox where device_id = new.id and status = 'queued'; return null; end $$;
create trigger push_device_new_owner after update of account_id, staff_id on app.push_device for each row
  when (old.account_id is distinct from new.account_id or old.staff_id is distinct from new.staff_id) execute function app.push_new_owner();

-- a team member whose access ends (removed from the team, or signed out by the hub): no alert and no card on any phone
create function app.push_team_gone() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id text := case when tg_table_name = 'staff' then to_jsonb(new) ->> 'id' else substr(to_jsonb(new) ->> 'sid', 7) end;
begin
  delete from app.push_device where staff_id::text = v_id;
  delete from app.glance_phone where who = 'staff:' || v_id;
  return null; end $$;
create trigger staff_push_gone after update of active on app.staff for each row when (old.active and not new.active) execute function app.push_team_gone();
create trigger revoked_push_gone after insert on app.revoked_sessions for each row when (new.sid like 'staff:%') execute function app.push_team_gone();

revoke all on function app.push_team_gone(), app.push_new_owner(), app.glance_facts(text), app.glance_who(jsonb), app.api_glance_open(jsonb), app.api_glance_card(jsonb), app.api_glance_forget(jsonb), app.api_glance_due(jsonb), app.api_glance_facts(jsonb), app.api_glance_result(jsonb), app.glance_on_request(), app.glance_on_sign_out() from public, anon, authenticated;
update app.schema_marker set version = 168, applied_at = now();
