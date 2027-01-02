-- 0292 Screens that keep up (almash REQ-150): pages of renters and listers update by themselves, rental emails carry a calendar invite
-- that follows changes and a cancellation, a serial number is read by the camera, and staff can get an evening and a weekly summary.
-- Nothing new is sent on release: the two summaries are off, and an invite only rides on a rental email that goes out anyway.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzz_screen_gaps.sql
-- Put at the top of any migration that changes a function in place. Migrations are history (spec section 4): an applied
-- migration is never edited, so a change to a function is a new migration that wraps or patches it. patch_fn stops the
-- migration when the old text is not found, so a change another migration made to the same function is noticed instead
-- of overwritten.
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

-- A new function that must be callable by the same roles as the one it replaces.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('calendar_invites_on', 'true', 'Rental emails: a calendar invite that follows changes and a cancellation', 'notices', false),
  ('staff_evening_digest_on', 'false', 'Staff: an email in the evening with the day and what tomorrow brings, for each role', 'notices', false),
  ('staff_evening_digest_hour', '18', 'Staff: hour (Toronto time) the evening email goes out', 'notices', false),
  ('staff_weekly_digest_on', 'false', 'Staff: an email on Monday morning with the week, for each role', 'notices', false);

-- ---- pages that update by themselves: one short key for a member. It changes when one of their rentals, items, updates or messages does.
-- Only reads, each from an index of that member: nothing is written for a look, so many open screens cost next to nothing
create function app.api_live_key(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with me as (select app.uuid_of(p, 'id') as id),
       mine as materialized (select r.id, r.updated_at, r.status from app.rent_request r, me where r.renter_id = me.id union all select r.id, r.updated_at, r.status from app.rent_request r, me where r.lister_id = me.id)
  select to_jsonb(md5(concat_ws('|', (select count(*) from mine), (select max(updated_at) from mine),
    (select max(m.at) from mine x cross join lateral (select at from app.rent_request_message where request_id = x.id and not staff_only order by at desc limit 1) m where x.status not in ('closed', 'cancelled', 'declined', 'expired')),
    (select max(u.created_at) from app.account_update u, me where u.account_id = me.id),
    (select max(l.updated_at) from app.listing l, me where l.account_id = me.id)))) $$;

-- ---- calendar invites on rental emails
alter table app.notification_outbox add column invite jsonb check (invite is null or jsonb_typeof(invite) = 'object');
-- what each side's calendar was told, in order: one UID for a rental and side, the number up with each change
create table app.calendar_invite (
  request_id uuid not null references app.rent_request (id) on delete cascade,
  side       text not null check (side in ('renter', 'lister')),
  seq        integer not null check (seq >= 0),
  method     text not null check (method in ('REQUEST', 'CANCEL')),
  sig        text not null,
  starts     text not null,
  ends       text not null,
  created_at timestamptz not null default now(),
  primary key (request_id, side, seq)
);
alter table app.calendar_invite enable row level security;
revoke all on app.calendar_invite from public, anon, authenticated;
grant select on app.calendar_invite to service_role;

/* the invite that goes with an email about a rental, and its note in the log; null when the reader's calendar is right as it is. Whatever the email
   is about: the state of the rental decides, so a new kind of email about a change needs nothing here */
create function app.rental_invite(p_request uuid, p_email text, p_url text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; b app.calendar_invite; v_side text; v_start text; v_end text; v_sig text; v_seq integer; v_method text; v_title text; v_hours boolean;
begin
  if p_request is null or not app.setting_bool('calendar_invites_on') then return null; end if;
  select r.* into q from app.rent_request r where r.id = p_request;
  if q.id is null then return null; end if;
  select case a.id when q.renter_id then 'renter' else 'lister' end into v_side from app.account a where a.email = lower(p_email) and a.id in (q.renter_id, q.lister_id);
  if v_side is null or app.is_placeholder_email(lower(p_email)) or not app.email_may_send(lower(p_email), 'transactional') then return null; end if;
  select * into b from app.calendar_invite where request_id = q.id and side = v_side order by seq desc limit 1;
  v_hours := q.hours is not null and q.start_at is not null;
  if q.status in ('confirmed', 'active') and q.end_date >= app.toronto_today() then
    v_method := 'REQUEST';
    v_start := case when v_hours then to_char(q.start_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') else q.start_date::text end;
    v_end := case when v_hours then to_char(coalesce(q.end_at, q.start_at + q.hours * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') else q.end_date::text end;
  elsif b.method = 'REQUEST' and q.status not in ('confirmed', 'active', 'returned', 'closed', 'disputed') then
    v_method := 'CANCEL'; v_start := b.starts; v_end := b.ends; v_hours := b.starts like '%T%';
  else return null;
  end if;
  v_sig := concat_ws('|', v_method, v_start, v_end, app.back_by(q));
  if b.sig is not distinct from v_sig then return null; end if;
  v_seq := coalesce(b.seq + 1, 0);
  insert into app.calendar_invite (request_id, side, seq, method, sig, starts, ends) values (q.id, v_side, v_seq, v_method, v_sig, v_start, v_end) on conflict do nothing;
  -- two emails at the same moment: the first one carries it
  if not found then return null; end if;
  select title into v_title from app.listing where id = q.listing_id;
  return jsonb_build_object('method', v_method, 'uid', q.id || '-' || v_side || '@ajar.rent', 'sequence', v_seq, 'start', v_start, 'end', v_end, 'all_day', not v_hours,
    'summary', case v_side when 'lister' then 'Rented out: ' else 'Rental: ' end || v_title, 'number', q.number, 'back_by', case when v_method = 'REQUEST' then app.back_by(q) end,
    'url', case when p_url ~ '^https?://' then left(p_url, 300) end);
end $$;
select pg_temp.patch_fn('app.api_notify(jsonb)'::regprocedure, 'category, unsubscribe_url, template, from_name, send_after)', 'category, unsubscribe_url, template, from_name, send_after, invite)');
select pg_temp.patch_fn('app.api_notify(jsonb)'::regprocedure, $o$, 80), ''), coalesce(v_hold, now()));$o$,
  $n$, 80), ''), coalesce(v_hold, now()), case when v_tx and a.id is not null then app.rental_invite(app.uuid_of(r, 'request_id'), a.email, r ->> 'request_url') end);$n$);
