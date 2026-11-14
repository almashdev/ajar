-- R2, the part that needs no card: a rental's price in one place (the quote), units per listing and blocked dates,
-- closed days, hourly rentals, offers and instant book, the rental's life after it is confirmed (picked up, returned,
-- closed), messages between both sides, commission per category, tax rules, reviews of closed rentals and reminders.
-- Reference: ported in shape from carmacars 0003 pricing, 0007 split, 0011 status flows, 0129 offers and rentals, 0177 one offer
-- per request, 0283 placeholders, 0284 conflicting dates, 1304 instant book; YP-06, YP-08, YP-09, YP-10 and YP-14 are
-- new builds (YORENT_PARITY). Card payments, deposit holds and payouts arrive with the payments kit.

-- ------------------------------------------------------------------ settings
insert into app.setting (key, value, label, grp, is_public) values
  ('commission_min_cents', '0', 'Smallest commission on one rental (cents)', 'fees', false),
  ('skip_closed_days', 'true', 'Closed days inside a rental are not charged', 'rentals', true),
  ('hourly_cap_daily', 'true', 'An hourly rental never costs more than the price per day', 'rentals', true),
  ('offer_expiry_hours', '24', 'Hours a lister''s offer waits for the renter', 'rentals', true),
  ('return_window_hours', '48', 'Hours after a return before a rental closes (reviews open, payout becomes available)', 'rentals', true),
  ('instant_book_on', 'true', 'Listers may switch instant book on for a listing', 'rentals', true),
  ('review_min_for_rating', '3', 'Fewest real reviews before a rating shows in search results markup', 'reviews', true),
  ('reminder_hours_before', '24', 'Hours before a pickup or a return that both sides are reminded', 'rentals', false);

-- ------------------------------------------------------------------ listings: units, hourly, instant book, lister terms
alter table app.listing
  add column units integer not null default 1 check (units between 1 and 500),
  add column low_units_alert integer check (low_units_alert is null or low_units_alert between 0 and 500),
  add column low_alerted_at timestamptz,
  add column instant_book boolean not null default false,
  add column rent_mode text not null default 'daily' check (rent_mode in ('daily', 'hourly', 'both')),
  add column price_hour_cents integer check (price_hour_cents is null or price_hour_cents between 100 and 10000000),
  add column slot_minutes integer not null default 60 check (slot_minutes in (30, 60, 120, 180, 240)),
  add column open_hours jsonb not null default '{}'::jsonb check (jsonb_typeof(open_hours) = 'object'),
  add column terms text not null default '' check (length(terms) <= 4000);
-- A lister holds units back for a date range (in use, in repair, rented elsewhere).
create table app.listing_block (
  id          uuid primary key default gen_random_uuid(),
  listing_id  uuid not null references app.listing (id) on delete cascade,
  start_date  date not null,
  end_date    date not null,
  units       integer not null default 1 check (units between 1 and 500),
  note        text check (note is null or length(note) <= 200),
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);
create index listing_block_listing on app.listing_block (listing_id, start_date);
-- Closed days (YP-09): for one listing, for everything a lister has, or for the whole marketplace (both empty).
create table app.closed_day (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid references app.account (id) on delete cascade,
  listing_id  uuid references app.listing (id) on delete cascade,
  kind        text not null check (kind in ('date', 'range', 'weekday')),
  start_date  date,
  end_date    date,
  weekday     integer check (weekday between 0 and 6),
  note        text check (note is null or length(note) <= 120),
  created_at  timestamptz not null default now(),
  check ((kind = 'weekday' and weekday is not null) or (kind = 'date' and start_date is not null) or (kind = 'range' and start_date is not null and end_date >= start_date)),
  check (account_id is null or listing_id is null)
);
create index closed_day_account on app.closed_day (account_id);
create index closed_day_listing on app.closed_day (listing_id);

create function app.is_closed(l app.listing, d date) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.closed_day c where (c.listing_id = l.id or c.account_id = l.account_id or (c.listing_id is null and c.account_id is null))
    and ((c.kind = 'date' and c.start_date = d) or (c.kind = 'range' and d between c.start_date and c.end_date) or (c.kind = 'weekday' and c.weekday = extract(dow from d)::integer))) $$;
create function app.next_open_day(l app.listing, d date) returns date language sql stable security definer set search_path = app, pg_temp as $$
  select min(x)::date from generate_series(d, d + 60, interval '1 day') x where not app.is_closed(l, x::date) $$;

-- ------------------------------------------------------------------ commission and tax
alter table app.category add column commission_bps integer check (commission_bps is null or commission_bps between 0 and 5000);
alter table app.account add column commission_bps integer check (commission_bps is null or commission_bps between 0 and 5000);
create table app.tax_rule (
  id         text primary key check (id ~ '^[a-z][a-z0-9_]{1,29}$'),
  label      text not null,
  bps        integer not null check (bps between 0 and 3000),
  applies_to text not null check (applies_to in ('fee', 'rental', 'both')),
  active     boolean not null default true
);
-- Default (to confirm with the accountant, OPEN_QUESTIONS): HST on Ajar's own service fee; the rental itself is the lister's sale.
insert into app.tax_rule (id, label, bps, applies_to) values ('hst_fee', 'HST on the service fee', 1300, 'fee');
create function app.commission_bps_for(p_lister uuid, p_category text) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select commission_bps from app.account where id = p_lister), (select commission_bps from app.category where id = p_category), app.setting_int('lister_commission_percent') * 100) $$;

-- ------------------------------------------------------------------ the rental itself
alter table app.rent_request drop constraint rent_request_status_check;
alter table app.rent_request add constraint rent_request_status_check check (status in ('new', 'needs_info', 'offered', 'accepted', 'declined', 'confirmed', 'active', 'returned', 'closed', 'cancelled', 'expired', 'disputed'));
alter table app.rent_request drop constraint rent_request_answered_by_check;
alter table app.rent_request add constraint rent_request_answered_by_check check (answered_by in ('lister', 'staff', 'instant', 'renter'));
alter table app.rent_request
  add column units integer not null default 1 check (units between 1 and 500),
  add column start_at timestamptz, add column end_at timestamptz,
  add column hours numeric(6,2) check (hours is null or hours > 0),
  add column billable_days integer,
  add column renter_fee_cents integer not null default 0 check (renter_fee_cents >= 0),
  add column tax_cents integer not null default 0 check (tax_cents >= 0),
  add column total_cents integer,
  add column deposit_cents integer not null default 0 check (deposit_cents >= 0),
  add column commission_bps integer,
  add column commission_cents integer,
  add column lister_earnings_cents integer,
  add column instant boolean not null default false,
  add column picked_up_at timestamptz, add column returned_at timestamptz, add column closed_at timestamptz,
  add column reminded_pickup_at timestamptz, add column reminded_return_at timestamptz, add column review_asked_at timestamptz,
  add constraint rent_request_hourly check ((start_at is null) = (end_at is null) and (start_at is null or end_at > start_at));
update app.rent_request set billable_days = days, total_cents = subtotal_cents where total_cents is null;
create index rent_request_live on app.rent_request (listing_id, start_date, end_date) where status in ('offered', 'accepted', 'confirmed', 'active');
-- One open offer per request: the lister's counter-offer (other days or another price), waiting for the renter.
create table app.rent_offer (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references app.rent_request (id) on delete cascade,
  start_date   date not null,
  end_date     date not null,
  subtotal_cents integer not null check (subtotal_cents > 0),
  note         text check (note is null or length(note) <= 2000),
  status       text not null default 'open' check (status in ('open', 'accepted', 'declined', 'expired')),
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  check (end_date >= start_date)
);
create unique index rent_offer_one_open on app.rent_offer (request_id) where status = 'open';
create index rent_offer_request on app.rent_offer (request_id);

