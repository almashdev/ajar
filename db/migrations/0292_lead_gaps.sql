-- 0292 Leads, calls, one email to everybody and lead finders (almash REQ-150). See docs/changes/0292_lead_gaps.md.
-- 1. a new lead is offered to Sales in waves (off until an Admin switches it on);
-- 2. call first: a person who left only a number is called before somebody writes, and one person answers a lead at a time;
-- 3. a person books a call with us from weekly hours (off until an Admin switches it on);
-- 4. who left only a phone number is followed up by calls, four at most;
-- 5. one email to everybody who agreed, written by a person and approved by a second person or an Admin;
-- 6. a member who brings listers, for a fixed fee that is only prepared.
-- Ideas from the kit (leads, greetings); the tables and rules are ours. Nothing is switched on and nobody is written to by this file.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzz_lead_gaps.sql
-- locks-ok: lead holds a few thousand rows at most and the new columns have constant defaults
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('lead_waves_on', 'false', 'Offer a new lead to Sales in turns before everybody hears of it', 'leads', false),
  ('lead_wave_size', '1', 'People in each turn', 'leads', false),
  ('lead_wave_minutes', '10', 'Minutes a turn lasts, then the next people are asked too', 'leads', false),
  ('lead_call_first', 'true', 'Call a person who left only a number before you write to them', 'leads', false),
  ('meetings_on', 'false', 'Let people book a call with us', 'leads', true),
  ('meeting_minutes', '20', 'Minutes of a booked call', 'leads', false),
  ('meeting_notice_hours', '4', 'Hours between now and the first time a call can be booked', 'leads', false),
  ('meeting_days_ahead', '14', 'Days ahead a call can be booked', 'leads', false),
  ('meeting_remind_hours', '24', 'Hours before a booked call when the reminder goes out', 'leads', false);

alter table app.lead
  add column wave_until timestamptz,                       -- while Sales has its turn: until then only the people asked may take it
  add column called_at timestamptz,                        -- when somebody last wrote down a call
  add column unanswered integer not null default 0;        -- calls in a row that nobody picked up
create index lead_wave_until on app.lead (wave_until) where wave_until is not null;
update app.lead l set called_at = n.at from (select lead_id, max(at) as at from app.lead_note where body like 'Called: %' group by 1) n where n.lead_id = l.id;

-- ---------------------------------------------------------------- 1. a new lead goes to Sales in turns
create table app.lead_offer (
  lead_id  uuid not null references app.lead (id) on delete cascade,
  staff_id uuid not null references app.staff (id) on delete cascade,
  at       timestamptz not null default now(),
  primary key (lead_id, staff_id)
);
create index lead_offer_staff on app.lead_offer (staff_id, at);
insert into app.alert_rule (rule, label, grp, who, tier, topic, enabled, fixed, hint) values
  ('lead_offered', 'A new lead is offered to you', 'leads', '{marketing}', 'urgent', 'leads', true, false, 'Only while leads go to Sales in turns (Settings, Leads).');

create function app.lead_waving(l app.lead) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select l.wave_until > now() and app.setting_bool('lead_waves_on') $$;
-- may this person take it now? During a turn Sales waits for its turn; Support and an Admin work every lead
create function app.lead_turn(l app.lead, p_staff uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select not app.lead_waving(l) or exists (select 1 from app.lead_offer o where o.lead_id = l.id and o.staff_id = p_staff) or exists (select 1 from app.staff s where s.id = p_staff and s.role <> 'marketing') $$;
-- every minute, in the daytime: the first people, then the next ones when the turn is over, then nobody is left and the whole team hears of it
create function app.lead_waves(p_now timestamptz default now()) returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.lead; r app.alert_rule; v_who uuid[]; v_until timestamptz; n integer := 0;
begin
  if not app.setting_bool('lead_waves_on') or extract(hour from p_now at time zone 'America/Toronto') not between 9 and 19 then return 0; end if;
  select * into r from app.alert_rule where rule = 'lead_offered';
  for l in select x.* from app.lead x where x.status = 'new' and x.owner_id is null and x.last_contact_at is null and x.alerted_at is null and (x.email is not null or x.phone is not null)
             and (x.hold_until is null or x.hold_until < p_now) and x.created_at > p_now - interval '1 day'
             and (x.wave_until <= p_now or x.wave_until is null and not exists (select 1 from app.lead_offer o where o.lead_id = x.id)) order by x.created_at limit 50 for update skip locked loop
    -- who has the fewest open leads, then who was asked longest ago
    select array_agg(q.id) into v_who from (select s.id from app.staff s where s.active and s.role = 'marketing' and s.email not like '%agents.invalid'
        and not exists (select 1 from app.lead_offer o where o.lead_id = l.id and o.staff_id = s.id)
        and not exists (select 1 from app.staff_permission m where m.staff_id = s.id and m.area = 'users' and m.level in ('none', 'read'))
      order by (select count(*) from app.lead y where y.owner_id = s.id and y.status in ('new', 'contacted', 'qualified', 'quoted')), (select max(o.at) from app.lead_offer o where o.staff_id = s.id) nulls first, s.name, s.id
      limit greatest(coalesce(app.setting_int('lead_wave_size'), 1), 1)) q;
    if v_who is null then update app.lead set wave_until = null where id = l.id; continue; end if;
    v_until := p_now + make_interval(mins => greatest(coalesce(app.setting_int('lead_wave_minutes'), 10), 1));
    insert into app.lead_offer (lead_id, staff_id, at) select l.id, w, p_now from unnest(v_who) w;
    update app.lead set wave_until = v_until where id = l.id;
    if r.enabled then
      insert into app.alert (staff_id, code, tier, title, body, url, grp) select w, 'lead_offered', r.tier, 'A new lead is waiting for you', 'It is your turn until ' || to_char(v_until at time zone 'America/Toronto', 'FMHH12:MI am') || '. Take it, then call.', '/staff/leads?on=' || l.id, r.grp from unnest(v_who) w;
    end if;
    n := n + 1;
  end loop;
  if n > 0 then perform app.live_bump(array['leads', 'alerts']); end if;
  return n;
end $$;
-- the whole team hears of a lead when the turns are over
select pg_temp.patch_fn('app.api_tick(jsonb)'::regprocedure, $o$  -- leads nobody took
$o$, $n$  perform app.lead_waves();
  -- leads nobody took
$n$);
select pg_temp.patch_fn('app.api_tick(jsonb)'::regprocedure, $o$(l.hold_until is null or l.hold_until < now())$o$, $n$(l.hold_until is null or l.hold_until < now()) and app.lead_waving(l) is not true$n$);
select pg_temp.patch_fn('app.notice_moments(timestamptz)'::regprocedure, $o$l.owner_id is null and l.claim_until is null$o$, $n$l.owner_id is null and app.lead_waving(l) is not true and l.claim_until is null$n$);
-- the email to the team at the start leaves Sales out while it gets its turn
create function app.lead_staff() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select case when app.setting_bool('lead_waves_on') then app.staff_emails('admin', 'support') else app.staff_emails('admin', 'support', 'marketing') end $$;
select pg_temp.patch_fn('app.api_lead_create(jsonb)'::regprocedure, $o$app.staff_emails('admin', 'support', 'marketing')$o$, 'app.lead_staff()');
select pg_temp.patch_fn('app.api_lead_phone(jsonb)'::regprocedure, $o$app.staff_emails('admin', 'support', 'marketing')$o$, 'app.lead_staff()');
select pg_temp.patch_fn('app.api_lead_follow(jsonb)'::regprocedure, $o$app.staff_emails('admin', 'support', 'marketing')$o$, 'app.lead_staff()');
-- taking: in turn, one's own offers first, and never two people
select pg_temp.patch_fn('app.lead_take(uuid, jsonb)'::regprocedure, $o$(l.email is not null or l.phone is not null)
     order by$o$, $n$(l.email is not null or l.phone is not null) and app.lead_turn(l, p_staff)
     order by exists (select 1 from app.lead_offer o where o.lead_id = l.id and o.staff_id = p_staff and l.wave_until > now()) desc,$n$);
select pg_temp.patch_fn('app.lead_take(uuid, jsonb)'::regprocedure, $o$(v_next or app.lead_may(p_staff, v_id))$o$, $n$(v_next or app.lead_may(p_staff, v_id) or exists (select 1 from app.lead_offer o where o.lead_id = v_id and o.staff_id = p_staff))$n$);
select pg_temp.patch_fn('app.d_lead_take(jsonb)'::regprocedure, $o$  perform app.live_bump$o$, $n$  update app.alert set read_at = now() where code = 'lead_offered' and url = '/staff/leads?on=' || (r ->> 'id') and read_at is null;
  perform app.live_bump$n$);
select pg_temp.patch_fn('app.d_lead_box(jsonb)'::regprocedure, $o$from app.lead where owner_id is null$o$, $n$from app.lead where app.lead_turn(lead, app.me()) and owner_id is null$n$);
-- what Sales reads before taking it: what it is about, never who
create function app.d_lead_offers(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'source', l.source, 'form', l.form, 'path', l.path, 'about', left(app.mask_contact(l.message), 160), 'by_phone', l.phone is not null, 'created_at', l.created_at, 'until', l.wave_until) order by l.created_at desc), '[]'::jsonb)
    from app.lead_offer o join app.lead l on l.id = o.lead_id where o.staff_id = app.me() and l.owner_id is null and l.status = 'new' and l.created_at > now() - interval '2 days' and app.setting_bool('lead_waves_on') $$;