select pg_temp.patch_fn('app.api_outbox_due(jsonb)'::regprocedure, $o$'replyTo', reply_to)$o$, $n$'replyTo', reply_to, 'invite', invite)$n$);

-- ---- a serial number, read by the camera or typed: on the lister's own item and on a pickup or return check
alter table app.listing_unit add column serial text check (serial is null or serial ~ '^[A-Z0-9][A-Z0-9 ./_-]{2,39}$'), add column serial_read text check (serial_read in ('camera', 'typed')), add column serial_at timestamptz;
alter table app.handover add column serial text check (serial is null or serial ~ '^[A-Z0-9][A-Z0-9 ./_-]{2,39}$'), add column serial_read text check (serial_read in ('camera', 'typed')), add column serial_same boolean;
/* as it is kept: capitals, one space at most between parts. Nothing is guessed or filled in; an empty one is taken off */
create function app.serial_clean(p text) returns text language plpgsql immutable set search_path = app, pg_temp as $$
declare v text := nullif(upper(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')), '');
begin
  if v is not null and v !~ '^[A-Z0-9][A-Z0-9 ./_-]{2,39}$' then raise exception 'A serial number has 3 to 40 letters and numbers. Check what you typed.' using errcode = 'P0001'; end if;
  return v;
end $$;
/* two serial numbers are one when their letters and numbers are: a dash or a space may be read or not */
create function app.serial_key(p text) returns text language sql immutable set search_path = app, pg_temp as $$ select nullif(regexp_replace(upper(p), '[^A-Z0-9]', '', 'g'), '') $$;
create function app.api_unit_serial_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare u app.listing_unit; v text := app.serial_clean(p ->> 'serial');
begin
  select x.* into u from app.listing_unit x join app.listing l on l.id = x.listing_id where x.code = upper(btrim(coalesce(p ->> 'code', ''))) and l.account_id = app.uuid_of(p, 'account_id') and l.status <> 'archived' for update of x;
  if u.id is null then raise exception 'Choose one of your own items.' using errcode = 'P0001'; end if;
  update app.listing_unit set serial = v, serial_read = case when v is not null then case p ->> 'read' when 'camera' then 'camera' else 'typed' end end, serial_at = case when v is not null then now() end where id = u.id;
  return jsonb_build_object('ok', true, 'serial', v);
end $$;
/* the number read at the pickup or the return. It is compared with the one the lister saved and, at the return, with the one read at the pickup.
   A different number stops nothing: it is said, and it stays in the check. The number the lister saved is never told to the other side */
create function app.api_handover_serial_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare h app.handover := app.handover_open(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), p ->> 'stage'); v text := app.serial_clean(p ->> 'serial'); v_known text[]; v_same boolean;
begin
  if h.completed_at is not null then raise exception 'This check is complete and cannot change.' using errcode = 'P0001'; end if;
  select array_agg(k) into v_known from (
    select app.serial_key(u.serial) as k from app.listing_unit u join app.rent_request q on q.listing_id = u.listing_id where q.id = h.request_id and u.serial is not null and (h.unit_n is null or u.n = h.unit_n)
    union select app.serial_key(o.serial) from app.handover o where h.stage = 'return' and o.request_id = h.request_id and o.stage = 'pickup' and o.serial is not null) z;
  v_same := case when v is not null and v_known is not null then app.serial_key(v) = any (v_known) end;
  update app.handover set serial = v, serial_read = case when v is not null then case p ->> 'read' when 'camera' then 'camera' else 'typed' end end, serial_same = v_same where id = h.id;
  return jsonb_build_object('ok', true, 'serial', v, 'same', v_same);
end $$;
select pg_temp.patch_fn('app.handover_json(app.handover)'::regprocedure, $o$'completed_at', h.completed_at,$o$, $n$'completed_at', h.completed_at, 'serial', h.serial, 'serial_read', h.serial_read, 'serial_same', h.serial_same,$n$);
select pg_temp.patch_fn('app.api_units_mine(jsonb)'::regprocedure, $o$'units', l.units)$o$, $n$'units', l.units, 'serial', u.serial, 'serial_read', u.serial_read)$n$);