-- Units of a listing that are free for every day of a window (or, for an hourly rental, for its hours). Rentals that
-- hold units: an open offer, accepted, confirmed and out right now. A new request holds nothing.
create function app.units_free(l app.listing, p_start date, p_end date, p_start_at timestamptz default null, p_end_at timestamptz default null, p_except uuid default null) returns integer
language sql stable security definer set search_path = app, pg_temp as $$
  select l.units - coalesce(max(t.taken), 0)::integer from (
    select d::date as day,
      coalesce((select sum(b.units) from app.listing_block b where b.listing_id = l.id and d::date between b.start_date and b.end_date), 0)
      + coalesce((select sum(q.units) from app.rent_request q where q.listing_id = l.id and q.id is distinct from p_except and q.status in ('offered', 'accepted', 'confirmed', 'active')
          and d::date between q.start_date and q.end_date
          and (p_start_at is null or q.start_at is null or tstzrange(q.start_at, q.end_at, '[)') && tstzrange(p_start_at, p_end_at, '[)'))), 0) as taken
    from generate_series(p_start, p_end, interval '1 day') d) t $$;

-- The price of a rental, in one place. Every page, email and (later) charge reads these numbers.
--   daily: billable days are the days of the rental less closed days (when the setting says so); a week price applies per full week
--   hourly: hours times the hourly price, never above the day price when the setting says so
-- The renter pays subtotal + service fee + tax (and a deposit hold later); the lister keeps subtotal - commission.
create function app.quote(l app.listing, p_start date, p_end date, p_units integer default 1, p_hours numeric default null, p_subtotal_override integer default null) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_days integer := p_end - p_start + 1; v_bill integer; v_unit integer; v_sub integer; v_fee integer; v_tax integer := 0; v_bps integer; v_com integer; r record;
  v_units integer := greatest(coalesce(p_units, 1), 1);