-- ---------------------------------------------------------------- 2. call first, and one person at a time
-- did this person write to us: words on this lead, an email, a chat, or another lead of the same address or number with words
create function app.lead_wrote(l app.lead) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select nullif(btrim(l.message), '') is not null or l.source in ('email', 'chat')
    or exists (select 1 from app.inbound_mail m where not m.automated and (m.lead_id = l.id or m.from_address = lower(btrim(l.email))))
    or exists (select 1 from app.chat_conversation c where (c.lead_ref = l.id::text or lower(btrim(c.email)) = lower(btrim(l.email))) and exists (select 1 from app.chat_message x where x.conversation_id = c.id and x.sender = 'visitor'))
    or exists (select 1 from app.lead o where o.id <> l.id and o.status <> 'spam' and (o.merged_into = l.id or lower(btrim(o.email)) = lower(btrim(l.email)) or o.phone = l.phone) and (nullif(btrim(o.message), '') is not null or o.source in ('email', 'chat'))) $$;
-- Why this person may not write to this lead now; null when they may. Somebody who wrote to us is never kept waiting: no call first, no claim of a colleague.
create function app.lead_write_stop(p_staff uuid, p_lead uuid) returns text language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.lead; s app.staff; v_name text;
begin
  select * into l from app.lead where id = p_lead;
  select * into s from app.staff where id = p_staff;
  if l.id is null or s.id is null or s.email like '%agents.invalid' or app.lead_wrote(l) then return null; end if;
  if l.owner_id <> p_staff then select name into v_name from app.staff where id = l.owner_id and active; end if;
  if v_name is not null and l.claim_until > now() and s.role <> 'admin' then
    return v_name || ' took this lead and contacts them now. It is open again at ' || to_char(l.claim_until at time zone 'America/Toronto', 'FMHH12:MI am') || ' if they do not.'; end if;
  if not app.setting_bool('lead_call_first') or l.phone is null then return null; end if;
  if v_name is not null then return v_name || ' has this lead. Ask them, or have it assigned to you first.'; end if;
  if l.owner_id is null or l.called_at is null then return 'Call them first. Take this lead, call, and save what came of it. Then you can write.'; end if;
  return null;
end $$;
select pg_temp.patch_fn('app.lead_email_send(uuid, jsonb)'::regprocedure, 'v_to text; v_first boolean;', 'v_to text; v_first boolean; v_stop text;');
select pg_temp.patch_fn('app.lead_email_send(uuid, jsonb)'::regprocedure, $o$  if p ->> 'to' is not null and$o$, $n$  v_stop := app.lead_write_stop(p_staff, substring(v_id from '^(?:inbox:lead:)?([0-9a-f]{8}-[0-9a-f-]{27})$')::uuid);
  if v_stop is not null then raise exception '%', v_stop using errcode = 'P0001'; end if;
  if p ->> 'to' is not null and$n$);