-- ---- the evening and the weekly summary of each staff role
create function app.staff_span(p_from timestamptz, p_to timestamptz) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'requests', (select count(*) from app.rent_request where created_at >= p_from and created_at < p_to),
    'booked', (select count(*) from app.rent_request where coalesce(paid_at, company_booked_at, cash_received_at) >= p_from and coalesce(paid_at, company_booked_at, cash_received_at) < p_to),
    'picked_up', (select count(*) from app.rent_request where picked_up_at >= p_from and picked_up_at < p_to),
    'returned', (select count(*) from app.rent_request where returned_at >= p_from and returned_at < p_to),
    'cancelled', (select count(*) from app.rent_request where cancelled_at >= p_from and cancelled_at < p_to),
    'listings_live', (select count(*) from app.listing where published_at >= p_from and published_at < p_to),
    'members', (select count(*) from app.account where created_at >= p_from and created_at < p_to),
    'claims', (select count(*) from app.claim where created_at >= p_from and created_at < p_to),
    'ids_sent', (select count(*) from app.id_check where submitted_at >= p_from and submitted_at < p_to),
    'refunds', (select count(*) from app.refund_ask where created_at >= p_from and created_at < p_to),
    'payouts_sent', (select count(*) from app.payout where sent_at >= p_from and sent_at < p_to),
    'leads', (select count(*) from app.lead where created_at >= p_from and created_at < p_to and status <> 'spam' and merged_into is null)) $$;
/* what each role hears about: the keys of its lines, in order. The words are in the email (src/emails/templates.ts) */
create function app.staff_digest_keys(p_role text, p_week boolean) returns text[] language sql immutable set search_path = app, pg_temp as $$
  select case p_role
    when 'support' then '{requests,booked,picked_up,returned,cancelled,members}'::text[] || case when p_week then '{}'::text[] else '{requests_waiting,late,pickups_next,returns_next,listings_review,leads_new}' end
    when 'trust_safety' then '{picked_up,returned,claims,ids_sent}'::text[] || case when p_week then '{}'::text[] else '{late,pickups_next,returns_next,ids_waiting,claims_open,listings_review}' end
    when 'finance' then '{booked,cancelled,refunds,payouts_sent}'::text[] || case when p_week then '{}'::text[] else '{refunds_waiting,payouts_stuck,disputes_open}' end
    when 'marketing' then '{leads,members,requests,booked,listings_live}'::text[] || case when p_week then '{}'::text[] else '{leads_new}' end
    else '{requests,booked,picked_up,returned,cancelled,claims,refunds,payouts_sent,leads,members,listings_live}'::text[] || case when p_week then '{}'::text[] else '{requests_waiting,late,pickups_next,returns_next,refunds_waiting,payouts_stuck,disputes_open,claims_open}' end end $$;
/* who gets one now: in the four hours from the set hour, so a switch turned on late at night sends nothing for a day that is over. Once a person and
   day, and never an email with only zeros */