begin
  v_bill := v_days;
  if p_hours is null and app.setting_bool('skip_closed_days') then
    select v_days - count(*) into v_bill from generate_series(p_start, p_end, interval '1 day') d where app.is_closed(l, d::date);
    v_bill := greatest(v_bill, 1);
  end if;
  if p_hours is not null then
    v_unit := round(p_hours * l.price_hour_cents)::integer;
    if app.setting_bool('hourly_cap_daily') and l.price_day_cents is not null then v_unit := least(v_unit, l.price_day_cents); end if;
  else
    v_unit := case when l.price_week_cents is not null and v_bill >= 7 then (v_bill / 7) * l.price_week_cents + (v_bill % 7) * l.price_day_cents else v_bill * l.price_day_cents end;
  end if;
  v_sub := coalesce(p_subtotal_override, v_unit * v_units);
  v_fee := round(v_sub * app.setting_int('renter_fee_percent') / 100.0)::integer;
  for r in select * from app.tax_rule where active loop
    v_tax := v_tax + round((case r.applies_to when 'fee' then v_fee when 'rental' then v_sub else v_sub + v_fee end) * r.bps / 10000.0)::integer;
  end loop;
  v_bps := app.commission_bps_for(l.account_id, l.category_id);
  v_com := least(v_sub, greatest(round(v_sub * v_bps / 10000.0)::integer, coalesce(app.setting_int('commission_min_cents'), 0)));
  return jsonb_build_object('days', v_days, 'billable_days', case when p_hours is null then v_bill end, 'hours', p_hours, 'units', v_units, 'subtotal_cents', v_sub, 'renter_fee_cents', v_fee, 'tax_cents', v_tax,
    'total_cents', v_sub + v_fee + v_tax, 'deposit_cents', coalesce((select deposit_cents from app.category where id = l.category_id), 0) * v_units,
    'commission_bps', v_bps, 'commission_cents', v_com, 'lister_earnings_cents', v_sub - v_com, 'currency', coalesce(app.setting('currency') #>> '{}', 'CAD'));
end $$;
create function app.rental_price_set(p_request uuid, q jsonb) returns void language sql security definer set search_path = app, pg_temp as $$
  update app.rent_request set subtotal_cents = (q ->> 'subtotal_cents')::integer, billable_days = (q ->> 'billable_days')::integer, renter_fee_cents = (q ->> 'renter_fee_cents')::integer, tax_cents = (q ->> 'tax_cents')::integer,
    total_cents = (q ->> 'total_cents')::integer, deposit_cents = (q ->> 'deposit_cents')::integer, commission_bps = (q ->> 'commission_bps')::integer, commission_cents = (q ->> 'commission_cents')::integer,
    lister_earnings_cents = (q ->> 'lister_earnings_cents')::integer where id = p_request $$;

-- One low-units alert when the free units on any of the next 60 days fall to the lister's threshold; armed again when they rise.
create function app.low_units_check(p_listing uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v_free integer; a app.account;
begin
  select * into l from app.listing where id = p_listing for update;
  if l.low_units_alert is null then return null; end if;
  v_free := app.units_free(l, current_date, current_date + 60);
  if v_free > l.low_units_alert then update app.listing set low_alerted_at = null where id = l.id and low_alerted_at is not null; return null; end if;
  if l.low_alerted_at is not null then return null; end if;
  update app.listing set low_alerted_at = now() where id = l.id;
  select * into a from app.account where id = l.account_id;
  return jsonb_build_object('email', a.email, 'first', app.first_name(a.name), 'title', l.title, 'id', l.id, 'free', v_free, 'units', l.units);
end $$;

-- A renter asks to rent: days (and units), or a start time and hours for an hourly listing. With instant book on and
-- a verified repeat renter the rental is accepted at once.
create function app.rental_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; r app.account; o app.account; v app.rent_request; v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_start date := nullif(p ->> 'start', '')::date; v_end date := nullif(p ->> 'end', '')::date; v_units integer := greatest(coalesce(nullif(p ->> 'units', '')::integer, 1), 1);
  v_time text := nullif(p ->> 'start_time', ''); v_hours numeric := nullif(p ->> 'hours', '')::numeric; v_start_at timestamptz; v_end_at timestamptz; v_days integer; q jsonb; v_open jsonb; v_instant boolean := false;
  v_today date := (now() at time zone 'America/Toronto')::date; v_m0 integer; v_m1 integer;
begin
  select * into l from app.listing where slug = p ->> 'slug' for update;
  if l.id is null or l.status <> 'published' then raise exception 'This listing is not available right now.' using errcode = 'P0001'; end if;
  select * into r from app.account where id = app.uuid_of(p, 'account_id');
  if r.id is null then raise exception 'Sign in to send a rent request.' using errcode = 'P0001'; end if;
  if r.suspended_at is not null then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  if l.account_id = r.id then raise exception 'This is your own listing.' using errcode = 'P0001'; end if;
  if v_units > l.units then raise exception 'This listing has % to rent.', case when l.units = 1 then 'one' else l.units::text end using errcode = 'P0001'; end if;
  if v_hours is not null or v_time is not null then
    -- hourly: one day, a start time on a slot, whole slots, inside the opening hours
    if l.rent_mode = 'daily' or l.price_hour_cents is null then raise exception 'This item rents by the day.' using errcode = 'P0001'; end if;
    if v_start is null or v_time is null or v_hours is null then raise exception 'Choose the day, the start time and how many hours.' using errcode = 'P0001'; end if;
    if v_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Choose a start time from the list.' using errcode = 'P0001'; end if;
    v_end := v_start;
    v_m0 := split_part(v_time, ':', 1)::integer * 60 + split_part(v_time, ':', 2)::integer; v_m1 := v_m0 + round(v_hours * 60)::integer;
    if (v_m0 % l.slot_minutes) <> 0 or (round(v_hours * 60)::integer % l.slot_minutes) <> 0 then raise exception 'This item rents in blocks of % minutes.', l.slot_minutes using errcode = 'P0001'; end if;
    v_open := l.open_hours -> extract(dow from v_start)::integer::text;
    if v_open is null or v_m0 < (v_open ->> 0)::integer or v_m1 > (v_open ->> 1)::integer then raise exception 'That time is outside the hours this item can be picked up and returned.' using errcode = 'P0001'; end if;
    v_start_at := (v_start::timestamp + make_interval(mins => v_m0)) at time zone 'America/Toronto'; v_end_at := (v_start::timestamp + make_interval(mins => v_m1)) at time zone 'America/Toronto';
    if v_start_at < now() then raise exception 'That time has passed. Choose a later one.' using errcode = 'P0001'; end if;
  else
    if l.rent_mode = 'hourly' then raise exception 'This item rents by the hour. Choose a start time and how many hours.' using errcode = 'P0001'; end if;
    if v_start is null or v_end is null then raise exception 'Choose the first and last day.' using errcode = 'P0001'; end if;
  end if;
  if v_start < v_today then raise exception 'The first day cannot be in the past.' using errcode = 'P0001'; end if;
  if v_end < v_start then raise exception 'The last day must be on or after the first day.' using errcode = 'P0001'; end if;
  v_days := v_end - v_start + 1;
  if v_hours is null and v_days < l.min_days then raise exception 'This item rents for at least % days.', l.min_days using errcode = 'P0001'; end if;
  if v_days > app.setting_int('request_max_days') then raise exception 'A request can cover up to % days.', app.setting_int('request_max_days') using errcode = 'P0001'; end if;
  if l.available_from is not null and v_start < l.available_from then raise exception 'This item is available from %.', to_char(l.available_from, 'FMMonth FMDD') using errcode = 'P0001'; end if;
  if app.is_closed(l, v_start) then raise exception 'Pickup is closed on %. The next open day is %.', to_char(v_start, 'FMDay, FMMonth FMDD'), to_char(app.next_open_day(l, v_start), 'FMDay, FMMonth FMDD') using errcode = 'P0001'; end if;
  if app.is_closed(l, v_end) then raise exception 'Returns are closed on %. The next open day is %.', to_char(v_end, 'FMDay, FMMonth FMDD'), to_char(app.next_open_day(l, v_end), 'FMDay, FMMonth FMDD') using errcode = 'P0001'; end if;
  if exists (select 1 from app.rent_request x where x.listing_id = l.id and x.renter_id = r.id and x.status in ('new', 'needs_info', 'offered', 'accepted', 'confirmed') and daterange(x.start_date, x.end_date, '[]') && daterange(v_start, v_end, '[]')
             and (v_start_at is null or x.start_at is null or tstzrange(x.start_at, x.end_at, '[)') && tstzrange(v_start_at, v_end_at, '[)'))) then
    raise exception 'You already have a request for these days. Open it from your account.' using errcode = 'P0001';
  end if;
  if app.units_free(l, v_start, v_end, v_start_at, v_end_at) < v_units then
    raise exception '%', case when v_hours is not null then 'That time is already taken. Choose another start time.' when l.units > 1 then 'Not enough are free on those days. Try other dates or fewer.' else 'Those days are already booked. Try other dates.' end using errcode = 'P0001';
  end if;
  q := app.quote(l, v_start, v_end, v_units, v_hours);
  v_instant := l.instant_book and app.setting_bool('instant_book_on') and r.email_verified_at is not null
    and exists (select 1 from app.rent_request x where x.renter_id = r.id and x.status in ('confirmed', 'active', 'returned', 'closed'));
  insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, units, start_at, end_at, hours, price_day_cents, subtotal_cents, currency, answer_token_hash, status, instant, answered_at, answered_by, payment_mode)
  values (l.id, r.id, l.account_id, v_start, v_end, v_units, v_start_at, v_end_at, v_hours, coalesce(l.price_day_cents, l.price_hour_cents), (q ->> 'subtotal_cents')::integer, q ->> 'currency',
          case when v_instant then null else app.token_hash(v_token) end, case when v_instant then 'accepted' else 'new' end, v_instant, case when v_instant then now() end, case when v_instant then 'instant' end, case when v_instant then 'payment_by_link' end)
  returning * into v;
  perform app.rental_price_set(v.id, q);
  if length(btrim(coalesce(p ->> 'message', ''))) > 0 then
    insert into app.rent_request_message (request_id, from_role, body) values (v.id, 'renter', left(app.mask_contact(btrim(p ->> 'message')), 2000));
  end if;
  insert into app.todo (title, priority, source, kind, role, url, subject)
    values (case when v_instant then 'Confirm rent request ' || v.number || ' (instant book) and send the payment link' else 'New rent request ' || v.number end, case when v_instant then 1 else 2 end, 'request', 'rent_request', 'support', '/staff/requests/' || v.id, 'request:' || v.id);
  perform app.act('request', 'Rent request ' || v.number || case when v_instant then ' was booked instantly' else ' was sent' end, '/staff/requests/' || v.id, 'created', 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  select * into o from app.account where id = l.account_id;
  return q || jsonb_build_object('id', v.id, 'number', v.number, 'token', case when v_instant then null else v_token end, 'instant', v_instant, 'status', v.status,
    'start_date', v.start_date, 'end_date', v.end_date, 'start_at', v.start_at, 'end_at', v.end_at, 'title', l.title, 'slug', l.slug,
    'renter_email', r.email, 'renter_first', app.first_name(r.name), 'lister_email', o.email, 'lister_first', app.first_name(o.name),
    'message', (select body from app.rent_request_message where request_id = v.id order by at limit 1), 'low_units', case when v_instant then app.low_units_check(l.id) end);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
  raise exception 'One of the values could not be read. Check the dates and the hours.' using errcode = 'P0001';
end $$;
drop function app.rent_request_create(uuid, uuid, date, date, text);
create or replace function app.api_request_create(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.rental_create(p) || jsonb_build_object('staff', app.staff_emails('admin', 'support')) $$;

-- The answer, now with units: accepting needs free units for every day.
create or replace function app.rent_request_answer(p_request uuid, p_by text, p_actor uuid, p_action text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; l app.listing; r app.account; v_note text := nullif(left(app.mask_contact(btrim(coalesce(p_note, ''))), 2000), '');
begin
  select * into v from app.rent_request where id = p_request for update;
  if v.id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if p_by = 'lister' and v.lister_id is distinct from p_actor then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if p_by not in ('lister', 'staff') then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if p_action not in ('accept', 'decline', 'needs_info') then raise exception 'Choose accept, decline or ask a question.' using errcode = 'P0001'; end if;
  if v.status not in ('new', 'needs_info') then raise exception 'This request was already answered.' using errcode = 'P0001'; end if;
  if p_action = 'needs_info' and v_note is null then raise exception 'Write your question for the renter.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = v.listing_id for update;
  if p_action = 'accept' and app.units_free(l, v.start_date, v.end_date, v.start_at, v.end_at, v.id) < v.units then
    raise exception '%', case when l.units > 1 then 'Not enough are free on those days any more.' else 'Another request for these days was already accepted.' end using errcode = 'P0001';
  end if;
  update app.rent_request set status = case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else 'needs_info' end,
    payment_mode = case when p_action = 'accept' then 'payment_by_link' end, answered_at = now(), answered_by = p_by,
    answer_token_hash = case when p_action = 'needs_info' then answer_token_hash end where id = p_request returning * into v;
  if v_note is not null then insert into app.rent_request_message (request_id, from_role, body) values (v.id, p_by, v_note); end if;
  if p_action = 'decline' then update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
  elsif p_action = 'accept' then update app.todo set title = 'Confirm rent request ' || v.number || ' and send the payment link', priority = 1 where subject = 'request:' || v.id and done_at is null; end if;
  perform app.act('request', 'Rent request ' || v.number || case p_action when 'accept' then ' was accepted' when 'decline' then ' was declined' else ' needs more information' end, '/staff/requests/' || v.id, p_action, 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  select * into r from app.account where id = v.renter_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'status', v.status, 'title', l.title, 'slug', l.slug, 'renter_email', r.email, 'renter_first', app.first_name(r.name),
    'start_date', v.start_date, 'end_date', v.end_date, 'note', v_note, 'subtotal_cents', v.subtotal_cents, 'total_cents', v.total_cents, 'currency', v.currency,
    'low_units', case when p_action = 'accept' then app.low_units_check(l.id) end);
end $$;

-- The lister offers other days or another price instead of a plain yes. One open offer per request; it holds the
-- units until the renter answers or it expires.
create function app.rental_offer(p_request uuid, p_lister uuid, p_start date, p_end date, p_subtotal_cents integer, p_note text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; l app.listing; r app.account; v_start date; v_end date; q jsonb; v_expires timestamptz := now() + make_interval(hours => coalesce(app.setting_int('offer_expiry_hours'), 24)); v_offer uuid;
begin
  select * into v from app.rent_request where id = p_request and lister_id = p_lister for update;
  if v.id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if v.status not in ('new', 'needs_info') then raise exception 'This request was already answered.' using errcode = 'P0001'; end if;
  if v.start_at is not null then raise exception 'An hourly request can be accepted or declined. Ask the renter to send new hours.' using errcode = 'P0001'; end if;
  v_start := coalesce(p_start, v.start_date); v_end := coalesce(p_end, v.end_date);
  if v_end < v_start or v_start < (now() at time zone 'America/Toronto')::date then raise exception 'Choose days from today on, the last day on or after the first.' using errcode = 'P0001'; end if;
  if p_subtotal_cents is not null and (p_subtotal_cents < 100 or p_subtotal_cents > 50000000) then raise exception 'Enter a price for the whole rental of at least 1 dollar.' using errcode = 'P0001'; end if;
  if p_start is null and p_end is null and p_subtotal_cents is null then raise exception 'Change the days or the price to make an offer, or accept the request as it is.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = v.listing_id for update;
  if app.is_closed(l, v_start) or app.is_closed(l, v_end) then raise exception 'Pickup or return falls on a closed day. Choose other days.' using errcode = 'P0001'; end if;
  if app.units_free(l, v_start, v_end, null, null, v.id) < v.units then raise exception 'Those days are not free. Choose other days.' using errcode = 'P0001'; end if;
  q := app.quote(l, v_start, v_end, v.units, null, p_subtotal_cents);
  insert into app.rent_offer (request_id, start_date, end_date, subtotal_cents, note, expires_at)
    values (v.id, v_start, v_end, (q ->> 'subtotal_cents')::integer, nullif(left(app.mask_contact(btrim(coalesce(p_note, ''))), 2000), ''), v_expires) returning id into v_offer;
  -- the offer's days hold the units from now
  update app.rent_request set status = 'offered', start_date = v_start, end_date = v_end, answered_at = now(), answered_by = 'lister', answer_token_hash = null where id = v.id returning * into v;
  perform app.rental_price_set(v.id, q);
  if nullif(btrim(coalesce(p_note, '')), '') is not null then insert into app.rent_request_message (request_id, from_role, body) values (v.id, 'lister', left(app.mask_contact(btrim(p_note)), 2000)); end if;
  perform app.act('request', 'Rent request ' || v.number || ' got an offer from the lister', '/staff/requests/' || v.id, 'offered', 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  select * into r from app.account where id = v.renter_id;
  return q || jsonb_build_object('id', v.id, 'number', v.number, 'status', 'offered', 'offer_id', v_offer, 'title', l.title, 'slug', l.slug, 'renter_email', r.email, 'renter_first', app.first_name(r.name),
    'start_date', v_start, 'end_date', v_end, 'expires_at', v_expires, 'note', p_note);
end $$;
create function app.rental_offer_answer(p_request uuid, p_renter uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; f app.rent_offer; l app.listing; o app.account;
begin
  select * into v from app.rent_request where id = p_request and renter_id = p_renter for update;
  if v.id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  select * into f from app.rent_offer where request_id = v.id and status = 'open' for update;
  if f.id is null or v.status <> 'offered' then raise exception 'There is no offer waiting on this request.' using errcode = 'P0001'; end if;
  if f.expires_at < now() then raise exception 'This offer has expired. Send a new request.' using errcode = 'P0001'; end if;
  update app.rent_offer set status = case when p_accept then 'accepted' else 'declined' end, decided_at = now() where id = f.id;
  update app.rent_request set status = case when p_accept then 'accepted' else 'declined' end, payment_mode = case when p_accept then 'payment_by_link' end where id = v.id returning * into v;
  if p_accept then update app.todo set title = 'Confirm rent request ' || v.number || ' and send the payment link', priority = 1 where subject = 'request:' || v.id and done_at is null;
  else update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null; end if;
  perform app.act('request', 'The renter ' || case when p_accept then 'accepted' else 'declined' end || ' the offer on ' || v.number, '/staff/requests/' || v.id, case when p_accept then 'accept' else 'decline' end, 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  select * into l from app.listing where id = v.listing_id; select * into o from app.account where id = v.lister_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'status', v.status, 'title', l.title, 'lister_email', o.email, 'lister_first', app.first_name(o.name), 'start_date', v.start_date, 'end_date', v.end_date,
    'lister_earnings_cents', v.lister_earnings_cents, 'currency', v.currency, 'staff', app.staff_emails('admin', 'support'), 'low_units', case when p_accept then app.low_units_check(l.id) end);
end $$;

-- A message from either side, on a request or a rental that is still going. Contact details are hidden.
create function app.rental_message(p_request uuid, p_account uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; l app.listing; t app.account; v_role text; v_body text := left(app.mask_contact(btrim(coalesce(p_body, ''))), 2000);
begin
  select * into v from app.rent_request where id = p_request and p_account in (renter_id, lister_id) for update;
  if v.id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  v_role := case when v.renter_id = p_account then 'renter' else 'lister' end;
  if v.status not in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned') then raise exception 'This request is closed to new messages.' using errcode = 'P0001'; end if;
  if length(v_body) = 0 then raise exception 'Write your message.' using errcode = 'P0001'; end if;
  insert into app.rent_request_message (request_id, from_role, body) values (v.id, v_role, v_body);
  if v_role = 'renter' and v.status = 'needs_info' then update app.rent_request set status = 'new' where id = v.id; end if;
  perform app.live_bump(array['requests']);
  select * into t from app.account where id = case when v_role = 'renter' then v.lister_id else v.renter_id end; select * into l from app.listing where id = v.listing_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'title', l.title, 'from', v_role, 'to_email', t.email, 'to_first', app.first_name(t.name), 'lister_email', t.email, 'lister_first', app.first_name(t.name), 'message', v_body);
end $$;
drop function app.rent_request_reply(uuid, uuid, text);
create or replace function app.api_request_reply(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.rental_message(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), p ->> 'body') $$;

-- The renter may also cancel an offer that waits; a cancel frees the units.
create or replace function app.rent_request_cancel(p_request uuid, p_renter uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request;
begin
  update app.rent_request set status = 'cancelled', answer_token_hash = null where id = p_request and renter_id = p_renter and status in ('new', 'needs_info', 'offered', 'accepted') returning * into v;
  if v.id is null then raise exception 'This request can no longer be cancelled here. Contact support.' using errcode = 'P0001'; end if;
  update app.rent_offer set status = 'declined', decided_at = now() where request_id = v.id and status = 'open';
  update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
  perform app.act('request', 'Rent request ' || v.number || ' was cancelled by the renter', '/staff/requests/' || v.id, 'cancelled', 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  perform app.low_units_check(v.listing_id);
  return jsonb_build_object('id', v.id, 'number', v.number);
end $$;

-- After it is confirmed: picked up (the rental is out), returned, then closed by itself after the return window.
create function app.rental_mark(p_request uuid, p_by text, p_actor uuid, p_what text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; l app.listing; r app.account; o app.account;
begin
  select * into v from app.rent_request where id = p_request for update;
  if v.id is null or (p_by = 'lister' and v.lister_id is distinct from p_actor) or p_by not in ('lister', 'staff') then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if p_what = 'picked_up' then
    if v.status <> 'confirmed' then raise exception 'Only a confirmed rental can be marked as picked up.' using errcode = 'P0001'; end if;
    if v.start_date > (now() at time zone 'America/Toronto')::date + 1 then raise exception 'This rental starts on %. Mark it picked up on the day.', to_char(v.start_date, 'FMMonth FMDD') using errcode = 'P0001'; end if;
    update app.rent_request set status = 'active', picked_up_at = now() where id = v.id returning * into v;
  elsif p_what = 'returned' then
    if v.status <> 'active' then raise exception 'Only a rental that is out can be marked as returned.' using errcode = 'P0001'; end if;
    update app.rent_request set status = 'returned', returned_at = now() where id = v.id returning * into v;
  else raise exception 'Choose picked up or returned.' using errcode = 'P0001';
  end if;
  perform app.act('request', 'Rental ' || v.number || case p_what when 'picked_up' then ' was picked up' else ' was returned' end, '/staff/requests/' || v.id, p_what, 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  select * into l from app.listing where id = v.listing_id; select * into r from app.account where id = v.renter_id; select * into o from app.account where id = v.lister_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'status', v.status, 'title', l.title, 'renter_email', r.email, 'renter_first', app.first_name(r.name), 'lister_email', o.email, 'lister_first', app.first_name(o.name));
end $$;

-- ------------------------------------------------------------------ reviews of closed rentals (YP-14)
create table app.review (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null unique references app.rent_request (id) on delete cascade,
  listing_id  uuid not null references app.listing (id) on delete cascade,
  lister_id   uuid not null references app.account (id) on delete cascade,
  renter_id   uuid not null references app.account (id) on delete cascade,
  rating      integer not null check (rating between 1 and 5),
  body        text not null default '' check (length(body) <= 2000),
  reply       text check (reply is null or length(reply) between 1 and 1000),
  replied_at  timestamptz,
  status      text not null default 'published' check (status in ('published', 'hidden')),
  created_at  timestamptz not null default now()
);
create index review_listing on app.review (listing_id, created_at desc) where status = 'published';
create index review_lister on app.review (lister_id, created_at desc) where status = 'published';
create index review_renter on app.review (renter_id);
create function app.review_create(p_request uuid, p_renter uuid, p_rating integer, p_body text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; o app.account; l app.listing; v_id uuid;
begin
  select * into v from app.rent_request where id = p_request and renter_id = p_renter;
  if v.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if v.status <> 'closed' then raise exception 'You can review a rental once it is finished.' using errcode = 'P0001'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Choose 1 to 5 stars.' using errcode = 'P0001'; end if;
  insert into app.review (request_id, listing_id, lister_id, renter_id, rating, body) values (v.id, v.listing_id, v.lister_id, v.renter_id, p_rating, left(app.mask_contact(btrim(coalesce(p_body, ''))), 2000))
    on conflict (request_id) do nothing returning id into v_id;
  if v_id is null then raise exception 'You already reviewed this rental.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = v.listing_id; select * into o from app.account where id = v.lister_id;
  if l.status = 'published' then perform app.listing_touch_public(l); end if;
  perform app.act('review', 'A renter reviewed ' || app.mask_contact(l.title) || ' (' || p_rating || ' of 5)', '/listing/' || l.slug, 'reviewed', 'review', v_id::text);
  return jsonb_build_object('id', v_id, 'rating', p_rating, 'title', l.title, 'slug', l.slug, 'lister_email', o.email, 'lister_first', app.first_name(o.name), 'request_id', v.id);
end $$;
create function app.review_reply(p_review uuid, p_lister uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_body text := left(app.mask_contact(btrim(coalesce(p_body, ''))), 1000); n integer;
begin
  if length(v_body) = 0 then raise exception 'Write your reply.' using errcode = 'P0001'; end if;
  update app.review set reply = v_body, replied_at = now() where id = p_review and lister_id = p_lister and reply is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'That review was not found, or you already replied to it.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;
create function app.rating_of(p_listing uuid, p_lister uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('count', count(*), 'average', round(avg(rating), 1), 'markup', count(*) >= coalesce(app.setting_int('review_min_for_rating'), 3))
  from app.review where status = 'published' and (p_listing is null or listing_id = p_listing) and (p_lister is null or lister_id = p_lister) $$;
create function app.reviews_json(p_listing uuid, p_lister uuid, p_limit integer default 20) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'rating', v.rating, 'body', v.body, 'reply', v.reply, 'at', v.created_at, 'by', app.first_name(a.name), 'title', l.title, 'slug', l.slug) order by v.created_at desc), '[]'::jsonb)
  from (select * from app.review where status = 'published' and (p_listing is null or listing_id = p_listing) and (p_lister is null or lister_id = p_lister) order by created_at desc limit p_limit) v
  join app.account a on a.id = v.renter_id join app.listing l on l.id = v.listing_id $$;

-- ------------------------------------------------------------------ what each side reads (fee privacy)
-- The lister's view never carries the renter's fee, tax or total; the renter's view never carries the commission or
-- what the lister keeps. Neither carries an email, a phone number or the exact address.
drop view app.v_request_for_lister; drop view app.v_request_for_renter;
create view app.v_request_for_lister with (security_invoker = true) as
  select q.id, q.number, q.status, q.start_date, q.end_date, q.days, q.billable_days, q.units, q.start_at, q.end_at, q.hours, q.subtotal_cents, q.currency, q.payment_mode, q.created_at, q.answered_at, q.instant,
         q.commission_bps, q.commission_cents, q.lister_earnings_cents, q.picked_up_at, q.returned_at, q.closed_at,
         q.lister_id, q.listing_id, l.title, l.slug, app.first_name(r.name) as other_first, r.created_at as other_since, (r.email_verified_at is not null) as other_verified
  from app.rent_request q join app.listing l on l.id = q.listing_id join app.account r on r.id = q.renter_id;
create view app.v_request_for_renter with (security_invoker = true) as
  select q.id, q.number, q.status, q.start_date, q.end_date, q.days, q.billable_days, q.units, q.start_at, q.end_at, q.hours, q.subtotal_cents, q.renter_fee_cents, q.tax_cents, q.total_cents, q.deposit_cents, q.currency, q.payment_mode,
         q.created_at, q.answered_at, q.instant, q.picked_up_at, q.returned_at, q.closed_at,
         q.renter_id, q.listing_id, l.title, l.slug, app.first_name(o.name) as other_first, o.created_at as other_since, (o.email_verified_at is not null) as other_verified, p.name as pickup_area
  from app.rent_request q join app.listing l on l.id = q.listing_id join app.account o on o.id = q.lister_id left join app.place p on p.id = l.place_id;
create or replace function app.api_request_view(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v jsonb; v_role text; v_me uuid := app.uuid_of(p, 'account_id'); v_id uuid := app.uuid_of(p, 'id');
begin
  select to_jsonb(x), 'lister' into v, v_role from app.v_request_for_lister x where x.id = v_id and x.lister_id = v_me;
  if v is null then select to_jsonb(x), 'renter' into v, v_role from app.v_request_for_renter x where x.id = v_id and x.renter_id = v_me; end if;
  if v is null then return null; end if;
  return jsonb_build_object('role', v_role, 'request', v,
    'offer', (select jsonb_build_object('start_date', f.start_date, 'end_date', f.end_date, 'subtotal_cents', f.subtotal_cents, 'note', f.note, 'expires_at', f.expires_at) from app.rent_offer f where f.request_id = v_id and f.status = 'open'),
    'review', (select jsonb_build_object('id', w.id, 'rating', w.rating, 'body', w.body, 'reply', w.reply) from app.review w where w.request_id = v_id and w.status = 'published'),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('from', from_role, 'body', body, 'at', at) order by at), '[]'::jsonb) from app.rent_request_message where request_id = v_id and not staff_only));
end $$;

-- ------------------------------------------------------------------ the gateway's new names
create function app.api_quote(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing; v_start date := nullif(p ->> 'start', '')::date; v_end date := coalesce(nullif(p ->> 'end', '')::date, nullif(p ->> 'start', '')::date); v_hours numeric := nullif(p ->> 'hours', '')::numeric; q jsonb;
begin
  select * into l from app.listing where slug = p ->> 'slug' and status = 'published';
  if l.id is null or v_start is null or v_end < v_start or v_end - v_start > 366 then return null; end if;
  if v_hours is not null and l.price_hour_cents is null then return null; end if;
  q := app.quote(l, v_start, v_end, greatest(coalesce(nullif(p ->> 'units', '')::integer, 1), 1), v_hours);
  -- the public quote is the renter's side only
  return q - 'commission_bps' - 'commission_cents' - 'lister_earnings_cents' || jsonb_build_object('free_units', app.units_free(l, v_start, v_end),
    'closed', (select coalesce(jsonb_agg(d::date), '[]'::jsonb) from generate_series(v_start, v_end, interval '1 day') d where app.is_closed(l, d::date)));
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then return null;
end $$;
-- The days of a listing for the coming weeks: free units, closed or not. Public (what the calendar on the listing page shows).
create function app.api_availability(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing; v_from date := greatest(coalesce(nullif(p ->> 'from', '')::date, current_date), current_date); v_days integer := least(greatest(coalesce((p ->> 'days')::integer, 42), 1), 92);
begin
  select * into l from app.listing where slug = p ->> 'slug' and (status = 'published' or account_id = app.uuid_of(p, 'account_id'));
  if l.id is null then return null; end if;
  return jsonb_build_object('units', l.units, 'rent_mode', l.rent_mode, 'slot_minutes', l.slot_minutes, 'open_hours', l.open_hours,
    'days', (select jsonb_agg(jsonb_build_object('date', d::date, 'free', app.units_free(l, d::date, d::date), 'closed', app.is_closed(l, d::date)) order by d) from generate_series(v_from, v_from + v_days - 1, interval '1 day') d),
    'taken_slots', case when l.rent_mode <> 'daily' then (select coalesce(jsonb_agg(jsonb_build_object('start_at', q.start_at, 'end_at', q.end_at, 'units', q.units)), '[]'::jsonb) from app.rent_request q
       where q.listing_id = l.id and q.start_at is not null and q.status in ('offered', 'accepted', 'confirmed', 'active') and q.start_date between v_from and v_from + v_days - 1) end);
end $$;
create function app.api_request_offer(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  return app.rental_offer(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), nullif(p ->> 'start', '')::date, nullif(p ->> 'end', '')::date,
    case when nullif(btrim(coalesce(p ->> 'price', '')), '') is null then null else round((p ->> 'price')::numeric * 100)::integer end, p ->> 'note');
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
  raise exception 'One of the values could not be read. Check the days and the price.' using errcode = 'P0001';
end $$;
create function app.api_request_offer_answer(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.rental_offer_answer(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), coalesce((p ->> 'accept')::boolean, false)) $$;
create function app.api_request_mark(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.rental_mark(app.uuid_of(p, 'id'), 'lister', app.uuid_of(p, 'account_id'), p ->> 'what') $$;
create function app.api_review_create(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin return app.review_create(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), (p ->> 'rating')::integer, p ->> 'body');
exception when invalid_text_representation then raise exception 'Choose 1 to 5 stars.' using errcode = 'P0001'; end $$;
create function app.api_review_reply(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.review_reply(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), p ->> 'body') $$;
-- The lister's calendar: blocks and closed days of their own listings.
create function app.api_calendar_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'units', l.units, 'status', l.status) order by l.title), '[]'::jsonb) from app.listing l where l.account_id = app.uuid_of(p, 'account_id') and l.status not in ('archived', 'rejected')),
    'blocks', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'listing_id', b.listing_id, 'title', l.title, 'start_date', b.start_date, 'end_date', b.end_date, 'units', b.units, 'note', b.note) order by b.start_date), '[]'::jsonb)
               from app.listing_block b join app.listing l on l.id = b.listing_id where l.account_id = app.uuid_of(p, 'account_id') and b.end_date >= current_date),
    'closed', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'listing_id', c.listing_id, 'title', (select title from app.listing where id = c.listing_id), 'kind', c.kind, 'start_date', c.start_date, 'end_date', c.end_date, 'weekday', c.weekday, 'note', c.note) order by c.created_at), '[]'::jsonb)
               from app.closed_day c where c.account_id = app.uuid_of(p, 'account_id') or c.listing_id in (select id from app.listing where account_id = app.uuid_of(p, 'account_id'))),
    'rentals', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'listing_id', q.listing_id, 'title', l.title, 'start_date', q.start_date, 'end_date', q.end_date, 'units', q.units, 'status', q.status) order by q.start_date), '[]'::jsonb)
               from app.rent_request q join app.listing l on l.id = q.listing_id where q.lister_id = app.uuid_of(p, 'account_id') and q.status in ('offered', 'accepted', 'confirmed', 'active') and q.end_date >= current_date)) $$;
