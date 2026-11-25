-- 0086: monthly check-in visits for long rentals and the lister step pipeline (round 4).
-- From CarmaCars 4000 to 4002 (check-ins) and 4510 to 4513 (the owner pipeline), through the kit templates
-- sql/checkins.sql.tmpl and sql/steps.sql.tmpl (kit 0.1.8, copied below unchanged), then wired for Ajar:
--   check-ins  a rental of 28 days or more (confirmed or active) gets a check-in about every 30 days: the renter is asked,
--              never required and never charged, to pick a time; the lister looks the item over with the renter (in person
--              or on a video call), answers the checklist and adds at least two photos. A No or damage gives Trust and
--              safety a To do. Emails in Ajar branding: the renter's reminder and one follow-up, both sides when a time is
--              booked, the lister on the day.
--   listers    one pipeline per listing: the lister profile sent, approved (Trust and safety), the listing details, the
--              photos, sent for review, published (Trust and safety). The lister is emailed when it is their turn and
--              when the listing is live; staff get a To do on theirs; a step that waits past the stall days alerts the
--              team; Support nudges (once a day); an Admin marks a step done or not needed.

-- ================================================================== kit sql/checkins.sql.tmpl
-- Monthly check-in visits for long rentals (kit checkins; reference platform release 50, 4000 to 4002). A guest or renter
-- on a long rental (min_nights, 28 by default) is asked, never required and never charged, to let the team look in about
-- once a month: the condition, damage, and whether maintenance is due. What the kit keeps:
--   app.checkin_setting   one row: on by default, min_nights, interval_days (30), lead_days (5: the reminder and the window
--                         either side of the due day), slot_minutes, day_start and day_end (Toronto hours), slot_capacity,
--                         photo_min, the checklist items (wording an Admin may change) and the place words
--   app.checkin_visit     one row a visit: the booking (the business's own id), its number in the stay, the due day, status
--                         (due, booked, done, skipped, cancelled), the picked time and who picked it, the checklist answers,
--                         the photos (storage keys built by the server), damage found, notes, who did it
-- Functions (the server role alone; each business calls them through its own door and sends the notices in its brand):
--   app.checkin_plan(booking, start, end, on)  the visits of a stay: one every interval_days from the start, while it ends
--                                              at least 2 days later; a changed stay cancels what no longer fits
--   app.checkin_slots(visit)                   the free times in the visit's window
--   app.checkin_book(visit, at, by)            a time is picked (by 'guest' or 'staff')
--   app.checkin_complete(visit, staff, p)      the checklist (every item answered, photo_min photos)
--   app.checkin_skip(visit, staff, reason)     not needed this month
--   app.checkin_sweep()                        reminders (lead_days ahead), one follow-up on the due day, today's list;
--                                              returns the notices to send, each once
--   app.checkin_queue()                        staff: booked, due, overdue, and done in the last 30 days
--   app.checkin_read(booking)                  a stay's visits and the free times of the next one
create table app.checkin_setting (
  id            boolean primary key default true check (id),
  enabled       boolean not null default true,
  min_nights    int not null default 28 check (min_nights between 7 and 365),
  interval_days int not null default 30 check (interval_days between 7 and 120),
  lead_days     int not null default 5 check (lead_days between 1 and 30),
  slot_minutes  int not null default 30 check (slot_minutes in (15, 20, 30, 45, 60)),
  day_start     int not null default 10 check (day_start between 6 and 20),
  day_end       int not null default 18 check (day_end between 8 and 22 and day_end > day_start),
  slot_capacity int not null default 2 check (slot_capacity between 1 and 10),
  photo_min     int not null default 4 check (photo_min between 0 and 12),
  checklist     text[] not null default array['General condition is good', 'No new damage', 'Nothing needs maintenance'] check (cardinality(checklist) between 1 and 20),
  place_text    text not null default 'At the place of the rental' check (char_length(place_text) between 3 and 200),
  updated_at    timestamptz not null default now()
);
insert into app.checkin_setting default values;

create table app.checkin_visit (
  id            uuid primary key default gen_random_uuid(),
  booking_id    uuid not null,
  seq           int not null check (seq >= 1),
  due_on        date not null,
  status        text not null default 'due' check (status in ('due', 'booked', 'done', 'skipped', 'cancelled')),
  slot_at       timestamptz,
  picked_by     text check (picked_by in ('guest', 'staff')),
  reminded_at   timestamptz,
  followup_at   timestamptz,
  today_at      timestamptz,
  checklist     jsonb check (checklist is null or jsonb_typeof(checklist) = 'object'),
  photos        text[] not null default '{}' check (cardinality(photos) <= 20),
  damage_found  boolean,
  notes         text check (char_length(notes) <= 2000),
  done_at       timestamptz,
  done_by       uuid,
  closed_reason text check (char_length(closed_reason) <= 200),
  created_at    timestamptz not null default now(),
  unique (booking_id, seq),
  check (status <> 'booked' or slot_at is not null),
  check (status <> 'done' or done_at is not null)
);
create index checkin_visit_status_idx on app.checkin_visit (status, due_on);
create index checkin_visit_slot_idx on app.checkin_visit (slot_at) where status = 'booked';
create index checkin_visit_done_by_idx on app.checkin_visit (done_by);
alter table app.checkin_setting enable row level security;
alter table app.checkin_visit enable row level security;
revoke all on app.checkin_setting, app.checkin_visit from public, anon, authenticated;

create function app._checkin_window(v app.checkin_visit, s app.checkin_setting) returns tstzrange
language sql stable set search_path = pg_catalog, pg_temp as $$
  select tstzrange(((v.due_on - s.lead_days)::timestamp) at time zone 'America/Toronto', ((v.due_on + s.lead_days + 1)::timestamp) at time zone 'America/Toronto')
$$;

create function app.checkin_plan(p_booking uuid, p_start timestamptz, p_end timestamptz, p_on boolean default true) returns int
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare s app.checkin_setting; d date; k int := 0; v_start date := (p_start at time zone 'America/Toronto')::date; v_end date := (p_end at time zone 'America/Toronto')::date;
begin
  select * into s from app.checkin_setting;
  if not p_on or not s.enabled or v_end - v_start < s.min_nights then
    update app.checkin_visit set status = 'cancelled', closed_reason = 'The stay is not a long one any more' where booking_id = p_booking and status in ('due', 'booked');
    return 0;
  end if;
  loop
    k := k + 1;
    d := v_start + k * s.interval_days;
    exit when d > v_end - 2 or k > 24;
    insert into app.checkin_visit (booking_id, seq, due_on) values (p_booking, k, d)
    on conflict (booking_id, seq) do update set due_on = excluded.due_on, status = case when app.checkin_visit.status = 'cancelled' then 'due' else app.checkin_visit.status end,
      closed_reason = case when app.checkin_visit.status = 'cancelled' then null else app.checkin_visit.closed_reason end
      where app.checkin_visit.status in ('due', 'cancelled');
  end loop;
  update app.checkin_visit set status = 'cancelled', slot_at = null, closed_reason = 'The stay ends before this visit' where booking_id = p_booking and seq >= k and status in ('due', 'booked');
  return (select count(*) from app.checkin_visit where booking_id = p_booking and status in ('due', 'booked'))::int;
end $$;

create function app.checkin_slots(p_visit uuid) returns timestamptz[]
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare s app.checkin_setting; v app.checkin_visit; w tstzrange; d date; t timestamptz; v_out timestamptz[] := '{}';
begin
  select * into s from app.checkin_setting;
  select * into v from app.checkin_visit where id = p_visit;
  if v.id is null or v.status not in ('due', 'booked') then return v_out; end if;
  w := app._checkin_window(v, s);
  for d in select generate_series(greatest(v.due_on - s.lead_days, (now() at time zone 'America/Toronto')::date), v.due_on + s.lead_days, interval '1 day')::date loop
    for t in select generate_series(((d + make_time(s.day_start, 0, 0))::timestamp) at time zone 'America/Toronto',
                                    ((d + make_time(s.day_end, 0, 0))::timestamp) at time zone 'America/Toronto' - make_interval(mins => s.slot_minutes),
                                    make_interval(mins => s.slot_minutes)) loop
      if t > now() + interval '2 hours' and t <@ w
         and (select count(*) from app.checkin_visit x where x.status = 'booked' and x.slot_at = t and x.id <> v.id) < s.slot_capacity then
        v_out := v_out || t;
      end if;
    end loop;
  end loop;
  return v_out;
end $$;

create function app.checkin_book(p_visit uuid, p_at timestamptz, p_by text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v app.checkin_visit;
begin
  if p_by not in ('guest', 'staff') then raise exception 'Not a known person.' using errcode = '22023'; end if;
  select * into v from app.checkin_visit where id = p_visit for update;
  if v.id is null or v.status not in ('due', 'booked') then raise exception 'This check-in is not open.' using errcode = 'P0002'; end if;
  if not (p_at = any (app.checkin_slots(p_visit))) then raise exception 'That time is not free. Pick another.' using errcode = '22023'; end if;
  update app.checkin_visit set status = 'booked', slot_at = p_at, picked_by = p_by, today_at = null where id = p_visit returning * into v;
  return to_jsonb(v);
end $$;

create function app.checkin_complete(p_visit uuid, p_staff uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare s app.checkin_setting; v app.checkin_visit; v_photos text[]; i text;
begin
  select * into s from app.checkin_setting;
  select * into v from app.checkin_visit where id = p_visit for update;
  if v.id is null or v.status not in ('due', 'booked') then raise exception 'This check-in is not open.' using errcode = 'P0002'; end if;
  if jsonb_typeof(p -> 'checklist') is distinct from 'object' then raise exception 'Answer every checklist item.' using errcode = '22023'; end if;
  foreach i in array s.checklist loop
    if jsonb_typeof(p -> 'checklist' -> i) is distinct from 'boolean' then raise exception 'Answer every checklist item: %', i using errcode = '22023'; end if;
  end loop;
  select coalesce(array_agg(x), '{}') into v_photos from jsonb_array_elements_text(coalesce(p -> 'photos', '[]')) x;
  if cardinality(v_photos) < s.photo_min then raise exception 'Add at least % photos.', s.photo_min using errcode = '22023'; end if;
  if exists (select 1 from unnest(v_photos) x where x !~ '^[a-z0-9][a-z0-9/_.-]{5,200}$' or x like '%..%') then raise exception 'A photo was not uploaded here.' using errcode = '22023'; end if;
  update app.checkin_visit set status = 'done', done_at = now(), done_by = p_staff, checklist = p -> 'checklist', photos = v_photos,
    damage_found = coalesce((p ->> 'damage_found')::boolean, false), notes = nullif(btrim(coalesce(p ->> 'notes', '')), '') where id = p_visit returning * into v;
  return to_jsonb(v);
end $$;

create function app.checkin_skip(p_visit uuid, p_staff uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why it is skipped.' using errcode = '22023'; end if;
  update app.checkin_visit set status = 'skipped', closed_reason = btrim(p_reason), done_by = p_staff where id = p_visit and status in ('due', 'booked');
  if not found then raise exception 'This check-in is not open.' using errcode = 'P0002'; end if;
end $$;

-- The notices due now, each returned once: reminder (lead_days before, no time picked), followup (the due day, still no
-- time), today (a booked visit today, for staff). The business sends them in its brand.
create function app.checkin_sweep() returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare s app.checkin_setting; v_today date := (now() at time zone 'America/Toronto')::date; v_out jsonb := '[]'; r app.checkin_visit;
begin
  select * into s from app.checkin_setting;
  if not s.enabled then return v_out; end if;
  for r in update app.checkin_visit set reminded_at = now() where status = 'due' and reminded_at is null and due_on - s.lead_days <= v_today and due_on >= v_today returning * loop
    v_out := v_out || jsonb_build_object('kind', 'reminder', 'visit', r.id, 'booking', r.booking_id, 'due_on', r.due_on);
  end loop;
  for r in update app.checkin_visit set followup_at = now() where status = 'due' and followup_at is null and reminded_at is not null and due_on <= v_today and due_on + s.lead_days >= v_today returning * loop
    v_out := v_out || jsonb_build_object('kind', 'followup', 'visit', r.id, 'booking', r.booking_id, 'due_on', r.due_on);
  end loop;
  for r in update app.checkin_visit set today_at = now() where status = 'booked' and today_at is null and (slot_at at time zone 'America/Toronto')::date = v_today returning * loop
    v_out := v_out || jsonb_build_object('kind', 'today', 'visit', r.id, 'booking', r.booking_id, 'slot_at', r.slot_at);
  end loop;
  return v_out;
end $$;

create function app.checkin_queue() returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('settings', (select to_jsonb(s) from app.checkin_setting s),
    'visits', coalesce((select jsonb_agg(to_jsonb(v) || jsonb_build_object('bucket',
        case when v.status = 'done' then 'done' when v.status = 'booked' then 'booked'
             when v.due_on + (select lead_days from app.checkin_setting) < (now() at time zone 'America/Toronto')::date then 'overdue' else 'due' end)
        order by coalesce(v.slot_at, v.due_on::timestamptz))
      from app.checkin_visit v
     where v.status in ('due', 'booked') and v.due_on - (select lead_days from app.checkin_setting) <= (now() at time zone 'America/Toronto')::date + 7
        or (v.status = 'done' and v.done_at > now() - interval '30 days')), '[]'))
$$;

create function app.checkin_read(p_booking uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('settings', (select jsonb_build_object('enabled', s.enabled, 'interval_days', s.interval_days, 'checklist', s.checklist, 'photo_min', s.photo_min, 'place_text', s.place_text) from app.checkin_setting s),
    'visits', coalesce((select jsonb_agg(to_jsonb(v) order by v.seq) from app.checkin_visit v where v.booking_id = p_booking), '[]'),
    'next', (select to_jsonb(v) || jsonb_build_object('slots', to_jsonb(app.checkin_slots(v.id))) from app.checkin_visit v
              where v.booking_id = p_booking and v.status in ('due', 'booked') order by v.seq limit 1))
$$;

create function app.checkin_settings_save(p jsonb) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  update app.checkin_setting set
    enabled = coalesce((p ->> 'enabled')::boolean, enabled), min_nights = coalesce((p ->> 'min_nights')::int, min_nights),
    interval_days = coalesce((p ->> 'interval_days')::int, interval_days), lead_days = coalesce((p ->> 'lead_days')::int, lead_days),
    slot_minutes = coalesce((p ->> 'slot_minutes')::int, slot_minutes), day_start = coalesce((p ->> 'day_start')::int, day_start),
    day_end = coalesce((p ->> 'day_end')::int, day_end), slot_capacity = coalesce((p ->> 'slot_capacity')::int, slot_capacity),
    photo_min = coalesce((p ->> 'photo_min')::int, photo_min), place_text = coalesce(nullif(btrim(p ->> 'place_text'), ''), place_text),
    checklist = coalesce((select array_agg(btrim(x)) from jsonb_array_elements_text(p -> 'checklist') x where btrim(x) <> ''), checklist), updated_at = now()
  where id;
end $$;

revoke all on function app._checkin_window(app.checkin_visit, app.checkin_setting), app.checkin_plan(uuid, timestamptz, timestamptz, boolean), app.checkin_slots(uuid),
  app.checkin_book(uuid, timestamptz, text), app.checkin_complete(uuid, uuid, jsonb), app.checkin_skip(uuid, uuid, text), app.checkin_sweep(), app.checkin_queue(),
  app.checkin_read(uuid), app.checkin_settings_save(jsonb) from public, anon, authenticated;
grant execute on function app._checkin_window(app.checkin_visit, app.checkin_setting), app.checkin_plan(uuid, timestamptz, timestamptz, boolean), app.checkin_slots(uuid), app.checkin_book(uuid, timestamptz, text),
  app.checkin_complete(uuid, uuid, jsonb), app.checkin_skip(uuid, uuid, text), app.checkin_sweep(), app.checkin_queue(), app.checkin_read(uuid), app.checkin_settings_save(jsonb) to service_role;
grant select, insert, update, delete on app.checkin_setting, app.checkin_visit to service_role;

-- ================================================================== kit sql/steps.sql.tmpl
-- The owner or supplier step pipeline (kit steps; reference platform release 50, 4510 to 4513): onboarding as one
-- guided pipeline per subject (a property, a listing, a supplier), with one next action for the right person, nudges,
-- stall alerts and an Admin override. Built for marketplaces with owners or listers.
--   app.step_flow      one row a pipeline: its title, on, the days a stage may wait before it stalls (3)
--   app.step_def       the stages of a flow in order, with who acts (owner, sales, ops, admin), the action in the owner's
--                      and in staff's words, what to bring, where, the expected time and the call script (wording an Admin
--                      may change: a table, not code)
--   app.step_pipeline  one row a subject: its owner, the stage and since when, who was told, nudges, stalled
--   app.step_override  an Admin marks a stage done or not needed (or takes that back), with a note; audited by the business
-- The business answers what is true with its own function, defined after this template:
--   app.step_facts(flow text, subject uuid) returns jsonb
--     {"owner_id": uuid, "name": "the subject's name", "owner_name": "...", "codes": {"<code>": {"done": bool, "needed": bool,
--      "items": [{"label": "...", "done": bool}], "href": "/where/to/act"}}}
--   app.step_subjects(flow text) returns setof uuid      the subjects in the pipeline now
-- Functions (the server role alone, through the business's door):
--   app.step_track(flow, subject)        every stage done, current, later or not needed; the current one's actor, action,
--                                        blockers (its items not done) and days in stage
--   app.step_sweep()                     every flow: the pipeline rows kept current; returns the notices to send, each
--                                        once: your_turn (the owner), staff_turn (a To do for sales, ops or an Admin),
--                                        stalled (the Admins, after stall_days), listed (every stage done)
--   app.step_board(flow)                 every subject by stage, days in stage, the next action and whose it is
--   app.step_nudge(flow, subject, by)    a nudge was sent (the business sends it); counted
--   app.step_override_set(flow, subject, code, status, note, by)
create table app.step_flow (
  flow        text primary key check (flow ~ '^[a-z][a-z_]{2,30}$'),
  title       text not null check (char_length(title) between 3 and 80),
  enabled     boolean not null default true,
  stall_days  int not null default 3 check (stall_days between 1 and 60),
  updated_at  timestamptz not null default now()
);
create table app.step_def (
  flow          text not null references app.step_flow on delete cascade,
  code          text not null check (code ~ '^[a-z][a-z_]{1,30}$'),
  label         text not null check (char_length(label) between 3 and 80),
  sort          int not null,
  actor         text not null check (actor in ('owner', 'sales', 'ops', 'admin')),
  owner_action  text not null check (char_length(owner_action) between 3 and 300),
  staff_action  text not null check (char_length(staff_action) between 3 and 300),
  bring         text check (char_length(bring) <= 300),
  where_text    text check (char_length(where_text) <= 300),
  expected      text not null check (char_length(expected) between 3 and 80),
  call_script   text not null check (char_length(call_script) between 10 and 600),
  updated_at    timestamptz not null default now(),
  primary key (flow, code),
  unique (flow, sort)
);
create table app.step_pipeline (
  flow           text not null references app.step_flow on delete cascade,
  subject_id     uuid not null,
  owner_id       uuid,
  stage          text,
  actor          text check (actor in ('owner', 'sales', 'ops', 'admin')),
  since          timestamptz not null default now(),
  told_stage     text,
  stalled_stage  text,
  nudges         int not null default 0,
  last_nudge_at  timestamptz,
  done_at        timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (flow, subject_id)
);
create index step_pipeline_owner_idx on app.step_pipeline (owner_id);
create index step_pipeline_stage_idx on app.step_pipeline (flow, stage, since);
create table app.step_override (
  flow        text not null,
  subject_id  uuid not null,
  code        text not null,
  status      text not null check (status in ('done', 'not_needed')),
  note        text not null check (char_length(btrim(note)) between 3 and 300),
  by_staff    uuid,
  at          timestamptz not null default now(),
  primary key (flow, subject_id, code),
  foreign key (flow, code) references app.step_def on delete cascade
);
create index step_override_code_idx on app.step_override (flow, code);
create index step_override_by_idx on app.step_override (by_staff);
alter table app.step_flow enable row level security;
alter table app.step_def enable row level security;
alter table app.step_pipeline enable row level security;
alter table app.step_override enable row level security;
revoke all on app.step_flow, app.step_def, app.step_pipeline, app.step_override from public, anon, authenticated;

set local check_function_bodies = off;

create function app.step_track(p_flow text, p_subject uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare f app.step_flow; fx jsonb; d app.step_def; o app.step_override; c jsonb; st text; cur app.step_def; stages jsonb := '[]'; n_done int := 0; n_all int := 0; p app.step_pipeline;
  v_items jsonb; v_block jsonb;
begin
  select * into f from app.step_flow where flow = p_flow;
  if f.flow is null then raise exception 'No such pipeline.' using errcode = 'P0002'; end if;
  fx := app.step_facts(p_flow, p_subject);
  if fx is null then raise exception 'No such subject.' using errcode = 'P0002'; end if;
  select * into p from app.step_pipeline where flow = p_flow and subject_id = p_subject;
  for d in select * from app.step_def where flow = p_flow order by sort loop
    c := coalesce(fx -> 'codes' -> d.code, '{}');
    select * into o from app.step_override where flow = p_flow and subject_id = p_subject and code = d.code;
    v_items := coalesce(c -> 'items', '[]');
    st := case when o.status = 'not_needed' or (o.status is null and (c ->> 'needed')::boolean is false) then 'not_needed'
               when o.status = 'done' or coalesce((c ->> 'done')::boolean, false) then 'done'
               when cur.code is null then 'current' else 'todo' end;
    if st = 'current' then cur := d; end if;
    if st <> 'not_needed' then n_all := n_all + 1; end if;
    if st = 'done' then n_done := n_done + 1; end if;
    select coalesce(jsonb_agg(i ->> 'label'), '[]') into v_block from jsonb_array_elements(v_items) i where st = 'current' and not coalesce((i ->> 'done')::boolean, false);
    stages := stages || jsonb_build_object('code', d.code, 'label', d.label, 'state', st, 'actor', d.actor, 'owner_action', d.owner_action, 'staff_action', d.staff_action,
      'bring', d.bring, 'where', d.where_text, 'expected', d.expected, 'call_script', d.call_script, 'items', v_items, 'href', c ->> 'href', 'blockers', v_block,
      'override', case when o.status is not null then jsonb_build_object('status', o.status, 'note', o.note, 'at', o.at) end);
  end loop;
  return jsonb_build_object('flow', p_flow, 'title', f.title, 'subject_id', p_subject, 'name', fx ->> 'name', 'owner_id', fx ->> 'owner_id', 'owner_name', fx ->> 'owner_name',
    'stages', stages, 'stage', cur.code, 'actor', cur.actor, 'done', n_done, 'total', n_all, 'stall_days', f.stall_days,
    'since', coalesce(case when p.stage is not distinct from cur.code then p.since end, now()),
    'days_in_stage', coalesce(case when p.stage is not distinct from cur.code then floor(extract(epoch from now() - p.since) / 86400)::int end, 0),
    'nudges', coalesce(p.nudges, 0), 'last_nudge_at', p.last_nudge_at);
end $$;

create function app.step_sweep() returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare f app.step_flow; s uuid; t jsonb; p app.step_pipeline; v_out jsonb := '[]'; v_stage text; v_actor text;
begin
  for f in select * from app.step_flow where enabled loop
    for s in select x from app.step_subjects(f.flow) x loop
      t := app.step_track(f.flow, s);
      v_stage := t ->> 'stage'; v_actor := t ->> 'actor';
      select * into p from app.step_pipeline where flow = f.flow and subject_id = s for update;
      if p.flow is null then
        insert into app.step_pipeline (flow, subject_id, owner_id, stage, actor) values (f.flow, s, (t ->> 'owner_id')::uuid, v_stage, v_actor) returning * into p;
      elsif p.stage is distinct from v_stage then
        update app.step_pipeline set stage = v_stage, actor = v_actor, since = now(), stalled_stage = null, updated_at = now(),
          owner_id = (t ->> 'owner_id')::uuid, done_at = case when v_stage is null then now() end where flow = f.flow and subject_id = s returning * into p;
      end if;
      if v_stage is null then
        if p.told_stage is distinct from '__listed' then
          update app.step_pipeline set told_stage = '__listed' where flow = f.flow and subject_id = s;
          v_out := v_out || jsonb_build_object('kind', 'listed', 'flow', f.flow, 'subject', s, 'owner_id', t ->> 'owner_id', 'name', t ->> 'name');
        end if;
        continue;
      end if;
      if p.told_stage is distinct from v_stage then
        update app.step_pipeline set told_stage = v_stage where flow = f.flow and subject_id = s;
        v_out := v_out || jsonb_build_object('kind', case when v_actor = 'owner' then 'your_turn' else 'staff_turn' end, 'flow', f.flow, 'subject', s,
          'owner_id', t ->> 'owner_id', 'name', t ->> 'name', 'stage', v_stage, 'actor', v_actor,
          'action', (select case when v_actor = 'owner' then x ->> 'owner_action' else x ->> 'staff_action' end from jsonb_array_elements(t -> 'stages') x where x ->> 'code' = v_stage));
      end if;
      if p.since < now() - make_interval(days => f.stall_days) and p.stalled_stage is distinct from v_stage then
        update app.step_pipeline set stalled_stage = v_stage where flow = f.flow and subject_id = s;
        v_out := v_out || jsonb_build_object('kind', 'stalled', 'flow', f.flow, 'subject', s, 'owner_id', t ->> 'owner_id', 'name', t ->> 'name', 'stage', v_stage, 'actor', v_actor,
          'days', floor(extract(epoch from now() - p.since) / 86400)::int);
      end if;
    end loop;
  end loop;
  return v_out;
end $$;

create function app.step_board(p_flow text) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('flow', f.flow, 'title', f.title, 'stall_days', f.stall_days,
    'stages', coalesce((select jsonb_agg(jsonb_build_object('code', d.code, 'label', d.label, 'actor', d.actor, 'expected', d.expected, 'call_script', d.call_script) order by d.sort) from app.step_def d where d.flow = f.flow), '[]'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('subject_id', p.subject_id, 'owner_id', p.owner_id, 'stage', p.stage, 'actor', p.actor, 'since', p.since,
        'days_in_stage', floor(extract(epoch from now() - p.since) / 86400)::int, 'stalled', p.stage is not null and p.since < now() - make_interval(days => f.stall_days),
        'nudges', p.nudges, 'last_nudge_at', p.last_nudge_at, 'done_at', p.done_at,
        'next_action', (select case when d.actor = 'owner' then d.owner_action else d.staff_action end from app.step_def d where d.flow = p.flow and d.code = p.stage))
        order by p.stage is null, p.since) from app.step_pipeline p where p.flow = f.flow), '[]'))
  from app.step_flow f where f.flow = p_flow
$$;

create function app.step_nudge(p_flow text, p_subject uuid, p_by uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare p app.step_pipeline;
begin
  select * into p from app.step_pipeline where flow = p_flow and subject_id = p_subject for update;
  if p.flow is null or p.stage is null then raise exception 'Nothing is waiting on this one.' using errcode = 'P0002'; end if;
  if p.actor <> 'owner' then raise exception 'It is the team''s turn, not the owner''s.' using errcode = '22023'; end if;
  if p.last_nudge_at > now() - interval '20 hours' then raise exception 'A nudge went out in the last day. Wait before sending another.' using errcode = '22023'; end if;
  update app.step_pipeline set nudges = nudges + 1, last_nudge_at = now(), updated_at = now() where flow = p_flow and subject_id = p_subject returning * into p;
  return app.step_track(p_flow, p_subject) || jsonb_build_object('nudged_by', p_by);
end $$;

create function app.step_override_set(p_flow text, p_subject uuid, p_code text, p_status text, p_note text, p_by uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not exists (select 1 from app.step_def where flow = p_flow and code = p_code) then raise exception 'No such stage.' using errcode = 'P0002'; end if;
  if p_status is null then
    delete from app.step_override where flow = p_flow and subject_id = p_subject and code = p_code;
  else
    if p_status not in ('done', 'not_needed') then raise exception 'A stage is marked done or not needed.' using errcode = '22023'; end if;
    if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Write why (it is kept with the stage).' using errcode = '22023'; end if;
    insert into app.step_override (flow, subject_id, code, status, note, by_staff) values (p_flow, p_subject, p_code, p_status, btrim(p_note), p_by)
    on conflict (flow, subject_id, code) do update set status = excluded.status, note = excluded.note, by_staff = excluded.by_staff, at = now();
  end if;
  return app.step_track(p_flow, p_subject);
end $$;

revoke all on function app.step_track(text, uuid), app.step_sweep(), app.step_board(text), app.step_nudge(text, uuid, uuid),
  app.step_override_set(text, uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function app.step_track(text, uuid), app.step_sweep(), app.step_board(text), app.step_nudge(text, uuid, uuid),
  app.step_override_set(text, uuid, text, text, text, uuid) to service_role;
grant select, insert, update, delete on app.step_flow, app.step_def, app.step_pipeline, app.step_override to service_role;

-- ================================================================== Ajar: check-ins
update app.checkin_setting set place_text = 'Where you hand the item over, or on a video call', photo_min = 2,
  checklist = array['The item is clean and complete', 'No new damage', 'It works as it should', 'Nothing needs a repair or a part'];
create index checkin_visit_booking_idx on app.checkin_visit (booking_id);
alter table app.checkin_visit add constraint checkin_visit_request_fk foreign key (booking_id) references app.rent_request (id) on delete cascade;

create table app.checkin_photo (
  id           uuid primary key default gen_random_uuid(),
  visit_id     uuid not null references app.checkin_visit (id) on delete cascade,
  storage_key  text not null unique check (storage_key ~ '^checkin/[a-z0-9/_.-]+$'),
  content_type text not null check (content_type in ('image/jpeg', 'image/png')),
  bytes        integer not null check (bytes > 0),
  by_account   uuid references app.account (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index checkin_photo_visit on app.checkin_photo (visit_id);
create index checkin_photo_by on app.checkin_photo (by_account);
alter table app.checkin_photo enable row level security;
revoke all on app.checkin_photo from public, anon, authenticated;
grant select, insert, update, delete on app.checkin_photo to service_role;

create function app.checkin_people(p_visit uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('request_id', q.id, 'number', q.number, 'title', l.title, 'renter_id', q.renter_id, 'lister_id', q.lister_id,
    'renter_email', r.email, 'renter_first', split_part(r.name, ' ', 1), 'lister_email', s.email, 'lister_first', split_part(s.name, ' ', 1))
  from app.checkin_visit v join app.rent_request q on q.id = v.booking_id join app.listing l on l.id = q.listing_id join app.account r on r.id = q.renter_id join app.account s on s.id = q.lister_id
  where v.id = p_visit $$;

-- The minute job (rentals): visits kept in step with the rentals, then the notices due, as emails for the server to send.
create function app.api_checkins_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare k record; n jsonb; w jsonb; v_out jsonb := '[]';
begin
  for k in select q.id, q.start_date, q.end_date, q.status from app.rent_request q
            where q.end_date >= current_date - 1 and (q.status in ('confirmed', 'active') or exists (select 1 from app.checkin_visit v where v.booking_id = q.id and v.status in ('due', 'booked'))) loop
    perform app.checkin_plan(k.id, (k.start_date::timestamp) at time zone 'America/Toronto', ((k.end_date + 1)::timestamp) at time zone 'America/Toronto', k.status in ('confirmed', 'active'));
  end loop;
  for n in select x from jsonb_array_elements(app.checkin_sweep()) x loop
    w := app.checkin_people((n ->> 'visit')::uuid);
    if n ->> 'kind' in ('reminder', 'followup') then
      v_out := v_out || jsonb_build_object('code', case when n ->> 'kind' = 'reminder' then 'renter_checkin_due' else 'renter_checkin_followup' end, 'to', jsonb_build_array(w ->> 'renter_email'),
        'data', jsonb_build_object('first', w ->> 'renter_first', 'title', w ->> 'title', 'number', w ->> 'number', 'id', w ->> 'request_id', 'due_on', n ->> 'due_on', 'lister_first', w ->> 'lister_first'));
    elsif n ->> 'kind' = 'today' then
      v_out := v_out || jsonb_build_object('code', 'lister_checkin_today', 'to', jsonb_build_array(w ->> 'lister_email'),
        'data', jsonb_build_object('first', w ->> 'lister_first', 'title', w ->> 'title', 'number', w ->> 'number', 'id', w ->> 'request_id', 'slot_at', n ->> 'slot_at', 'renter_first', w ->> 'renter_first', 'role', 'lister'));
    end if;
  end loop;
  return jsonb_build_object('notices', v_out);
end $$;

-- The two sides of a rental: the visits, the free times and the photos.
create function app.api_checkin_view(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_role text := app.handover_role(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id')); r jsonb;
begin
  if v_role is null then return null; end if;
  r := app.checkin_read(app.uuid_of(p, 'id'));
  if jsonb_array_length(r -> 'visits') = 0 then return null; end if;
  return r || jsonb_build_object('role', v_role, 'photos', coalesce((select jsonb_agg(jsonb_build_object('id', ph.id, 'visit_id', ph.visit_id, 'key', ph.storage_key) order by ph.created_at)
    from app.checkin_photo ph join app.checkin_visit v on v.id = ph.visit_id where v.booking_id = app.uuid_of(p, 'id')), '[]'));
end $$;

create function app.checkin_booked_notices(p_visit uuid, p_at timestamptz) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_array(
    jsonb_build_object('code', 'renter_checkin_booked', 'to', jsonb_build_array(w ->> 'renter_email'), 'data', jsonb_build_object('first', w ->> 'renter_first', 'title', w ->> 'title', 'number', w ->> 'number', 'id', w ->> 'request_id', 'slot_at', p_at, 'other_first', w ->> 'lister_first')),
    jsonb_build_object('code', 'lister_checkin_booked', 'to', jsonb_build_array(w ->> 'lister_email'), 'data', jsonb_build_object('first', w ->> 'lister_first', 'title', w ->> 'title', 'number', w ->> 'number', 'id', w ->> 'request_id', 'slot_at', p_at, 'other_first', w ->> 'renter_first', 'role', 'lister')))
  from (select app.checkin_people(p_visit) w) x $$;

-- The renter picks a time (or moves it).
create function app.api_checkin_pick(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.checkin_visit;
begin
  select * into v from app.checkin_visit where id = app.uuid_of(p, 'visit');
  if v.id is null or app.handover_role(v.booking_id, app.uuid_of(p, 'account_id')) is distinct from 'renter' then raise exception 'That check-in was not found.' using errcode = 'P0001'; end if;
  perform app.checkin_book(v.id, (p ->> 'at')::timestamptz, 'guest');
  return jsonb_build_object('ok', true, 'notices', app.checkin_booked_notices(v.id, (p ->> 'at')::timestamptz));
end $$;

-- The lister's photos and checklist.
create function app.api_checkin_photo_add(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.checkin_visit;
begin
  select * into v from app.checkin_visit where id = app.uuid_of(p, 'id');
  if v.id is null or app.handover_role(v.booking_id, app.uuid_of(p, 'account_id')) is distinct from 'lister' then raise exception 'That check-in was not found.' using errcode = 'P0001'; end if;
  if v.status not in ('due', 'booked') then raise exception 'This check-in is closed.' using errcode = 'P0001'; end if;
  if (select count(*) from app.checkin_photo where visit_id = v.id) >= 12 then raise exception 'A check-in holds up to 12 photos.' using errcode = 'P0001'; end if;
  insert into app.checkin_photo (visit_id, storage_key, content_type, bytes, by_account) values (v.id, p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer, app.uuid_of(p, 'account_id'));
  return jsonb_build_object('count', (select count(*) from app.checkin_photo where visit_id = v.id));
end $$;

create function app.checkin_finish(p_visit uuid, p_staff uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare w jsonb := app.checkin_people(p_visit); r jsonb; v_keys jsonb;
begin
  select coalesce(jsonb_agg(storage_key order by created_at), '[]') into v_keys from app.checkin_photo where visit_id = p_visit;
  r := app.checkin_complete(p_visit, p_staff, jsonb_build_object('checklist', p -> 'checklist', 'photos', v_keys, 'damage_found', p -> 'damage_found', 'notes', p ->> 'notes'));
  if coalesce((p ->> 'damage_found')::boolean, false) or exists (select 1 from jsonb_each(p -> 'checklist') e where e.value = 'false'::jsonb) then
    insert into app.todo (title, priority, source, kind, role, url, subject, detail)
    values ('Check-in on ' || (w ->> 'number') || ' found a problem: ' || (w ->> 'title'), 1, 'checkin', 'checkin_problem', 'trust_safety', '/staff/checkins/' || p_visit, 'checkin:' || p_visit, left(coalesce(nullif(p ->> 'notes', ''), 'See the checklist and photos.'), 300))
    on conflict (subject) where done_at is null do nothing;
  end if;
  return r;
end $$;

create function app.api_checkin_complete(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.checkin_visit;
begin
  select * into v from app.checkin_visit where id = app.uuid_of(p, 'id');
  if v.id is null or app.handover_role(v.booking_id, app.uuid_of(p, 'account_id')) is distinct from 'lister' then raise exception 'That check-in was not found.' using errcode = 'P0001'; end if;
  return app.checkin_finish(v.id, null, p);
end $$;

-- Staff (Support, Trust and safety): the queue, one visit, a time, the checklist, a skip; an Admin's settings.
create function app.d_checkin_queue(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare q jsonb;
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  q := app.checkin_queue();
  return q || jsonb_build_object('visits', coalesce((select jsonb_agg(v || jsonb_build_object('number', r.number, 'title', l.title, 'request_id', r.id) order by ord)
    from jsonb_array_elements(q -> 'visits') with ordinality x(v, ord) join app.rent_request r on r.id = (v ->> 'booking_id')::uuid join app.listing l on l.id = r.listing_id), '[]'));
end $$;
create function app.d_checkin_visit(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v app.checkin_visit;
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  select * into v from app.checkin_visit where id = app.uuid_of(p, 'id');
  if v.id is null then return null; end if;
  return to_jsonb(v) || app.checkin_people(v.id) - 'renter_email' - 'lister_email' - 'renter_id' - 'lister_id'
    || jsonb_build_object('settings', (select jsonb_build_object('checklist', s.checklist, 'photo_min', s.photo_min) from app.checkin_setting s), 'slots', to_jsonb(app.checkin_slots(v.id)),
       'photos', coalesce((select jsonb_agg(jsonb_build_object('id', ph.id, 'key', ph.storage_key) order by ph.created_at) from app.checkin_photo ph where ph.visit_id = v.id), '[]'));
end $$;
create function app.d_checkin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.checkin_visit; r jsonb;
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  select * into v from app.checkin_visit where id = app.uuid_of(p, 'id');
  if v.id is null then raise exception 'That check-in was not found.' using errcode = 'P0001'; end if;
  case p ->> 'op'
    when 'book' then perform app.checkin_book(v.id, (p ->> 'at')::timestamptz, 'staff'); r := jsonb_build_object('ok', true, 'notices', app.checkin_booked_notices(v.id, (p ->> 'at')::timestamptz));
    when 'complete' then r := app.checkin_finish(v.id, nullif(current_setting('app.staff_id', true), '')::uuid, p);
    when 'skip' then perform app.checkin_skip(v.id, nullif(current_setting('app.staff_id', true), '')::uuid, p ->> 'reason'); r := jsonb_build_object('ok', true);
    else raise exception 'That is not a check-in action.' using errcode = 'P0001';
  end case;
  return r;
end $$;
create function app.d_checkin_settings(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin');
  perform app.checkin_settings_save(p);
  return (select to_jsonb(s) from app.checkin_setting s);
end $$;

-- ================================================================== Ajar: the lister step pipeline
insert into app.step_flow (flow, title, stall_days) values ('lister', 'Lister onboarding', 3);
insert into app.step_def (flow, code, label, sort, actor, owner_action, staff_action, bring, where_text, expected, call_script) values
  ('lister', 'profile', 'Lister profile', 1, 'owner', 'Send your lister profile', 'Help the lister send their profile', null, 'Your account, Become a lister', 'About 5 minutes',
   'Hi {{first_name}}, it''s {{agent}} from Ajar. I saw you started listing {{place}}. Can I help you finish your lister profile? It takes about five minutes.'),
  ('lister', 'approved', 'Profile approved', 2, 'ops', 'Ajar reviews your profile, usually within 1 business day. Nothing to do on your side.', 'Review the lister profile', null, 'Staff, Listers', 'Within 1 business day',
   'Hi {{first_name}}, {{agent}} from Ajar. Your lister profile is with our team; it usually takes a business day. Any question while you wait?'),
  ('lister', 'details', 'Listing details', 3, 'owner', 'Add the title, category, condition, a description, the price per day and the pickup area', 'Help the lister finish the listing details', null, 'Your account, Listings', 'About 10 minutes',
   'Hi {{first_name}}, {{agent}} from Ajar. {{place}} is nearly ready: it needs a few details. Shall we fill them in together?'),
  ('lister', 'photos', 'Photos', 4, 'owner', 'Add clear photos of the item', 'Help the lister add photos', 'Clear photos in good light', 'Your account, the listing', 'About 5 minutes',
   'Hi {{first_name}}, {{agent}} from Ajar. Renters book items with good photos far more. Can you add a couple of {{place}}?'),
  ('lister', 'submitted', 'Sent for review', 5, 'owner', 'Press Publish on the listing to send it for review', 'Ask the lister to publish the listing', null, 'Your account, the listing', 'One click',
   'Hi {{first_name}}, {{agent}} from Ajar. {{place}} looks ready: press Publish and our team takes a quick look.'),
  ('lister', 'published', 'Live', 6, 'ops', 'Ajar takes a quick look and publishes it. Nothing to do on your side.', 'Review the listing and publish it', null, 'Staff, Listings to review', 'Within 1 business day',
   'Hi {{first_name}}, {{agent}} from Ajar. We are looking at {{place}} now; it goes live once that is done.');

create function app.step_subjects(p_flow text) returns setof uuid language sql stable security definer set search_path = app, pg_temp as $$
  select l.id from app.listing l join app.account a on a.id = l.account_id
   where p_flow = 'lister' and l.status not in ('archived', 'rejected', 'paused') and a.deleted_at is null and a.suspended_at is null and a.lister_status <> 'rejected' $$;

create function app.step_facts(p_flow text, p_subject uuid) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing; a app.account; v_miss text[]; v_details text[]; v_n int;
begin
  select * into l from app.listing where id = p_subject;
  if l.id is null then return null; end if;
  select * into a from app.account where id = l.account_id;
  v_miss := app.listing_missing(l.id);
  select coalesce(array_agg(m), '{}') into v_details from unnest(v_miss) m where m !~* 'photo';
  select count(*) into v_n from app.listing_photo where listing_id = l.id and status = 'ready';
  return jsonb_build_object('owner_id', a.id, 'name', coalesce(nullif(btrim(l.title), ''), 'Your listing'), 'owner_name', a.name, 'codes', jsonb_build_object(
    'profile', jsonb_build_object('done', a.lister_status in ('pending', 'approved'), 'href', '/become-a-lister'),
    'approved', jsonb_build_object('done', a.lister_status = 'approved', 'href', '/staff/listers'),
    'details', jsonb_build_object('done', cardinality(v_details) = 0, 'href', '/account/listings/' || l.id,
      'items', coalesce((select jsonb_agg(jsonb_build_object('label', m, 'done', false)) from unnest(v_details) m), '[]')),
    'photos', jsonb_build_object('done', v_n >= app.setting_int('listing_min_photos'), 'href', '/account/listings/' || l.id,
      'items', jsonb_build_array(jsonb_build_object('label', v_n || ' of ' || app.setting_int('listing_min_photos') || ' photos', 'done', v_n >= app.setting_int('listing_min_photos')))),
    'submitted', jsonb_build_object('done', l.status in ('review', 'published'), 'href', '/account/listings/' || l.id),
    'published', jsonb_build_object('done', l.status = 'published', 'href', '/staff/listings')));
end $$;

-- The sweep's notices as Ajar emails and To dos (the rentals job sends the emails).
create function app.api_lister_steps_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare n jsonb; a app.account; v_out jsonb := '[]';
begin
  for n in select x from jsonb_array_elements(app.step_sweep()) x loop
    select * into a from app.account where id = (n ->> 'owner_id')::uuid;
    if n ->> 'kind' = 'your_turn' then
      v_out := v_out || jsonb_build_object('code', 'lister_step_your_turn', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', split_part(a.name, ' ', 1), 'title', n ->> 'name', 'id', n ->> 'subject', 'action', n ->> 'action', 'role', 'lister'));
    elsif n ->> 'kind' = 'staff_turn' then
      insert into app.todo (title, priority, source, kind, role, url, subject, detail)
      values ((n ->> 'action') || ': ' || (n ->> 'name'), 2, 'lister_steps', 'lister_step', case when n ->> 'actor' = 'ops' then 'trust_safety' when n ->> 'actor' = 'sales' then 'support' else 'admin' end,
        '/staff/onboarding', 'lister_step:' || (n ->> 'subject') || ':' || (n ->> 'stage'), 'Lister onboarding, ' || (n ->> 'stage') || '.')
      on conflict (subject) where done_at is null do nothing;
    elsif n ->> 'kind' = 'stalled' then
      insert into app.todo (title, priority, source, kind, role, url, subject, detail)
      values ('Lister onboarding waiting ' || (n ->> 'days') || ' days: ' || (n ->> 'name'), 1, 'lister_steps', 'lister_step_stalled', 'support', '/staff/onboarding',
        'lister_stalled:' || (n ->> 'subject') || ':' || (n ->> 'stage'), 'Stuck at ' || (n ->> 'stage') || '. Use the call script on the onboarding board.')
      on conflict (subject) where done_at is null do nothing;
    end if;
  end loop;
  return jsonb_build_object('notices', v_out);
end $$;

create function app.d_lister_board(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare b jsonb;
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  b := app.step_board('lister');
  return b || jsonb_build_object('agent', (select split_part(s.name, ' ', 1) from app.staff s where s.id = nullif(current_setting('app.staff_id', true), '')::uuid),
    'rows', coalesce((select jsonb_agg(r || jsonb_build_object('place', coalesce(nullif(btrim(l.title), ''), 'Untitled listing'), 'owner', a.name, 'first_name', split_part(a.name, ' ', 1), 'owner_page', '/staff/accounts/' || a.id) order by ord)
      from jsonb_array_elements(b -> 'rows') with ordinality x(r, ord) join app.listing l on l.id = (r ->> 'subject_id')::uuid join app.account a on a.id = l.account_id), '[]'));
end $$;
create function app.d_lister_nudge(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare t jsonb; a app.account; s jsonb;
begin
  perform app.need_role('admin', 'support');
  t := app.step_nudge('lister', app.uuid_of(p, 'listing_id'), nullif(current_setting('app.staff_id', true), '')::uuid);
  select * into a from app.account where id = (t ->> 'owner_id')::uuid;
  select x into s from jsonb_array_elements(t -> 'stages') x where x ->> 'code' = t ->> 'stage';
  return t || jsonb_build_object('notices', jsonb_build_array(jsonb_build_object('code', 'lister_step_nudge', 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('first', split_part(a.name, ' ', 1), 'title', t ->> 'name', 'id', p ->> 'listing_id', 'action', s ->> 'owner_action', 'role', 'lister'))));
end $$;
create function app.d_lister_step_override(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin');
  return app.step_override_set('lister', app.uuid_of(p, 'listing_id'), p ->> 'code', nullif(p ->> 'status', ''), p ->> 'note', nullif(current_setting('app.staff_id', true), '')::uuid);
end $$;
-- The lister: their listing's steps.
create function app.api_lister_steps(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id')) then return null; end if;
  return app.step_track('lister', app.uuid_of(p, 'id')) - 'nudges' - 'last_nudge_at';
end $$;

-- check-in photos are served to the two sides of the rental and to staff, never publicly (the media route asks here)
alter function app.api_media_access(jsonb) rename to media_access_pre86;
revoke all on function app.media_access_pre86(jsonb) from public, anon, authenticated, service_role;
create function app.api_media_access(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select case when p ->> 'key' like 'checkin/%' then
    coalesce((select jsonb_build_object('ok', coalesce((p ->> 'staff')::boolean, false) or app.handover_role(v.booking_id, app.uuid_of(p, 'account_id')) is not null, 'content_type', ph.content_type)
      from app.checkin_photo ph join app.checkin_visit v on v.id = ph.visit_id where ph.storage_key = p ->> 'key'), jsonb_build_object('ok', false, 'content_type', null))
  else app.media_access_pre86(p) end
$$;
revoke all on function app.api_media_access(jsonb) from public, anon, authenticated;
grant execute on function app.api_media_access(jsonb) to service_role;

insert into app.api_allow (name) values ('checkins_due'), ('checkin_view'), ('checkin_pick'), ('checkin_photo_add'), ('checkin_complete'), ('lister_steps_due'), ('lister_steps');
insert into app.door_allow (call, name) values ('staff_read', 'checkin_queue'), ('staff_read', 'checkin_visit'), ('staff_do', 'checkin'), ('admin_do', 'checkin_settings'),
  ('staff_read', 'lister_board'), ('staff_do', 'lister_nudge'), ('admin_do', 'lister_step_override');

do $$
declare f text;
begin
  foreach f in array array['app.checkin_people(uuid)', 'app.api_checkins_due(jsonb)', 'app.api_checkin_view(jsonb)', 'app.checkin_booked_notices(uuid, timestamptz)', 'app.api_checkin_pick(jsonb)',
    'app.api_checkin_photo_add(jsonb)', 'app.checkin_finish(uuid, uuid, jsonb)', 'app.api_checkin_complete(jsonb)', 'app.d_checkin_queue(jsonb)', 'app.d_checkin_visit(jsonb)', 'app.d_checkin(jsonb)',
    'app.d_checkin_settings(jsonb)', 'app.step_subjects(text)', 'app.step_facts(text, uuid)', 'app.api_lister_steps_due(jsonb)', 'app.d_lister_board(jsonb)', 'app.d_lister_nudge(jsonb)',
    'app.d_lister_step_override(jsonb)', 'app.api_lister_steps(jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 86, applied_at = now();