create function app.staff_digests_due(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_local timestamp := p_now at time zone 'America/Toronto'; v_day date := v_local::date; v_hour integer := extract(hour from v_local); v_eve integer := least(greatest(coalesce(app.setting_int('staff_evening_digest_hour'), 18), 12), 20);
  v_morning integer := coalesce(app.setting_int('digest_hour'), 8); v_out jsonb := '[]'; v jsonb; v_before jsonb; v_rows jsonb; v_data jsonb; v_week boolean; s record; v_todos integer;
begin
  if app.setting_bool('staff_evening_digest_on') and v_hour between v_eve and v_eve + 3 then
    v_week := false; v_data := jsonb_build_object('on_day', v_day);
    v := app.staff_span(v_day::timestamp at time zone 'America/Toronto', p_now) || jsonb_build_object(
      'pickups_next', (select count(*) from app.rent_request where status = 'confirmed' and start_date = v_day + 1),
      'returns_next', (select count(*) from app.rent_request where status = 'active' and end_date = v_day + 1),
      'late', (select count(*) from app.rent_request where status = 'active' and end_date < v_day),
      'requests_waiting', (select count(*) from app.rent_request where status in ('new', 'needs_info')),
      'listings_review', (select count(*) from app.listing where status = 'review'),
      'ids_waiting', (select count(*) from app.id_check where status = 'pending'),
      'claims_open', (select count(*) from app.claim where status = 'open'),
      'refunds_waiting', (select count(*) from app.refund_ask where status = 'waiting'),
      'payouts_stuck', (select count(*) from app.payout where status in ('failed', 'held')),
      'disputes_open', (select count(*) from app.payment_dispute where status not in ('won', 'lost', 'charge_refunded')),
      'leads_new', (select count(*) from app.lead where status = 'new' and merged_into is null));
  elsif app.setting_bool('staff_weekly_digest_on') and extract(isodow from v_local) = 1 and v_hour between v_morning and v_morning + 3 then
    v_week := true; v_data := jsonb_build_object('week_from', v_day - 7, 'week_to', v_day - 1);
    v := app.staff_span((v_day - 7)::timestamp at time zone 'America/Toronto', v_day::timestamp at time zone 'America/Toronto');
    v_before := app.staff_span((v_day - 14)::timestamp at time zone 'America/Toronto', (v_day - 7)::timestamp at time zone 'America/Toronto');
  else return v_out;
  end if;
  for s in select t.id, t.email, t.name, case when t.owner then 'admin' else t.role end as role from app.staff t where t.active and t.email not like '%agents.invalid' order by t.id loop
    select count(*) into v_todos from app.todo where done_at is null and (role is null or role = s.role or s.role = 'admin');
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key', k, 'n', (v ->> k)::bigint, 'before', (v_before ->> k)::bigint)) order by o) into v_rows from unnest(app.staff_digest_keys(s.role, v_week)) with ordinality x(k, o);
    continue when not exists (select 1 from jsonb_array_elements(v_rows) r where (r ->> 'n')::bigint + coalesce((r ->> 'before')::bigint, 0) > 0);
    if app.notice_first(case when v_week then 'staff_weekly_digest' else 'staff_evening_digest' end, s.id || ':' || v_day, null, p_now) then
      v_out := v_out || jsonb_build_object('code', case when v_week then 'staff_weekly_digest' else 'staff_evening_digest' end, 'to', jsonb_build_array(s.email),
        'data', v_data || jsonb_build_object('first', app.first_name(s.name), 'role', s.role, 'todos', v_todos, 'lines', v_rows));
    end if;
  end loop;
  return v_out;
end $$;
create function app.api_staff_digests_due(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select jsonb_build_object('notices', app.staff_digests_due()) $$;
-- an Admin who switches them on gets them as they are, not as one line of the daily summary
insert into app.admin_email_rule (template, mode, label) values ('staff_evening_digest', 'now', 'The evening summary'), ('staff_weekly_digest', 'now', 'The week in numbers');

insert into app.api_allow (name) values ('live_key'), ('unit_serial_set'), ('handover_serial_set'), ('staff_digests_due');
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('api_live_key', 'rental_invite', 'serial_clean', 'serial_key', 'api_unit_serial_set', 'api_handover_serial_set', 'staff_span', 'staff_digest_keys', 'staff_digests_due', 'api_staff_digests_due') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text ~ 'api_' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

update app.schema_marker set version = 292, applied_at = now();