create function app.api_block_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v uuid;
begin
  if coalesce((p ->> 'remove')::boolean, false) then
    delete from app.listing_block b using app.listing x where b.id = app.uuid_of(p, 'id') and x.id = b.listing_id and x.account_id = app.uuid_of(p, 'account_id') returning b.listing_id into v;
    if v is null then raise exception 'That block was not found.' using errcode = 'P0001'; end if;
    perform app.low_units_check(v);
    return jsonb_build_object('ok', true);
  end if;
  select * into l from app.listing where id = app.uuid_of(p, 'listing_id') and account_id = app.uuid_of(p, 'account_id') for update;
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if nullif(p ->> 'start', '') is null or nullif(p ->> 'end', '') is null or (p ->> 'end')::date < (p ->> 'start')::date then raise exception 'Choose the first and last day to block.' using errcode = 'P0001'; end if;
  if coalesce(nullif(p ->> 'units', '')::integer, 1) > l.units then raise exception 'This listing has % to block.', l.units using errcode = 'P0001'; end if;
  if app.units_free(l, (p ->> 'start')::date, (p ->> 'end')::date) < coalesce(nullif(p ->> 'units', '')::integer, 1) then raise exception 'A rental already holds those days. Block other days or fewer.' using errcode = 'P0001'; end if;
  insert into app.listing_block (listing_id, start_date, end_date, units, note) values (l.id, (p ->> 'start')::date, (p ->> 'end')::date, coalesce(nullif(p ->> 'units', '')::integer, 1), nullif(left(btrim(coalesce(p ->> 'note', '')), 200), '')) returning id into v;
  perform app.live_bump(array['listings']);
  return jsonb_build_object('ok', true, 'id', v, 'low_units', app.low_units_check(l.id));
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation then raise exception 'Check the days and the number to block.' using errcode = 'P0001';
end $$;
create function app.api_closed_day_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_listing uuid := app.uuid_of(p, 'listing_id'); v_me uuid := app.uuid_of(p, 'account_id'); n integer;
begin
  if v_me is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if coalesce((p ->> 'remove')::boolean, false) then
    delete from app.closed_day c where c.id = app.uuid_of(p, 'id') and (c.account_id = v_me or c.listing_id in (select id from app.listing where account_id = v_me));
    get diagnostics n = row_count;
    if n = 0 then raise exception 'That closed day was not found.' using errcode = 'P0001'; end if;
    return jsonb_build_object('ok', true);
  end if;
  if v_listing is not null and not exists (select 1 from app.listing where id = v_listing and account_id = v_me) then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  insert into app.closed_day (account_id, listing_id, kind, start_date, end_date, weekday, note)
  values (case when v_listing is null then v_me end, v_listing, p ->> 'kind', nullif(p ->> 'start', '')::date, case when p ->> 'kind' = 'range' then nullif(p ->> 'end', '')::date end, case when p ->> 'kind' = 'weekday' then (p ->> 'weekday')::integer end, nullif(left(btrim(coalesce(p ->> 'note', '')), 120), ''));
  perform app.live_bump(array['listings']);
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation or not_null_violation then raise exception 'Choose a day, a range of days or a weekday.' using errcode = 'P0001';
end $$;
-- The rental settings of a listing (units, low-units alert, instant book, hourly renting, the lister's own terms).
create function app.api_listing_rental_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; f jsonb := coalesce(p -> 'fields', '{}'::jsonb); v_hours jsonb; k text; v_mode text;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') for update;
  if l.id is null or l.status in ('archived', 'rejected') then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if f ? 'open_hours' then
    v_hours := f -> 'open_hours';
    if jsonb_typeof(v_hours) <> 'object' then raise exception 'Choose the opening hours from the list.' using errcode = 'P0001'; end if;
    for k in select jsonb_object_keys(v_hours) loop
      if k !~ '^[0-6]$' or jsonb_typeof(v_hours -> k) <> 'array' or (v_hours -> k ->> 0)::integer not between 0 and 1439 or (v_hours -> k ->> 1)::integer not between 1 and 1440 or (v_hours -> k ->> 1)::integer <= (v_hours -> k ->> 0)::integer then
        raise exception 'Opening hours need an opening time before the closing time.' using errcode = 'P0001';
      end if;
    end loop;
  end if;
  v_mode := case when f ? 'rent_mode' then f ->> 'rent_mode' else l.rent_mode end;
  if f ? 'instant_book' and (f ->> 'instant_book')::boolean and not app.setting_bool('instant_book_on') then raise exception 'Instant book is switched off for now.' using errcode = 'P0001'; end if;
  if app.has_contact(coalesce(f ->> 'terms', '')) then raise exception 'Leave phone numbers and email addresses out of your terms.' using errcode = 'P0001'; end if;
  update app.listing set
    units = case when f ? 'units' then (f ->> 'units')::integer else units end,
    low_units_alert = case when f ? 'low_units_alert' then nullif(f ->> 'low_units_alert', '')::integer else low_units_alert end,
    instant_book = case when f ? 'instant_book' then (f ->> 'instant_book')::boolean else instant_book end,
    rent_mode = v_mode,
    price_hour_cents = case when f ? 'price_hour' then case when nullif(btrim(f ->> 'price_hour'), '') is null then null else round((f ->> 'price_hour')::numeric * 100)::integer end else price_hour_cents end,
    slot_minutes = case when f ? 'slot_minutes' then (f ->> 'slot_minutes')::integer else slot_minutes end,
    open_hours = case when f ? 'open_hours' then v_hours else open_hours end,
    terms = case when f ? 'terms' then left(btrim(f ->> 'terms'), 4000) else terms end
  where id = l.id returning * into l;
  if l.rent_mode <> 'daily' and (l.price_hour_cents is null or l.open_hours = '{}'::jsonb) then raise exception 'To rent by the hour, set a price per hour and the hours on at least one day.' using errcode = 'P0001'; end if;
  if l.status = 'published' then perform app.listing_touch_public(l); end if;
  return jsonb_build_object('units', l.units, 'low_units_alert', l.low_units_alert, 'instant_book', l.instant_book, 'rent_mode', l.rent_mode, 'price_hour_cents', l.price_hour_cents, 'slot_minutes', l.slot_minutes, 'open_hours', l.open_hours, 'terms', l.terms);
exception when invalid_text_representation or numeric_value_out_of_range or check_violation then raise exception 'One of the values is out of range. Check the units, the price and the block length.' using errcode = 'P0001';
end $$;
create or replace function app.listing_mine_json(l app.listing) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', l.id, 'status', l.status, 'review_reason', l.review_reason, 'slug', l.slug, 'title', l.title, 'category_id', l.category_id, 'place_id', l.place_id, 'condition', l.condition,
    'description', l.description, 'rules', l.rules, 'price_day_cents', l.price_day_cents, 'price_week_cents', l.price_week_cents, 'min_days', l.min_days, 'available_from', l.available_from,
    'pickup_address', l.pickup_address, 'pickup_postal', l.pickup_postal, 'updated_at', l.updated_at, 'missing', to_jsonb(app.listing_missing(l.id)),
    'units', l.units, 'low_units_alert', l.low_units_alert, 'instant_book', l.instant_book, 'rent_mode', l.rent_mode, 'price_hour_cents', l.price_hour_cents, 'slot_minutes', l.slot_minutes, 'open_hours', l.open_hours, 'terms', l.terms,
    'commission_bps', app.commission_bps_for(l.account_id, l.category_id),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'key', storage_key, 'alt', alt, 'sort', sort) order by sort, created_at), '[]'::jsonb) from app.listing_photo where listing_id = l.id and status = 'ready')) $$;