select pg_temp.patch_fn('app.d_lead(jsonb)'::regprocedure, $o$jsonb_build_object('typed',$o$, $n$jsonb_build_object('write_stop', app.lead_write_stop(app.me(), l.id),
    'offered', case when app.lead_waving(l) then (select jsonb_build_object('names', string_agg(s.name, ', ' order by o.at, s.name), 'until', l.wave_until) from app.lead_offer o join app.staff s on s.id = o.staff_id where o.lead_id = l.id) end, 'typed',$n$);

-- ---------------------------------------------------------------- 4. only a phone number: calls, four at most
-- An automatic text to such a person is not ours to send (the shared line says who may be texted), so a person calls. The first To do comes like
-- that of an unsent form, and a call nobody picked up asks for the next one after 1, 2 and 4 days.
create function app.lead_phone_only() returns trigger language plpgsql set search_path = app, pg_temp as $$
begin
  new.follow_up_at := coalesce(new.follow_up_at, now() + make_interval(mins => coalesce(app.lead_opt('follow_minutes'), 30)));
  return new;
end $$;
revoke all on function app.lead_phone_only() from public, anon, authenticated;
create trigger lead_phone_only before insert on app.lead for each row when (new.status = 'new' and new.email is null and new.phone is not null and new.owner_id is null) execute function app.lead_phone_only();
select pg_temp.patch_fn('app.lead_outcome(uuid, jsonb)'::regprocedure, $o$follow_up_at = case when v_result in ('won', 'lost') or v_again is null then null else now() + make_interval(mins => v_again) end where$o$,
  $n$called_at = case when v_how = 'call' then now() else called_at end, unanswered = case when v_result in ('no_answer', 'left_message') then l.unanswered + 1 else 0 end,
    follow_up_at = case when v_result in ('won', 'lost') then null when v_again is not null then now() + make_interval(mins => v_again)
      when l.email is null and v_result in ('no_answer', 'left_message') and l.unanswered < 3 then now() + (array['20 hours', '44 hours', '92 hours'])[l.unanswered + 1]::interval end where$n$);
select pg_temp.patch_fn('app.lead_outcome(uuid, jsonb)'::regprocedure, $o$  perform app.lead_todo(l.id, null);$o$, $n$  if l.email is null and v_result in ('no_answer', 'left_message') and v_again is null and l.unanswered = 3 then perform app.lead_say(l.id, null, 'Four tries without an answer. We do not remind you again.'); end if;
  perform app.lead_todo(l.id, null);$n$);
-- a call that is a day late says so and goes on top
select pg_temp.patch_fn('app.lead_follow(timestamptz)'::regprocedure, $o$  -- 5. the person booked$o$, $n$  update app.todo t set title = left('Late: ' || t.title, 160), priority = 1 from app.lead x where t.done_at is null and t.subject = 'lead:' || x.id and x.email is null and x.phone is not null
     and greatest(t.created_at, t.snoozed_until) < p_now - interval '1 day' and t.title not like 'Late: %';
  -- 5. the person booked$n$);

-- ---------------------------------------------------------------- 3. book a call
-- Who it is stays on the lead: a call goes with its lead.
create table app.meeting_hours (
  weekday integer primary key check (weekday between 0 and 6),   -- 0 is Sunday
  opens   time not null,
  closes  time not null,
  check (closes > opens)
);
create table app.meeting (
  id           uuid primary key default gen_random_uuid(),
  lead_id      uuid not null references app.lead (id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  topic        text not null check (topic in ('listing', 'renting', 'other')),
  status       text not null default 'booked' check (status in ('booked', 'cancelled')),
  cancelled_by text check (cancelled_by in ('person', 'us')),
  reminded_at  timestamptz,
  told_at      timestamptz,
  created_at   timestamptz not null default now(),
  check (ends_at > starts_at)
);
create unique index meeting_one_at_a_time on app.meeting (starts_at) where status = 'booked';
create index meeting_lead on app.meeting (lead_id);
insert into app.todo_rule (src, role, admin_only) values ('promo_mail', 'admin', 'An Admin, or a second person from Marketing, approves an email to everybody.');

create function app.meeting_slots(p_now timestamptz default now()) returns setof timestamptz language sql stable security definer set search_path = app, pg_temp as $$
  with c as (select make_interval(mins => greatest(app.setting_int('meeting_minutes'), 5)) as len, (p_now at time zone 'America/Toronto')::date as today),
  t as (select (g at time zone 'America/Toronto') as at, c.len from c cross join generate_series(0, least(app.setting_int('meeting_days_ahead'), 60)) n
          join app.meeting_hours h on h.weekday = extract(dow from c.today + n)
          cross join lateral generate_series(c.today + n + h.opens, c.today + n + h.closes - c.len, c.len) g
         where not exists (select 1 from app.closed_day d where d.account_id is null and d.listing_id is null and (d.kind = 'weekday' and d.weekday = h.weekday
                 or d.kind <> 'weekday' and c.today + n between d.start_date and coalesce(d.end_date, d.start_date))))
  select t.at from t where app.setting_bool('meetings_on') and t.at >= p_now + make_interval(hours => app.setting_int('meeting_notice_hours'))
     and not exists (select 1 from app.meeting m where m.status = 'booked' and m.starts_at < t.at + t.len and m.ends_at > t.at) order by t.at $$;
create function app.api_meeting_slots(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('meetings_on'), 'minutes', app.setting_int('meeting_minutes'), 'slots', (select coalesce(jsonb_agg(s order by s), '[]'::jsonb) from app.meeting_slots() s)) $$;
-- the words of an email about a call: no name and no message, because anyone can type somebody else's address
create function app.meeting_mail(p_code text, m app.meeting, p_more jsonb default '{}') returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select jsonb_build_array(jsonb_build_object('code', p_code, 'to', jsonb_build_array(l.email), 'data', jsonb_build_object('meeting_id', m.id, 'starts_at', m.starts_at, 'minutes', round(extract(epoch from m.ends_at - m.starts_at) / 60), 'topic', m.topic) || p_more))
    from app.lead l where l.id = m.lead_id and l.email is not null), '[]'::jsonb) $$;
create function app.api_meeting_book(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_at timestamptz; v_email text := lower(btrim(coalesce(p ->> 'email', ''))); v_phone text := coalesce(p ->> 'phone', ''); v_name text := left(btrim(coalesce(p ->> 'name', '')), 80); v_topic text := coalesce(p ->> 'topic', 'other'); m app.meeting; v_lead uuid; v_account uuid;
begin
  if not app.setting_bool('meetings_on') then raise exception 'Calls cannot be booked now. Write to us instead.' using errcode = 'P0001'; end if;
  if v_name = '' or v_email !~ '^[^@\s<>,;"]+@[^@\s<>,;"]+\.[a-z]{2,}$' or length(v_email) > 254 or not app.is_e164(v_phone) then raise exception 'Give your name, email address and phone number.' using errcode = 'P0001'; end if;
  if v_topic not in ('listing', 'renting', 'other') then raise exception 'Choose what the call is about.' using errcode = 'P0001'; end if;
  begin v_at := (p ->> 'at')::timestamptz; exception when others then v_at := null; end;
  -- only the server says who is signed in: an address anyone can type ties the call to nobody
  select id into v_account from app.account where id = app.uuid_of(p, 'account_id') and suspended_at is null and deleted_at is null;
  perform pg_advisory_xact_lock(hashtextextended('app.meeting', 0));
  if v_at is null or not exists (select 1 from app.meeting_slots() s where s = v_at) then raise exception 'That time was just taken. Choose another one.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.meeting x join app.lead l on l.id = x.lead_id where x.status = 'booked' and x.starts_at > now() and (lower(l.email) = v_email or l.phone = v_phone)) then
    raise exception 'A call is booked with this address or number already. Our email about it has the link to cancel it, then choose a new time.' using errcode = 'P0001'; end if;
  insert into app.lead (name, email, phone, message, source, form, path, visitor, status, last_contact_at, follow_up_at, next_step, brand_id, account_id, signed_in)
  values (v_name, v_email, v_phone, nullif(left(btrim(coalesce(p ->> 'note', '')), 1000), ''), 'website', 'call', '/book-a-call', nullif(p ->> 'visitor', ''), 'contacted', now(), v_at, 'Call them at the booked time', 'ajar', v_account, v_account) returning id into v_lead;
  insert into app.meeting (lead_id, starts_at, ends_at, topic) values (v_lead, v_at, v_at + make_interval(mins => greatest(app.setting_int('meeting_minutes'), 5)), v_topic) returning * into m;
  perform app.lead_say(v_lead, null, 'They booked a call for ' || to_char(v_at at time zone 'America/Toronto', 'FMMonth FMDD "at" FMHH12:MI am') || '.');
  perform app.act('lead', 'A call was booked', '/staff/leads/' || v_lead, 'created', 'lead', v_lead::text);
  perform app.live_bump(array['leads']);
  return jsonb_build_object('id', m.id, 'lead_id', v_lead, 'staff', app.lead_staff(), 'notices', app.meeting_mail('call_booked', m));
end $$;
create function app.meeting_cancel(p_id uuid, p_by text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare m app.meeting;
begin
  update app.meeting set status = 'cancelled', cancelled_by = p_by where id = p_id and status = 'booked' and starts_at > now() returning * into m;
  if m.id is null then raise exception 'This call is over or was cancelled before.' using errcode = 'P0001'; end if;
  update app.lead set follow_up_at = null, next_step = null where id = m.lead_id;
  perform app.lead_todo(m.lead_id, null);
  perform app.lead_say(m.lead_id, app.me(), case p_by when 'person' then 'They cancelled the call.' else 'We cancelled the call.' end);
  perform app.live_bump(array['leads', 'todos']);
  return app.meeting_mail('call_cancelled', m, jsonb_build_object('by', p_by));
end $$;
create function app.api_meeting(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', m.id, 'starts_at', m.starts_at, 'ends_at', m.ends_at, 'topic', m.topic, 'status', m.status, 'over', m.starts_at <= now()) from app.meeting m where m.id = app.uuid_of(p, 'id') $$;
create function app.api_meeting_cancel(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select jsonb_build_object('notices', app.meeting_cancel(app.uuid_of(p, 'id'), 'person')) $$;
-- every minute: one reminder by email, and ten minutes before the time a To do for who has the lead, or for Support
create function app.api_meetings_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare m app.meeting; v_n jsonb := '[]'; v_ahead interval := make_interval(hours => app.setting_int('meeting_remind_hours'));
begin
  for m in update app.meeting x set reminded_at = now() from app.lead l where l.id = x.lead_id and l.status in ('new', 'contacted', 'qualified', 'quoted') and x.status = 'booked' and x.reminded_at is null and x.starts_at > now()
             and x.starts_at <= now() + v_ahead and x.created_at < x.starts_at - v_ahead returning x.* loop
    v_n := v_n || app.meeting_mail('call_reminder', m);
  end loop;
  for m in update app.meeting x set told_at = now() where x.status = 'booked' and x.told_at is null and x.starts_at <= now() + interval '10 minutes' returning x.* loop
    update app.lead set follow_up_at = null where id = m.lead_id;
    perform app.lead_todo(m.lead_id, left('Call at ' || to_char(m.starts_at at time zone 'America/Toronto', 'FMHH12:MI am') || ', as booked: ' || (select coalesce(name, phone, 'no name') from app.lead where id = m.lead_id), 160))
      where exists (select 1 from app.lead l where l.id = m.lead_id and l.status in ('new', 'contacted', 'qualified', 'quoted'));
  end loop;
  return jsonb_build_object('notices', v_n);
end $$;
create function app.d_meetings(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('meetings_on'), 'hours', (select coalesce(jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens', to_char(h.opens, 'HH24:MI'), 'closes', to_char(h.closes, 'HH24:MI')) order by h.weekday), '[]'::jsonb) from app.meeting_hours h),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'lead_id', l.id, 'name', l.name, 'phone', l.phone, 'topic', m.topic, 'note', l.message, 'starts_at', m.starts_at, 'owner', (select name from app.staff s where s.id = l.owner_id)) order by m.starts_at), '[]'::jsonb)
      from app.meeting m join app.lead l on l.id = m.lead_id where m.status = 'booked' and m.starts_at > now() - interval '1 hour' and app.lead_seen(l.owner_id))) $$;
create function app.d_meeting_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare d integer; a text; b text;
begin
  if p ->> 'do' = 'cancel' then
    perform app.lead_guard((select lead_id from app.meeting where id = app.uuid_of(p, 'id')));
    return jsonb_build_object('ok', true, 'notices', app.meeting_cancel(app.uuid_of(p, 'id'), 'us'));
  end if;
  if p ->> 'do' is distinct from 'hours' then raise exception 'Choose what to do.' using errcode = 'P0001'; end if;
  perform app.need_role('admin', 'support');
  for d in 0..6 loop
    a := btrim(coalesce(p ->> ('opens_' || d), '')); b := btrim(coalesce(p ->> ('closes_' || d), ''));
    if a = '' and b = '' then delete from app.meeting_hours where weekday = d; continue; end if;
    if a !~ '^([01]?\d|2[0-3]):[0-5]\d$' or b !~ '^([01]?\d|2[0-3]):[0-5]\d$' or a::time >= b::time then raise exception 'Give a start and a later end for each day, for example 09:00 and 17:00.' using errcode = 'P0001'; end if;
    insert into app.meeting_hours (weekday, opens, closes) values (d, a::time, b::time) on conflict (weekday) do update set opens = excluded.opens, closes = excluded.closes;
  end loop;
  return jsonb_build_object('ok', true);
end $$;
-- a person with a call ahead has not gone quiet
create function app.meeting_ahead(p_lead uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.meeting m where m.lead_id = p_lead and m.status = 'booked' and m.starts_at > now()) $$;
select pg_temp.patch_fn('app.lead_came_back(app.lead)'::regprocedure, $o$  select exists (select 1 from app.inbound_mail m$o$, $n$  select app.meeting_ahead(l.id) or exists (select 1 from app.inbound_mail m$n$);
select pg_temp.patch_fn('app._agent_follow_ok_lead(app.lead)'::regprocedure, $o$l.merged_into is null and$o$, $n$l.merged_into is null and not app.meeting_ahead(l.id) and$n$);
select pg_temp.patch_fn('app.d_lead(jsonb)'::regprocedure, $o$'typed', app.lead_typed_of(l.id),$o$, $n$'typed', app.lead_typed_of(l.id), 'call', (select jsonb_build_object('id', m.id, 'starts_at', m.starts_at, 'topic', m.topic) from app.meeting m where m.lead_id = l.id and m.status = 'booked' order by m.starts_at desc limit 1),$n$);

-- ---------------------------------------------------------------- 5. one email to everybody who agreed
create table app.promo_mail (
  id          uuid primary key default gen_random_uuid(),
  subject     text not null check (length(subject) between 3 and 120),
  body        text not null check (length(body) between 20 and 4000),
  code        text references app.promo_code (code) on delete set null,
  link        text not null default '/rent' check (link ~ '^/([a-z0-9][a-z0-9/_-]{0,190})?$'),
  send_on     date not null,
  status      text not null default 'draft' check (status in ('draft', 'waiting', 'approved', 'sending', 'sent', 'stopped')),
  note        text check (length(note) <= 300),
  people      integer,
  created_by  uuid references app.staff (id) on delete set null,
  approved_by uuid references app.staff (id) on delete set null,
  approved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index promo_mail_code on app.promo_mail (code);
create index promo_mail_created_by on app.promo_mail (created_by);
create index promo_mail_approved_by on app.promo_mail (approved_by);
create table app.promo_mail_send (
  mail_id uuid not null references app.promo_mail (id) on delete cascade,
  email   text not null check (email = lower(btrim(email))),
  name    text,
  status  text not null default 'waiting' check (status in ('waiting', 'queued', 'skipped')),
  tries   integer not null default 0,
  at      timestamptz,
  primary key (mail_id, email)
);
create index promo_mail_send_waiting on app.promo_mail_send (mail_id) where status = 'waiting';
-- who agreed: the same people and the same check as a greeting (an agreement, no STOP, no open claim, nothing owed)
create function app.promo_mail_people() returns table (email text, name text) language sql stable security definer set search_path = app, pg_temp as $$
  select distinct on (lower(btrim(p.email))) lower(btrim(p.email)), nullif(left(split_part(btrim(coalesce(p.name, '')), ' ', 1), 60), '') from app.greeting_people() p where app.greeting_may(p.email) order by lower(btrim(p.email)), p.name $$;
create function app.promo_mail_code_ok(p_code text, p_day date) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select p_code is null or exists (select 1 from app.promo_code c where c.code = p_code and c.active and c.email is null and (c.expires_at is null or c.expires_at > (p_day + 1)::timestamp at time zone 'America/Toronto') and (c.starts_at is null or c.starts_at <= (p_day + interval '10 hours') at time zone 'America/Toronto') and (c.max_uses is null or c.uses < c.max_uses)) $$;
create function app.d_promo_mails(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('people', (select count(*) from app.promo_mail_people()), 'address', btrim(coalesce(app.setting('invite_mail_address') #>> '{}', '')) <> '', 'day_cap', app.setting_int('email_ses_daily_cap') / 2,
    'codes', (select coalesce(jsonb_agg(c.code order by c.code), '[]'::jsonb) from app.promo_code c where c.active and c.email is null and (c.expires_at is null or c.expires_at > now())),
    'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.send_on desc, x.created_at desc), '[]'::jsonb) from (select m.id, m.subject, m.body, m.code, m.link, m.send_on, m.status, m.note, m.people, m.created_at, (select name from app.staff where id = m.created_by) as author, (select name from app.staff where id = m.approved_by) as approver,
        m.status = 'waiting' and (m.created_by is distinct from app.me() or current_setting('app.staff_role', true) = 'admin') as may_approve,
        (select count(*) from app.promo_mail_send s where s.mail_id = m.id and s.status = 'queued') as queued from app.promo_mail m order by m.send_on desc, m.created_at desc limit 50) x)) $$;
create function app.d_promo_mail_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare m app.promo_mail; v_do text := coalesce(p ->> 'do', ''); v_id uuid := app.uuid_of(p, 'id'); v_today date := (now() at time zone 'America/Toronto')::date; v_hour integer := extract(hour from now() at time zone 'America/Toronto'); v_n integer;
  v_subject text := btrim(regexp_replace(coalesce(p ->> 'subject', ''), '\s+', ' ', 'g')); v_body text := btrim(replace(coalesce(p ->> 'body', ''), E'\r', ''), E' \n\t'); v_code text := nullif(upper(btrim(coalesce(p ->> 'code', ''))), ''); v_link text := coalesce(nullif(btrim(p ->> 'link'), ''), '/rent'); v_on date;
begin
  perform app.need_role('admin', 'marketing');
  if v_id is not null then select * into m from app.promo_mail where id = v_id for update; if m.id is null then raise exception 'That email was not found.' using errcode = 'P0001'; end if; end if;
  if v_do = 'save' then
    if m.status not in ('draft', 'waiting') then raise exception 'This email was approved already. Stop it, then write a new one.' using errcode = 'P0001'; end if;
    begin v_on := (p ->> 'send_on')::date; exception when others then v_on := null; end;
    if length(v_subject) not between 3 and 120 then raise exception 'Write a subject of 3 to 120 characters.' using errcode = 'P0001'; end if;
    if length(v_body) not between 20 and 4000 then raise exception 'Write a message of 20 to 4,000 characters.' using errcode = 'P0001'; end if;
    if v_on is null or v_on not between v_today and v_today + 365 then raise exception 'Choose a day from today, within a year.' using errcode = 'P0001'; end if;
    if v_link !~ '^/([a-z0-9][a-z0-9/_-]{0,190})?$' then raise exception 'The button opens a page of this site, for example /rent.' using errcode = 'P0001'; end if;
    if not app.promo_mail_code_ok(v_code, v_on) then raise exception 'That promo code does not work for everybody on that day.' using errcode = 'P0001'; end if;
    perform app.staff_words_check(v_subject || ' ' || v_body);
    if m.id is null then insert into app.promo_mail (subject, body, code, link, send_on, created_by) values (v_subject, v_body, v_code, v_link, v_on, app.me()) returning * into m;
    -- who changes the words is the author now: the one who wrote them never approves them
    else update app.promo_mail set subject = v_subject, body = v_body, code = v_code, link = v_link, send_on = v_on, status = 'draft', note = null, created_by = app.me(), updated_at = now() where id = m.id; end if;
    update app.todo set done_at = now() where subject = 'promo_mail:' || m.id and done_at is null;
  elsif v_do = 'ask' and m.status = 'draft' then
    update app.promo_mail set status = 'waiting', updated_at = now() where id = m.id;
    insert into app.todo (title, priority, source, kind, role, url, subject) values (left('Approve the email to everybody: ' || m.subject, 160), 2, 'promo_mail', 'promo_mail', 'admin', '/staff/promos?view=mails&on=' || m.id, 'promo_mail:' || m.id) on conflict (subject) where done_at is null do nothing;
  elsif v_do = 'approve' and m.status = 'waiting' then
    if m.created_by is not distinct from app.me() and not app.role_in('admin') then raise exception 'Somebody else approves the email you wrote: a colleague from Marketing or an Admin.' using errcode = 'P0001'; end if;
    if btrim(coalesce(app.setting('invite_mail_address') #>> '{}', '')) = '' then raise exception 'Write our mailing address in Settings first. The law asks for it in an email like this.' using errcode = 'P0001'; end if;
    if m.send_on < v_today or m.send_on = v_today and v_hour >= 20 then raise exception 'That day is over. Change the day, then ask again.' using errcode = 'P0001'; end if;
    if not app.promo_mail_code_ok(m.code, m.send_on) then raise exception 'That promo code does not work for everybody on that day.' using errcode = 'P0001'; end if;
    select count(*) into v_n from app.promo_mail_people();
    if v_n = 0 then raise exception 'Nobody has agreed to emails like this yet.' using errcode = 'P0001'; end if;
    update app.promo_mail set status = 'approved', people = v_n, approved_by = app.me(), approved_at = now(), updated_at = now() where id = m.id;
    update app.todo set done_at = now() where subject = 'promo_mail:' || m.id and done_at is null;
  elsif v_do = 'decline' and m.status = 'waiting' then
    update app.promo_mail set status = 'draft', note = nullif(left(btrim(coalesce(p ->> 'note', '')), 300), ''), updated_at = now() where id = m.id;
    update app.todo set done_at = now() where subject = 'promo_mail:' || m.id and done_at is null;
  elsif v_do = 'stop' and m.status in ('draft', 'waiting', 'approved', 'sending') then
    update app.promo_mail set status = 'stopped', updated_at = now() where id = m.id;
    update app.promo_mail_send set status = 'skipped', at = now() where mail_id = m.id and status = 'waiting';
    update app.notification_outbox o set status = 'suppressed', last_error = 'the email was stopped' where o.template = 'promo_mail' and o.status = 'queued' and o.subject = m.subject and o.to_address in (select w.email from app.promo_mail_send w where w.mail_id = m.id and w.status = 'queued');
    update app.todo set done_at = now() where subject = 'promo_mail:' || m.id and done_at is null;
  else raise exception 'This email was changed just now. Look at it again.' using errcode = 'P0001';
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'promo_mail.' || v_do, m.id::text, jsonb_build_object('people', v_n));
  perform app.live_bump(array['todos']);
  return jsonb_build_object('ok', true, 'id', m.id, 'people', v_n);
end $$;
-- The job. Only from 10 to 20 on its day, or on the two days after when the day's limit was reached; who agreed is asked again for each email.
create function app.promo_mail_next(p_limit integer, p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare m app.promo_mail; w record; v_out jsonb := '[]'; v_day date := (p_now at time zone 'America/Toronto')::date; v_room integer; n integer; v_ok text[];
begin
  perform pg_advisory_xact_lock(hashtextextended('app.promo_mail_next', 0));
  for m in select * from app.promo_mail where status in ('approved', 'sending') and send_on <= v_day order by send_on, created_at for update loop
    if m.send_on < v_day - 2 or not app.promo_mail_code_ok(m.code, v_day) then
      update app.promo_mail_send set status = 'skipped', at = p_now where mail_id = m.id and status = 'waiting';
      update app.promo_mail set status = case when m.status = 'sending' then 'sent' else 'stopped' end, note = case when m.send_on < v_day - 2 then 'The day was over before everybody had it.' else 'The promo code was over before everybody had it.' end, updated_at = p_now where id = m.id;
    elsif m.status = 'approved' and extract(hour from p_now at time zone 'America/Toronto') between 10 and 19 and app.text_stops_known() then
      insert into app.promo_mail_send (mail_id, email, name) select m.id, q.email, q.name from app.promo_mail_people() q on conflict do nothing;
      get diagnostics n = row_count;
      update app.promo_mail set status = 'sending', people = n, updated_at = p_now where id = m.id;
    end if;
  end loop;
  if extract(hour from p_now at time zone 'America/Toronto') not between 10 and 19 or not app.text_stops_known() or btrim(coalesce(app.setting('invite_mail_address') #>> '{}', '')) = '' then return v_out; end if;
  v_room := least(p_limit, app.setting_int('email_ses_daily_cap') / 2 - (select count(*) from app.notification_outbox where status = 'queued' or sent_at > date_trunc('day', now()))::integer);
  if v_room > 0 and exists (select 1 from app.promo_mail_send s join app.promo_mail x on x.id = s.mail_id where s.status = 'waiting' and x.status = 'sending') then
    select array_agg(q.email) into v_ok from app.promo_mail_people() q;
    for w in select s.mail_id, s.email, s.name, x.subject, x.body, x.code, x.link from app.promo_mail_send s join app.promo_mail x on x.id = s.mail_id where s.status = 'waiting' and x.status = 'sending' order by s.tries, x.send_on, s.email limit v_room for update of s skip locked loop
      if w.email = any (v_ok) is not true then update app.promo_mail_send set status = 'skipped', at = p_now where mail_id = w.mail_id and email = w.email; continue; end if;
      update app.promo_mail_send set tries = tries + 1 where mail_id = w.mail_id and email = w.email;
      v_out := v_out || to_jsonb(w);
    end loop;
  end if;
  update app.promo_mail x set status = 'sent', updated_at = p_now where x.status = 'sending' and not exists (select 1 from app.promo_mail_send s where s.mail_id = x.id and s.status = 'waiting');
  return v_out;
end $$;
create function app.api_promo_mail_next(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select jsonb_build_object('address', btrim(coalesce(app.setting('invite_mail_address') #>> '{}', '')), 'rows', app.promo_mail_next(least(coalesce((p ->> 'limit')::integer, 15), 50))) $$;
create function app.api_promo_mail_queue(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.promo_mail_send s set status = 'queued', at = now() from app.promo_mail m where m.id = s.mail_id and m.status = 'sending' and s.mail_id = (p ->> 'mail_id')::uuid and s.email = p ->> 'email' and s.status = 'waiting';
  if not found then return 'false'; end if;
  insert into app.notification_outbox (to_address, subject, html, body_text, category, template, unsubscribe_url) values (p ->> 'email', p ->> 'subject', p ->> 'html', p ->> 'text', 'marketing', 'promo_mail', p ->> 'unsubscribe');
  return 'true';
end $$;
select pg_temp.patch_fn('app.account_erase(uuid)'::regprocedure, $o$  update app.review set body = ''$o$, $n$  delete from app.promo_mail_send w using app.account a where a.id = p_account and w.email = lower(btrim(a.email));
  update app.review set body = ''$n$);

-- ---------------------------------------------------------------- 6. lead finders
create table app.lead_finder (
  account_id uuid primary key references app.account (id) on delete cascade,
  fee_cents  integer not null check (fee_cents between 100 and 1000000),
  active     boolean not null default true,
  added_by   uuid references app.staff (id) on delete set null,
  created_at timestamptz not null default now()
);
create index lead_finder_added_by on app.lead_finder (added_by);
create table app.finder_lead (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid not null references app.account (id) on delete cascade,   -- straight to the account: joining two accounts moves it (0293)
  lead_id    uuid unique references app.lead (id) on delete set null,
  business   text not null check (length(business) between 2 and 80),
  fee_cents  integer not null,                              -- the fee agreed on the day they brought it
  state      text not null default 'open' check (state in ('open', 'ready', 'paid', 'none')),
  why        text check (length(why) <= 300),
  decided_by uuid references app.staff (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index finder_lead_account on app.finder_lead (account_id, created_at desc);
create index finder_lead_decided_by on app.finder_lead (decided_by);
create function app.api_finder_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('active', f.active, 'fee_cents', f.fee_cents, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'business', l.business, 'state', l.state, 'why', l.why, 'fee_cents', l.fee_cents, 'created_at', l.created_at) order by l.created_at desc), '[]'::jsonb)
      from (select * from app.finder_lead x where x.account_id = f.account_id order by x.created_at desc limit 200) l))
    from app.lead_finder f join app.account a on a.id = f.account_id where f.account_id = app.uuid_of(p, 'account_id') and a.suspended_at is null and a.deleted_at is null $$;
create function app.api_finder_bring(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare f app.lead_finder; v_business text := btrim(regexp_replace(coalesce(p ->> 'business', ''), '\s+', ' ', 'g')); v_phone text := coalesce(p ->> 'phone', ''); v_note text := left(btrim(coalesce(p ->> 'note', '')), 1000); v_known boolean; v_lead uuid;
begin
  select x.* into f from app.lead_finder x join app.account a on a.id = x.account_id where x.account_id = app.uuid_of(p, 'account_id') and x.active and a.suspended_at is null and a.deleted_at is null for update of x;
  if f.account_id is null then raise exception 'This page is not open to you.' using errcode = 'P0001'; end if;
  if length(v_business) not between 2 and 80 or not app.is_e164(v_phone) then raise exception 'Give the name and the phone number of the business.' using errcode = 'P0001'; end if;
  if not coalesce((p ->> 'agreed')::boolean, false) then raise exception 'Ask them first if we may call, then tick the box.' using errcode = 'P0001'; end if;
  if (select count(*) from app.finder_lead where account_id = f.account_id and created_at > now() - interval '1 day') >= 30 then raise exception 'That is the most for one day. Send the next ones tomorrow.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finder:' || v_phone, 0));
  v_known := exists (select 1 from app.account where phone = v_phone) or exists (select 1 from app.source_business where phone = v_phone and (claimed_at is not null or opted_out_at is not null)) or exists (select 1 from app.lead where phone = v_phone and status <> 'spam' and created_at > now() - interval '1 year');
  if not v_known then
    insert into app.lead (name, phone, source, form, brand_id, next_step) values (v_business, v_phone, 'finder', 'finder', 'ajar', nullif(left(v_note, 200), '')) returning id into v_lead;
    perform app.lead_say(v_lead, null, 'Brought by a lead finder, who says we may call.' || coalesce(E'\n' || nullif(v_note, ''), ''));
    perform app.act('lead', 'A new lead from a lead finder', '/staff/leads/' || v_lead, 'created', 'lead', v_lead::text);
    perform app.live_bump(array['leads']);
  end if;
  insert into app.finder_lead (account_id, lead_id, business, fee_cents, state, why, decided_at) values (f.account_id, v_lead, v_business, f.fee_cents, case when v_known then 'none' else 'open' end, case when v_known then 'We were in contact with them already.' end, case when v_known then now() end);
  return jsonb_build_object('ok', true, 'known', v_known, 'id', v_lead, 'staff', case when v_known then '[]'::jsonb else app.lead_staff() end);
end $$;
-- the lead is won: the fee is prepared as a To do for Finance. Nothing here pays it. A lead that is opened again takes it back.
create function app.finder_lead_moved() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare f app.finder_lead;
begin
  select * into f from app.finder_lead where lead_id = new.id and state in ('open', 'ready') or lead_id = new.id and state = 'none' and decided_by is null for update;
  if f.id is null then return new; end if;
  update app.finder_lead set state = case when new.status = 'won' then 'ready' when new.status in ('lost', 'spam') then 'none' else 'open' end, why = case when new.status in ('lost', 'spam') then 'They did not list with us.' end,
    decided_at = case when new.status in ('won', 'lost', 'spam') then now() end where id = f.id;
  if new.status = 'won' then
    insert into app.todo (title, priority, source, kind, role, url, subject) values (left('Pay a lead finder ' || to_char(f.fee_cents / 100.0, 'FM$999,990.00') || ' for ' || f.business, 160), 2, 'finder_fee', 'finder_fee', 'finance', '/staff/finders?on=' || f.id, 'finder_fee:' || f.id) on conflict (subject) where done_at is null do nothing;
  else update app.todo set done_at = now() where subject = 'finder_fee:' || f.id and done_at is null;
  end if;
  return new;
end $$;
create trigger finder_lead_moved after update of status on app.lead for each row when (new.status <> 'merged' and new.status is distinct from old.status) execute function app.finder_lead_moved();
insert into app.todo_rule (src, role) values ('finder_fee', 'finance');
create function app.d_lead_finders(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('finders', (select coalesce(jsonb_agg(jsonb_build_object('id', f.account_id, 'name', a.name, 'email', a.email, 'fee_cents', f.fee_cents, 'active', f.active, 'brought', (select count(*) from app.finder_lead l where l.account_id = f.account_id), 'won', (select count(*) from app.finder_lead l where l.account_id = f.account_id and l.state in ('ready', 'paid'))) order by f.active desc, a.name), '[]'::jsonb) from app.lead_finder f join app.account a on a.id = f.account_id),
    'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.state = 'ready' desc, x.created_at desc), '[]'::jsonb) from (select l.id, l.lead_id, l.business, l.state, l.why, l.fee_cents, l.created_at, a.name as finder, a.email as finder_email from app.finder_lead l join app.account a on a.id = l.account_id order by l.state = 'ready' desc, l.created_at desc limit 100) x)) $$;
create function app.d_lead_finder_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; f app.finder_lead; v_do text := coalesce(p ->> 'do', ''); v_fee integer; v_why text := nullif(left(btrim(coalesce(p ->> 'why', '')), 300), '');
begin
  if v_do in ('add', 'stop') then
    perform app.need_role('admin');
    if v_do = 'stop' then update app.lead_finder set active = false where account_id = app.uuid_of(p, 'id'); if not found then raise exception 'That person was not found.' using errcode = 'P0001'; end if;
    else
      select * into a from app.account where email = lower(btrim(coalesce(p ->> 'email', ''))) and suspended_at is null and deleted_at is null and email_verified_at is not null;
      if a.id is null then raise exception 'No account with a confirmed address has that email. Ask them to open one first.' using errcode = 'P0001'; end if;
      v_fee := app.cents_of(p ->> 'fee');
      if v_fee is null or v_fee not between 100 and 1000000 then raise exception 'Write the fee for each business that lists, from $1 to $10,000.' using errcode = 'P0001'; end if;
      insert into app.lead_finder (account_id, fee_cents, added_by) values (a.id, v_fee, app.me()) on conflict (account_id) do update set fee_cents = excluded.fee_cents, active = true;
    end if;
  elsif v_do in ('paid', 'refuse') then
    perform app.need_role('admin', 'finance');
    select * into f from app.finder_lead where id = app.uuid_of(p, 'id') and state = 'ready' for update;
    if f.id is null then raise exception 'This fee was settled before.' using errcode = 'P0001'; end if;
    if v_do = 'refuse' and v_why is null then raise exception 'Say why there is no fee. They read it.' using errcode = 'P0001'; end if;
    if v_do = 'refuse' then perform app.staff_words_check(v_why); end if;
    update app.finder_lead set state = case when v_do = 'paid' then 'paid' else 'none' end, why = case when v_do = 'refuse' then v_why end, decided_by = app.me(), decided_at = now() where id = f.id;
    update app.todo set done_at = now() where subject = 'finder_fee:' || f.id and done_at is null;
  else raise exception 'Choose what to do.' using errcode = 'P0001';
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'lead_finder.' || v_do, coalesce(f.id, a.id, app.uuid_of(p, 'id'))::text, jsonb_build_object('fee_cents', coalesce(f.fee_cents, v_fee)));
  perform app.live_bump(array['todos']);
  return jsonb_build_object('ok', true);
end $$;

-- two leads made one: the booked call and the finder go with the one that stays
select pg_temp.patch_fn('app.d_lead_merge(jsonb)'::regprocedure, $o$  update app.lead_note set lead_id = k.id where lead_id = o.id;$o$, $n$  update app.lead_note set lead_id = k.id where lead_id = o.id;
  update app.meeting set lead_id = k.id where lead_id = o.id;
  update app.finder_lead set lead_id = k.id where lead_id = o.id and not exists (select 1 from app.finder_lead x where x.lead_id = k.id);$n$);

-- ---------------------------------------------------------------- who may call what
do $$ declare t text; f regprocedure; begin
  foreach t in array array['lead_offer', 'meeting_hours', 'meeting', 'promo_mail', 'promo_mail_send', 'lead_finder', 'finder_lead'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('lead_waving', 'lead_turn', 'lead_waves', 'lead_staff', 'd_lead_offers', 'lead_wrote', 'lead_write_stop', 'meeting_slots', 'api_meeting_slots', 'meeting_mail', 'api_meeting_book', 'meeting_cancel',
      'api_meeting', 'api_meeting_cancel', 'api_meetings_due', 'd_meetings', 'd_meeting_do', 'meeting_ahead', 'promo_mail_people', 'promo_mail_code_ok', 'd_promo_mails', 'd_promo_mail_do', 'promo_mail_next', 'api_promo_mail_next', 'api_promo_mail_queue', 'api_finder_mine', 'api_finder_bring', 'finder_lead_moved', 'd_lead_finders', 'd_lead_finder_do') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
insert into app.api_allow (name) values ('meeting_slots'), ('meeting_book'), ('meeting'), ('meeting_cancel'), ('meetings_due'), ('promo_mail_next'), ('promo_mail_queue'), ('finder_mine'), ('finder_bring');
insert into app.door_allow (call, name) values ('staff_read', 'lead_offers'), ('staff_read', 'meetings'), ('staff_do', 'meeting_do'), ('staff_read', 'promo_mails'), ('staff_do', 'promo_mail_do'), ('staff_read', 'lead_finders'), ('staff_do', 'lead_finder_do');
insert into app.door_role (name, roles) values ('lead_offers', '{marketing}'), ('meetings', '{support,marketing}'), ('meeting_do', '{support,marketing}'), ('promo_mails', '{marketing}'), ('promo_mail_do', '{marketing}'), ('lead_finders', '{finance}'), ('lead_finder_do', '{finance}');
insert into app.door_area (name, area) values ('lead_offers', 'users'), ('meetings', 'users'), ('meeting_do', 'users'), ('promo_mails', 'content'), ('promo_mail_do', 'content'), ('lead_finders', 'payments'), ('lead_finder_do', 'payments');

-- what the phone does for the new emails of 0292, and what an Admin who opened a member's account cannot do
insert into app.push_code (code, topic, urgent, why) values ('call_booked', null, false, 'most people who book a call have no account'), ('call_reminder', null, false, 'most people who book a call have no account'), ('call_cancelled', null, false, 'most people who book a call have no account');
select pg_temp.patch_fn('app.act_as_guard(text, jsonb)'::regprocedure, $o$array['pay_begin',$o$, $n$array['pay_begin', 'finder_bring',$n$);

update app.schema_marker set version = 292, applied_at = now();