-- ------------------------------------------------------------------ the tick: offers expire, rentals close, reminders
create function app.api_tick_rentals(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_notices jsonb := '[]'::jsonb; r record; v_h integer := coalesce(app.setting_int('reminder_hours_before'), 24);
begin
  -- an offer nobody answered in time: the request expires and the units are free again
  for r in update app.rent_offer f set status = 'expired', decided_at = now() where f.status = 'open' and f.expires_at < now() returning f.request_id loop
    update app.rent_request set status = 'expired' where id = r.request_id and status = 'offered';
    update app.todo set done_at = now() where subject = 'request:' || r.request_id and done_at is null;
    v_notices := v_notices || (select jsonb_build_object('code', 'rent_offer_expired', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'slug', l.slug, 'number', q.number))
      from app.rent_request q join app.account a on a.id = q.renter_id join app.listing l on l.id = q.listing_id where q.id = r.request_id);
  end loop;
  -- a returned rental closes after the return window: the review opens (and the payout becomes available with payments)
  for r in update app.rent_request q set status = 'closed', closed_at = now(), review_asked_at = now() where q.status = 'returned' and q.returned_at < now() - make_interval(hours => coalesce(app.setting_int('return_window_hours'), 48))
           returning q.id, q.number, q.renter_id, q.lister_id, q.listing_id, q.lister_earnings_cents, q.currency loop
    v_notices := v_notices || (select jsonb_build_object('code', 'renter_review_request', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number))
      from app.account a, app.listing l where a.id = r.renter_id and l.id = r.listing_id);
    v_notices := v_notices || (select jsonb_build_object('code', 'lister_rental_completed', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number, 'lister_earnings_cents', r.lister_earnings_cents, 'currency', r.currency))
      from app.account a, app.listing l where a.id = r.lister_id and l.id = r.listing_id);
  end loop;
  -- reminders, once each, to both sides: the pickup and the return
  for r in update app.rent_request q set reminded_pickup_at = now() where q.status = 'confirmed' and q.reminded_pickup_at is null
             and coalesce(q.start_at, q.start_date::timestamp at time zone 'America/Toronto' + interval '9 hours') between now() and now() + make_interval(hours => v_h)
           returning q.id, q.number, q.renter_id, q.lister_id, q.listing_id, q.start_date, q.end_date loop
    v_notices := v_notices || (select jsonb_agg(jsonb_build_object('code', 'rental_pickup_soon', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number, 'start_date', r.start_date, 'end_date', r.end_date, 'role', case when a.id = r.renter_id then 'renter' else 'lister' end)))
      from app.account a, app.listing l where a.id in (r.renter_id, r.lister_id) and l.id = r.listing_id);
    perform app.push_notify(x, null, 'reminders', 'Pickup is coming up', (select title from app.listing where id = r.listing_id) || ', ' || to_char(r.start_date, 'FMDay FMMonth FMDD') || '.', '/account/requests/' || r.id, 'pickup-' || r.number) from unnest(array[r.renter_id, r.lister_id]) x;
  end loop;
  for r in update app.rent_request q set reminded_return_at = now() where q.status = 'active' and q.reminded_return_at is null
             and coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto' - interval '6 hours') between now() and now() + make_interval(hours => v_h)
           returning q.id, q.number, q.renter_id, q.lister_id, q.listing_id, q.start_date, q.end_date loop
    v_notices := v_notices || (select jsonb_agg(jsonb_build_object('code', 'rental_return_due', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number, 'start_date', r.start_date, 'end_date', r.end_date, 'role', case when a.id = r.renter_id then 'renter' else 'lister' end)))
      from app.account a, app.listing l where a.id in (r.renter_id, r.lister_id) and l.id = r.listing_id);
    perform app.push_notify(x, null, 'reminders', 'The return is coming up', (select title from app.listing where id = r.listing_id) || ', ' || to_char(r.end_date, 'FMDay FMMonth FMDD') || '.', '/account/requests/' || r.id, 'return-' || r.number) from unnest(array[r.renter_id, r.lister_id]) x;
  end loop;
  if jsonb_array_length(v_notices) > 0 then perform app.live_bump(array['requests']); end if;
  return jsonb_build_object('notices', v_notices);
end $$;

-- ------------------------------------------------------------------ staff
create or replace function app.status_group(p text) returns text language sql immutable as $$
  select case p when 'new' then 'new' when 'needs_info' then 'waiting' when 'offered' then 'waiting' when 'accepted' then 'waiting' when 'confirmed' then 'active' when 'active' then 'active' when 'returned' then 'active'
    when 'closed' then 'done' when 'disputed' then 'problem' else 'cancelled' end $$;
create or replace function app.order_row(q app.rent_request) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', q.id::text, 'kind', 'rental', 'number', q.number, 'status', q.status, 'status_group', app.status_group(q.status), 'placed_at', q.created_at,
    'starts_at', coalesce(q.start_at, q.start_date::timestamp at time zone 'America/Toronto'), 'ends_at', coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto'), 'customer_id', q.renter_id::text,
    'customer_name', (select app.first_name(name) from app.account where id = q.renter_id), 'total_cents', coalesce(q.total_cents, q.subtotal_cents), 'paid_cents', 0,
    'balance_cents', case when q.status in ('accepted', 'confirmed', 'active', 'returned') then coalesce(q.total_cents, q.subtotal_cents) else 0 end, 'currency', q.currency, 'assignee_staff_id', q.assignee_staff_id::text, 'url', '/staff/requests/' || q.id) $$;
create or replace function app.request_staff_json(q app.rent_request) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', q.id, 'number', q.number, 'status', q.status, 'start_date', q.start_date, 'end_date', q.end_date, 'days', q.days, 'units', q.units, 'hours', q.hours, 'start_at', q.start_at, 'subtotal_cents', q.subtotal_cents, 'currency', q.currency,
    'renter_fee_cents', q.renter_fee_cents, 'tax_cents', q.tax_cents, 'total_cents', q.total_cents, 'deposit_cents', q.deposit_cents, 'commission_bps', q.commission_bps, 'commission_cents', q.commission_cents, 'lister_earnings_cents', q.lister_earnings_cents, 'instant', q.instant,
    'payment_mode', q.payment_mode, 'created_at', q.created_at, 'answered_at', q.answered_at, 'answered_by', q.answered_by, 'assignee_staff_id', q.assignee_staff_id,
    'title', l.title, 'slug', l.slug, 'renter', jsonb_build_object('id', r.id, 'name', r.name, 'email', r.email, 'phone', r.phone), 'lister', jsonb_build_object('id', o.id, 'name', o.name, 'email', o.email, 'phone', o.phone))
  from app.listing l, app.account r, app.account o where l.id = q.listing_id and r.id = q.renter_id and o.id = q.lister_id $$;
create or replace function app.d_requests(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(app.request_staff_json(q) order by q.created_at desc), '[]'::jsonb) from (
    select * from app.rent_request where (nullif(p ->> 'status', '') is null and status in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned') or status = p ->> 'status') order by created_at desc limit 200) q $$;
create function app.d_request_mark(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin perform app.need_role('admin', 'support', 'trust_safety'); return app.rental_mark(app.uuid_of(p, 'id'), 'staff', app.me(), p ->> 'what'); end $$;
create function app.d_commission_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v integer := case when nullif(btrim(coalesce(p ->> 'percent', '')), '') is null then null else round((p ->> 'percent')::numeric * 100)::integer end;
begin
  perform app.need_role('admin', 'finance');
  if v is not null and v not between 0 and 5000 then raise exception 'Use a commission from 0 to 50 percent.' using errcode = 'P0001'; end if;
  if p ->> 'category' is not null then update app.category set commission_bps = v where id = p ->> 'category';
  elsif app.uuid_of(p, 'account') is not null then update app.account set commission_bps = v where id = app.uuid_of(p, 'account');
  else raise exception 'Choose a category or a lister.' using errcode = 'P0001'; end if;
  if not found then raise exception 'That was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Use a commission from 0 to 50 percent.' using errcode = 'P0001';
end $$;
create function app.d_closed_day_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce((p ->> 'remove')::boolean, false) then delete from app.closed_day where id = app.uuid_of(p, 'id') and account_id is null and listing_id is null; return jsonb_build_object('ok', true); end if;
  insert into app.closed_day (kind, start_date, end_date, weekday, note) values (p ->> 'kind', nullif(p ->> 'start', '')::date, case when p ->> 'kind' = 'range' then nullif(p ->> 'end', '')::date end, case when p ->> 'kind' = 'weekday' then (p ->> 'weekday')::integer end, nullif(left(btrim(coalesce(p ->> 'note', '')), 120), ''));
  perform app.live_bump(array['listings']);
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation or not_null_violation then raise exception 'Choose a day, a range of days or a weekday.' using errcode = 'P0001';
end $$;
create function app.d_rental_rules(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'closed', (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]'::jsonb) from app.closed_day c where c.account_id is null and c.listing_id is null),
    'tax', (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]'::jsonb) from app.tax_rule t),
    'categories', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'commission_bps', commission_bps) order by sort) from app.category),
    'default_percent', app.setting_int('lister_commission_percent'),
    'overrides', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'commission_bps', commission_bps) order by name), '[]'::jsonb) from app.account where commission_bps is not null)) $$;
create function app.d_review_hide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'trust_safety');
  update app.review set status = case when coalesce((p ->> 'hide')::boolean, true) then 'hidden' else 'published' end where id = app.uuid_of(p, 'id');
  if not found then raise exception 'That review was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;
create function app.d_reviews(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'rating', v.rating, 'body', v.body, 'reply', v.reply, 'status', v.status, 'at', v.created_at, 'title', l.title, 'slug', l.slug, 'renter', r.name, 'lister', o.name) order by v.created_at desc), '[]'::jsonb)
  from (select * from app.review order by created_at desc limit 200) v join app.listing l on l.id = v.listing_id join app.account r on r.id = v.renter_id join app.account o on o.id = v.lister_id $$;

insert into app.api_allow (name) select unnest(array['quote', 'availability', 'request_offer', 'request_offer_answer', 'request_mark', 'review_create', 'review_reply', 'calendar_mine', 'block_set', 'closed_day_set', 'listing_rental_set', 'tick_rentals']);
insert into app.door_allow (call, name) values ('ops_do', 'request_mark'), ('staff_do', 'commission_set'), ('admin_do', 'closed_day_set'), ('staff_read', 'rental_rules'), ('staff_do', 'review_hide'), ('staff_read', 'reviews');

select app.posture(array['listing_block', 'closed_day', 'tax_rule', 'rent_offer', 'review', 'v_request_for_lister', 'v_request_for_renter']);
update app.schema_marker set version = 18, applied_at = now();
