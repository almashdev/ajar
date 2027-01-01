-- 0279 Seven gaps (REQ-150): extra days that approve themselves while the days are free, no instant booking on a calendar nobody can
-- read, a deposit named only when one is held, a later return that both sides keep to, the time an item is due back in every message,
-- an email about a sign-in on a new device, and help when something goes wrong during a rental.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzz_gaps_jan1.sql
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

-- ---- tables
-- locks-ok: new columns without a rewrite, on small tables
alter table app.listing add column extend_ask boolean not null default false,
  add column return_by smallint check (return_by between 1 and 1439);
-- the return time is the listing's at the moment of booking; older rentals have none and stay due at the end of their last day
alter table app.rent_request add column return_by smallint check (return_by between 1 and 1439), add column return_agreed_at timestamptz;
-- an extension agreed before today has no day to pay by, so it never runs out
alter table app.rental_extension add column pay_by timestamptz;
create index rental_extension_agreed on app.rental_extension (request_id) where status = 'accepted';
-- the browsers and phones an account signed in on: a hash of a random number in a cookie, and words such as Chrome on Windows
create table app.account_device (
  account_id  uuid not null references app.account (id) on delete cascade,
  device_hash text not null check (length(device_hash) between 16 and 128),
  label       text not null check (length(label) between 1 and 80),
  created_at  timestamptz not null default now(),
  seen_at     timestamptz not null default now(),
  primary key (account_id, device_hash)
);
alter table app.account_device enable row level security;
revoke all on app.account_device from public, anon, authenticated, service_role;

-- ---- settings
insert into app.setting (key, value, label, grp, is_public) values
  ('extensions_at_once', 'true', 'Extra days: agreed at once while the days are free, unless the lister wants to be asked', 'rentals', false),
  ('extension_pay_hours', '24', 'Extra days: hours the renter has to pay for days that were agreed', 'rentals', false),
  ('later_return_max_hours', '48', 'Later return: most hours a lister or our team can give for free', 'rentals', false);
update app.setting set value = value || '{"renter_extension_payment": 12, "renter_return_agreed": 6, "lister_return_agreed": 12}'::jsonb where key = 'mail_late_hours';
insert into app.push_code (code, topic, urgent, why) values
  ('renter_extension_payment', 'money', false, null), ('renter_return_agreed', 'bookings', false, null), ('lister_return_agreed', 'bookings', false, null),
  ('lister_rental_incident', null, false, 'what the renter wrote is a message on the rental, and that message goes to the phone');
insert into app.alert_rule (rule, label, grp, who, tier, topic, enabled, fixed, hint) values
  ('rental_incident', 'A renter reports a problem during a rental', 'requests', '{admin,support,trust_safety}', 'urgent', 'requests', true, false, 'Someone is hurt, or the item broke, was damaged or is gone. Call the renter.');

-- ---- when an item is due back
/* the moment: a later time the lister or our team agreed to, else the hour of an hourly rental, the listing's return time, or the end of the last day */
create function app.rental_due(q app.rent_request) returns timestamptz language sql stable set search_path = 'app', 'pg_temp' as $$
  select greatest(coalesce(q.end_at, (q.end_date::timestamp + make_interval(mins => q.return_by::integer)) at time zone 'America/Toronto', (q.end_date + 1)::timestamp at time zone 'America/Toronto'), q.return_agreed_at) $$;
/* the same in words, written as the site writes a time: "Jan 8, 6:00 p.m.", or "the end of Jan 8, 2026" */
create function app.back_by(q app.rent_request) returns text language sql stable set search_path = 'app', 'pg_temp' as $$
  select case when q.end_at is null and q.return_by is null and coalesce(q.return_agreed_at < app.rental_due(q), true) then 'the end of ' || to_char(q.end_date, 'FMMon FMDD, YYYY')
    else to_char(t.at, 'FMMon FMDD, FMHH12:MI') || case when extract(hour from t.at) < 12 then ' a.m.' else ' p.m.' end end
  from (select app.rental_due(q) at time zone 'America/Toronto' as at) t $$;
create function app.rental_return_time() returns trigger language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare d app.rent_request;
begin
  if tg_op = 'INSERT' then
    if new.start_at is null and new.return_by is null then select l.return_by into new.return_by from app.listing l where l.id = new.listing_id; end if;
  elsif new.return_agreed_at is not null then
    -- days were taken off, or the new end is later than the time agreed. Days that were added before that time leave it alone
    d := new; d.return_agreed_at := null;
    if new.end_date < old.end_date or new.end_at < old.end_at or app.rental_due(d) >= new.return_agreed_at then new.return_agreed_at := null; end if;
  end if;
  return new;
end $$;
create trigger rent_request_return_time before insert on app.rent_request for each row execute function app.rental_return_time();
create trigger rent_request_return_moved before update of end_date, end_at on app.rent_request for each row
  when (old.end_date is distinct from new.end_date or old.end_at is distinct from new.end_at) execute function app.rental_return_time();

/* what an email about a rental says about it, read when the email is written: when it is due back, and the deposit that is really held */
create function app.api_rental_facts(p jsonb) returns jsonb language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select jsonb_build_object('end_date', q.end_date, 'back_by', app.back_by(q), 'agreed', q.return_agreed_at is not null,
      'held_cents', coalesce((select y.amount_cents from app.payment y where y.id = q.deposit_payment_id and y.status = 'authorized' and q.deposit_released_at is null), 0))
    from app.rent_request q where q.id = app.uuid_of(p, 'id') $$;

select pg_temp.patch_fn('app.is_still_out(app.rent_request)'::regprocedure, $a$coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto') < now()$a$,
  $b$greatest(coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto'), q.return_agreed_at) < now()$b$);
-- a later return and agreed extra days keep the item for that time
select pg_temp.patch_fn('app.units_free(app.listing,date,date,timestamptz,timestamptz,uuid)'::regprocedure, 'd::date <= q.end_date + case',
  $b$d::date <= greatest(q.end_date, (q.return_agreed_at at time zone 'America/Toronto')::date, (select e.new_end from app.rental_extension e where e.request_id = q.id and e.status = 'accepted' and e.pay_by is not null)) + case$b$);
select pg_temp.patch_fn('app.units_free(app.listing,date,date,timestamptz,timestamptz,uuid)'::regprocedure, $a$tstzrange(q.start_at, q.end_at, '[)')$a$, $b$tstzrange(q.start_at, greatest(q.end_at, q.return_agreed_at), '[)')$b$);
select pg_temp.patch_fn('app.api_tick_trust(jsonb)'::regprocedure, $a$coalesce(q.end_at, ((q.end_date + 1)::timestamp at time zone 'America/Toronto'))$a$, 'app.rental_due(q)');
-- days that were just agreed: no "bring it back" in the hours the renter has to pay for them. An e-Transfer that was reported does not make that longer
select pg_temp.patch_fn('app.api_tick_trust(jsonb)'::regprocedure, 'where q.status = ''active'' and (q.late_first_at is null or q.late_final_at is null)',
  'where q.status = ''active'' and (q.late_first_at is null or q.late_final_at is null)
              and not exists (select from app.rental_extension e where e.request_id = q.id and e.status = ''accepted'' and e.pay_by > now())');
-- the final notice leaves the same hours after the first reminder as on any other rental, also when the first one had to wait
select pg_temp.patch_fn('app.api_tick_trust(jsonb)'::regprocedure, $a$app.setting_int('late_final_hours')) then$a$,
  $b$app.setting_int('late_final_hours')) and c.late_first_at < now() - make_interval(hours => app.setting_int('late_final_hours') - app.setting_int('late_grace_hours')) then$b$);
select pg_temp.patch_fn('app.api_tick_rentals(jsonb)'::regprocedure, $a$|| ', ' || to_char(r.end_date, 'FMDay FMMonth FMDD') || '.', '/account/requests/' || r.id, 'return-'$a$,
  $b$|| ', back by ' || (select app.back_by(z) from app.rent_request z where z.id = r.id), '/account/requests/' || r.id, 'return-'$b$);
select pg_temp.patch_fn('app.order_row(app.rent_request)'::regprocedure, $a$coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto')$a$, 'app.rental_due(q)');
-- late is past the time agreed, on every screen that counts it
select pg_temp.patch_fn('app.d_live(jsonb)'::regprocedure, 'a.name as renter, o.name as lister', 'a.name as renter, o.name as lister, app.rental_due(q) as due_at');
select pg_temp.patch_fn('app.d_live(jsonb)'::regprocedure, 'r.end_date >= today.d', 'r.due_at >= now()');
select pg_temp.patch_fn('app.d_live(jsonb)'::regprocedure, 'r.end_date < today.d', 'r.due_at < now()');
select pg_temp.patch_fn('app.d_overview(jsonb)'::regprocedure, 'status = ''active'' and end_date < t.d', 'status = ''active'' and app.rental_due(rent_request) < now()');
select pg_temp.patch_fn('app.glance_facts(text)'::regprocedure, 'status = ''active'' and end_date < v_today', 'status = ''active'' and app.rental_due(rent_request) < now()');
/* the money for these extra days may be on its way: the renter said so, or an email from the bank names their number */
create function app.extension_sent(e app.rental_extension) returns boolean language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select app.transfer_reported(array[e.number]) or exists (select from app.bank_receipt b where b.status = 'new' and replace(e.number, '-', '') = any (app._mail_numbers(b.memo))) $$;
/* agreed days that can still be paid: they wait for the payment, or the money may be on its way */
create function app.extension_open(e app.rental_extension) returns boolean language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select case when e.status = 'accepted' and e.pay_by is not null then true when e.status in ('accepted', 'failed') then app.extension_sent(e) else false end $$;
/* the last day that was agreed: the rental's own, a later return, or extra days that can still be paid */
create function app.agreed_end(q app.rent_request) returns date language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select greatest(q.end_date, (q.return_agreed_at at time zone 'America/Toronto')::date, (select max(e.new_end) from app.rental_extension e where e.request_id = q.id and e.status in ('accepted', 'failed') and app.extension_open(e))) $$;
-- a charge for late days counts from the day agreed
select pg_temp.patch_fn('app.claim_evidence_collect(uuid)'::regprocedure, $a$coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto')$a$, 'app.rental_due(q)');
select pg_temp.patch_fn('app.claim_evidence_collect(uuid)'::regprocedure, $a$::date - q.end_date), 'deposit_cents'$a$, $b$::date - app.agreed_end(q)), 'deposit_cents'$b$);
select pg_temp.patch_fn('app.api_claim_view(jsonb)'::regprocedure, 'coalesce(q.returned_at, now())::date - q.end_date', $b$(coalesce(q.returned_at, now()) at time zone 'America/Toronto')::date - app.agreed_end(q)$b$);
select pg_temp.patch_fn('app.api_claim_open(jsonb)'::regprocedure, $a$  if not app.claim_window(q, $a$,
  $b$  if v_kind = 'late' and q.return_agreed_at is not null and coalesce(q.returned_at, now()) <= q.return_agreed_at then
    raise exception 'The return was agreed for %, so nothing is late before that time.', rtrim(app.back_by(q), '.') using errcode = 'P0001'; end if;
  if v_kind = 'late' and exists (select from app.rental_extension e where e.request_id = q.id and app.extension_open(e) and coalesce(q.returned_at, now()) < (e.new_end + 1)::timestamp at time zone 'America/Toronto') then
    raise exception 'Extra days until % were agreed and wait for their payment, so nothing is late before they end.', to_char(app.agreed_end(q), 'FMMonth FMDD') using errcode = 'P0001'; end if;
  if not app.claim_window(q, $b$);
select pg_temp.patch_fn('app.request_staff_json(app.rent_request)'::regprocedure, $a$'start_at', q.start_at,$a$, $b$'start_at', q.start_at, 'back_by', app.back_by(q), 'return_agreed_at', q.return_agreed_at,$b$);

/* A later return, free of charge. The lister gives it, or our team for them with a reason. It is refused when the item is promised to somebody else. */
create function app.rental_later(p_request uuid, p_by text, p_actor uuid, p_at timestamptz, p_note text) returns jsonb
language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request; l app.listing; r app.account; o app.account; v_note text := left(btrim(coalesce(p_note, '')), 500); v_first timestamptz; v_max integer := coalesce(app.setting_int('later_return_max_hours'), 48); v_day date; d jsonb;
begin
  select * into q from app.rent_request where id = p_request for update;
  if q.id is null or p_by not in ('lister', 'staff') or (p_by = 'lister' and q.lister_id is distinct from p_actor) then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if q.status not in ('confirmed', 'active') then raise exception 'A later return can be agreed while the rental is booked or out.' using errcode = 'P0001'; end if;
  if p_by = 'staff' and length(v_note) < 5 then raise exception 'Write who agreed to the later return, and how.' using errcode = 'P0001'; end if;
  v_first := app.rental_due(q);
  if q.return_agreed_at is not null then q.return_agreed_at := null; v_first := app.rental_due(q); end if;  -- a later time that was agreed before can be moved
  if p_at is null or p_at <= greatest(v_first, now()) then raise exception 'Choose a time after % that is still to come.', rtrim(app.back_by(q), '.') using errcode = 'P0001'; end if;
  if p_at > greatest(v_first, now()) + make_interval(hours => v_max) then raise exception 'A later return can be up to % hours later. For more time the renter asks for extra days on the rental page.', v_max using errcode = 'P0001'; end if;
  select * into l from app.listing where id = q.listing_id for update;
  v_day := (p_at at time zone 'America/Toronto')::date;
  if (q.end_at is not null and app.units_free(l, q.start_date, v_day, q.end_at, p_at, q.id) < q.units)
     or (q.end_at is null and v_day > q.end_date and app.units_free(l, q.end_date + 1, v_day, null, null, q.id) < q.units) then
    raise exception 'The item is booked by someone else before that time. Choose an earlier time.' using errcode = 'P0001';
  end if;
  update app.rent_request set return_agreed_at = p_at, late_first_at = null, late_final_at = null where id = q.id returning * into q;
  update app.todo set done_at = now() where subject = 'late:' || q.id and done_at is null;
  if p_by = 'staff' then insert into app.rent_request_message (request_id, from_role, body, staff_only, author) values (q.id, 'staff', 'Later return agreed, ' || app.back_by(q) || ' ' || v_note, true, p_actor); end if;
  perform app.act('request', 'A later return was agreed on ' || q.number, '/staff/requests/' || q.id, 'later', 'rent_request', q.id::text);
  perform app.live_bump(array['requests']);
  select * into r from app.account where id = q.renter_id; select * into o from app.account where id = q.lister_id;
  d := jsonb_build_object('title', l.title, 'number', q.number, 'id', q.id, 'back_by', app.back_by(q), 'by', p_by);
  return jsonb_build_object('back_by', app.back_by(q), 'notices', jsonb_build_array(jsonb_build_object('code', 'renter_return_agreed', 'to', jsonb_build_array(r.email), 'data', d || jsonb_build_object('first', app.first_name(r.name))))
    || case when p_by = 'staff' then jsonb_build_array(jsonb_build_object('code', 'lister_return_agreed', 'to', jsonb_build_array(o.email), 'data', d || jsonb_build_object('first', app.first_name(o.name)))) else '[]'::jsonb end);
end $$;
create function app.api_rental_later(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
begin return app.rental_later(app.uuid_of(p, 'id'), 'lister', app.uuid_of(p, 'account_id'), nullif(p ->> 'at', '')::timestamptz, null);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Choose the day and the time.' using errcode = 'P0001'; end $$;
create function app.d_request_later(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
begin perform app.need_role('admin', 'support', 'trust_safety');
  return app.rental_later(app.uuid_of(p, 'id'), 'staff', app.me(), nullif(p ->> 'at', '')::timestamptz, p ->> 'reason');
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Choose the day and the time.' using errcode = 'P0001'; end $$;

-- ---- a calendar nobody can read
/* an outside calendar of this item failed as often as the lister is told about: its days are unknown until it reads again */
create function app.calendar_unread(l app.listing) returns boolean language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select app.setting_bool('ical_on') and exists (select from app.ical_import i where i.listing_id = l.id and i.active and i.fails >= greatest(coalesce(app.setting_int('ical_fail_notice'), 3), 1)) $$;
create function app.instant_now(l app.listing) returns boolean language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select l.instant_book and app.setting_bool('instant_book_on') and not app.calendar_unread(l) $$;
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure, $a$v_instant := l.instant_book and app.setting_bool('instant_book_on') and$a$, 'v_instant := app.instant_now(l) and');
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure, $a$then 'Asked to book instantly. Book instantly needs a confirmed email, and a checked ID or one earlier rental on Ajar, so it was sent as a request.' end$a$,
  $b$then case when app.calendar_unread(l) then 'Asked to book instantly. The other calendar of the lister cannot be read right now, so it was sent as a request.'
          else 'Asked to book instantly. Book instantly needs a confirmed email, and a checked ID or one earlier rental on Ajar, so it was sent as a request.' end end$b$);
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $a$'instant_book', l.instant_book and app.setting_bool('instant_book_on')$a$, $b$'return_by', l.return_by, 'instant_book', app.instant_now(l)$b$);
select pg_temp.patch_fn('app.api_compare(jsonb)'::regprocedure, $a$'instant_book', l.instant_book$a$, $b$'instant_book', app.instant_now(l)$b$);
select pg_temp.patch_fn('app.api_ical_result(jsonb)'::regprocedure, $a$'name', i.name, 'error', v_err,$a$, $b$'name', i.name, 'instant', l.instant_book and app.setting_bool('instant_book_on'), 'error', v_err,$b$);

-- ---- the listing's own choices
select pg_temp.patch_fn('app.api_listing_rental_set(jsonb)'::regprocedure, '    turnaround_days = case when', $b$    extend_ask = case when f ? 'extend_ask' then (f ->> 'extend_ask')::boolean else extend_ask end,
    return_by = case when f ? 'return_by' then nullif(f ->> 'return_by', '')::smallint else return_by end,
    turnaround_days = case when$b$);
select pg_temp.patch_fn('app.listing_mine_json(app.listing)'::regprocedure, $a$jsonb_build_object('included', l.included,$a$, $b$jsonb_build_object('included', l.included, 'extend_ask', l.extend_ask, 'return_by', l.return_by,$b$);
select pg_temp.patch_fn('app.api_listing_duplicate(jsonb)'::regprocedure, 'delivery_km_cents, turnaround_days)', 'delivery_km_cents, turnaround_days, extend_ask, return_by)');
select pg_temp.patch_fn('app.api_listing_duplicate(jsonb)'::regprocedure, 'l.delivery_km_cents, l.turnaround_days)', 'l.delivery_km_cents, l.turnaround_days, l.extend_ask, l.return_by)');

-- ---- extra days that approve themselves
/* true when nobody has to be asked. Not after a no on this rental, and not for a renter who let agreed days go unpaid twice */
create function app.extend_at_once(q app.rent_request, l app.listing) returns boolean language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select app.setting_bool('extensions_at_once') and not l.extend_ask and l.status = 'published' and not app.calendar_unread(l) and not app.members_blocked(q.renter_id, q.lister_id)
    and not exists (select from app.rental_extension e where e.request_id = q.id and e.status = 'declined')
    and (select count(*) from app.rental_extension e where e.request_id = q.id and e.status in ('lapsed', 'cancelled') and e.pay_by is not null) < 2 $$;
/* until when agreed days can be paid: the hours in the settings, and never after the last of those days */
create function app.extension_pay_by(p_end date) returns timestamptz language sql stable set search_path = 'app', 'pg_temp' as $$
  select least(now() + make_interval(hours => coalesce(app.setting_int('extension_pay_hours'), 24)), (p_end + 1)::timestamp at time zone 'America/Toronto') $$;
/* when the renter first said that they sent it. A transfer that did not work does not count: after that they send it again */
create function app.extension_first_sent(p_number text) returns timestamptz language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select min(f.sent_at) from app.payment_request f where f.reference = p_number and f.sent_at > coalesce((select max(o.declined_at) from app.payment_request o where o.reference = p_number), '-infinity') $$;
/* an e-Transfer for extra days is on its way: three days from the first time the renter said so, however often they say it again */
create function app.extension_transfer(p_number text) returns boolean language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select app.transfer_reported(array[p_number]) and app.extension_first_sent(p_number) > now() - interval '3 days' $$;
select pg_temp.patch_fn('app.api_etransfer_sent(jsonb)'::regprocedure, $a$greatest(expires_at, now() + interval '3 days')$a$,
  $b$greatest(expires_at, coalesce(case when f.reference like 'AJE-%' then app.extension_first_sent(f.reference) end, sent_at, now()) + interval '3 days')$b$);
/* the email with the amount and the pay button */
create function app.extension_to_pay(x app.rental_extension) returns jsonb language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select jsonb_build_object('code', 'renter_extension_payment', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id, 'old_end', x.old_end, 'new_end', x.new_end,
      'days', x.new_end - x.old_end, 'total_cents', x.total_cents, 'currency', x.currency, 'pay_by', x.pay_by))
    from app.rent_request q join app.listing l on l.id = q.listing_id join app.account r on r.id = q.renter_id where q.id = x.request_id $$;
select pg_temp.patch_fn('app.api_extension_ask(jsonb)'::regprocedure, 'v_quote jsonb; o app.account;', 'v_quote jsonb; v_once boolean; o app.account;');
select pg_temp.patch_fn('app.api_extension_ask(jsonb)'::regprocedure, $a$  if coalesce(p ->> 'cards', 'true') <> 'false' and not exists$a$, $b$  if v_end < app.toronto_today() then raise exception 'That day has passed. Choose today or a later day.' using errcode = 'P0001'; end if;
  -- the listing is locked, so two people who want the same days at the same second come one after the other
  select * into l from app.listing where id = q.listing_id for update;
  v_once := app.extend_at_once(q, l) and not exists (select from generate_series(q.end_date + 1, v_end, interval '1 day') g where app.is_closed(l, g::date));  -- a day the lister closed: the lister decides
  if not v_once and coalesce(p ->> 'cards', 'true') <> 'false' and not exists$b$);
select pg_temp.patch_fn('app.api_extension_ask(jsonb)'::regprocedure, $a$  select * into l from app.listing where id = q.listing_id;
$a$, '');
select pg_temp.patch_fn('app.api_extension_ask(jsonb)'::regprocedure, 'status, no_card, answered_at)', 'status, no_card, answered_at, pay_by)');
-- agreed at once: the renter pays on the rental page. A card on file is never charged for it by itself
select pg_temp.patch_fn('app.api_extension_ask(jsonb)'::regprocedure, $a$case when l.instant_book then 'accepted' else 'asked' end, coalesce(p ->> 'cards', 'true') = 'false', case when l.instant_book then now() end)$a$,
  $b$case when v_once then 'accepted' else 'asked' end, v_once or coalesce(p ->> 'cards', 'true') = 'false', case when v_once then now() end, case when v_once then app.extension_pay_by(v_end) end)$b$);
select pg_temp.patch_fn('app.api_extension_ask(jsonb)'::regprocedure, $a$'notices', jsonb_build_array($a$, $b$'notices', case when v_once then jsonb_build_array(app.extension_to_pay(x)) else '[]'::jsonb end || jsonb_build_array($b$);
select pg_temp.patch_fn('app.api_extension_ask(jsonb)'::regprocedure, $a$'answer_hours', $a$, $b$'pay_by', x.pay_by, 'answer_hours', $b$);
select pg_temp.patch_fn('app.api_extension_answer(jsonb)'::regprocedure, 'select * into l from app.listing where id = q.listing_id;', 'select * into l from app.listing where id = q.listing_id for update;');
select pg_temp.patch_fn('app.api_extension_answer(jsonb)'::regprocedure, $a$case when v_ok then 'accepted' else 'declined' end, answered_at = now()$a$,
  $b$case when v_ok then 'accepted' else 'declined' end, answered_at = now(), pay_by = case when v_ok then app.extension_pay_by(x.new_end) end$b$);
select pg_temp.patch_fn('app.api_extension_answer(jsonb)'::regprocedure, '  if v_ok and app.units_free(', $b$  if v_ok and x.new_end < app.toronto_today() then raise exception 'The last day they asked for has passed. Ask them to choose a later day.' using errcode = 'P0001'; end if;
  if v_ok and app.units_free($b$);
-- with no card to charge the renter hears that the lister agreed, and how to pay
select pg_temp.patch_fn('app.api_extension_answer(jsonb)'::regprocedure, $a$case when v_ok then '[]'::jsonb else$a$, $b$case when v_ok and coalesce(x.no_card, false) then jsonb_build_array(app.extension_to_pay(x)) when v_ok then '[]'::jsonb else$b$);
select pg_temp.patch_fn('app.extension_json(app.rental_extension)'::regprocedure, $a$'error', x.error,$a$, $b$'error', x.error, 'pay_by', x.pay_by, 'to_pay', x.status = 'accepted' and coalesce(x.no_card, false),$b$);
select pg_temp.patch_fn('app.api_extension_view(jsonb)'::regprocedure, $a$'end_date', q.end_date,$a$, $b$'end_date', q.end_date, 'back_by', app.back_by(q), 'at_once', (select app.extend_at_once(q, l) from app.listing l where l.id = q.listing_id),$b$);
select pg_temp.patch_fn('app.api_extension_view(jsonb)'::regprocedure, $a$        and exists (select 1 from app.payment_customer k where k.party_id = q.renter_id and k.method_id is not null)$a$,
  $b$        and ((select app.extend_at_once(q, l) from app.listing l where l.id = q.listing_id) or exists (select 1 from app.payment_customer k where k.party_id = q.renter_id and k.method_id is not null))$b$);
-- paid: the days are added only while they are still free. The listing is locked first, in a statement of its own, so the count
-- below reads what the person before us just booked. Money that comes after the time ran out is given back by a person
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $a$    if e.status in ('failed', 'accepted') and e.old_end = q.end_date$a$, $b$    perform 1 from app.listing where id = q.listing_id for update;
    if e.status in ('failed', 'accepted') and e.old_end = q.end_date$b$);
-- agreed days whose money may be on its way stay open after the last of them, and after the return: they were used. A rental that was cancelled has none
select pg_temp.patch_fn('app.owed_cents(text)'::regprocedure, $a$e.no_card is not null and q.status in ('confirmed', 'active') and e.old_end = q.end_date and e.new_end >= (now() at time zone 'America/Toronto')::date$a$,
  $b$e.no_card is not null and e.old_end = q.end_date and (q.status in ('confirmed', 'active') and (e.new_end >= (now() at time zone 'America/Toronto')::date or app.extension_open(e)) or q.status in ('returned', 'closed') and e.status = 'accepted' and e.pay_by is not null)$b$);
select pg_temp.patch_fn('app.owed_cents(text)'::regprocedure, 'and app.units_free(l, e.old_end + 1, e.new_end, null, null, q.id) >= q.units)', $b$and (q.status in ('returned', 'closed') or app.units_free(l, e.old_end + 1, e.new_end, null, null, q.id) >= q.units))$b$);
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $a$e.old_end = q.end_date and q.status in ('confirmed', 'active')$a$, $b$e.old_end = q.end_date and q.status in ('confirmed', 'active', 'returned', 'closed')$b$);
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $a$      v := app.api_extension_result(jsonb_build_object('id', e.id, 'payment_id', y.id));$a$, $b$      v := app.api_extension_result(jsonb_build_object('id', e.id, 'payment_id', y.id));
      if q.status in ('returned', 'closed') then  -- the item is back: a receipt, not "keep it until"
        v := jsonb_build_object('notices', app.owed_receipt(q, e.number, y.captured_cents) || jsonb_path_query_array(v, '$.notices[*] ? (@.code == "lister_extension_booked")'));
        if q.payout_id is not null then
          insert into app.todo (title, priority, source, kind, role, url, subject) values ('Extra days on rental ' || q.number || ' were paid after the lister was paid out: pay the lister $' || app.dollars((e.quote ->> 'lister_earnings_cents')::bigint), 1, 'payment', 'extra_days_payout', 'finance', '/staff/requests/' || q.id, 'extra-days-payout:' || e.id)
            on conflict (subject) where done_at is null do nothing;
        end if;
      end if;$b$);
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $a$o.id <> e.id and o.status in ('asked', 'accepted')) then$a$,
  $b$o.id <> e.id and o.status in ('asked', 'accepted'))
        and (q.status in ('returned', 'closed') or app.units_free((select l from app.listing l where l.id = q.listing_id), e.old_end + 1, e.new_end, null, null, q.id) >= q.units) then$b$);
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $a$    else perform app.paid_for_nothing(new.reference, y.id); end if;
  elsif new.reference like 'AJX-%' then$a$, $b$    else
      update app.rental_extension set status = 'cancelled' where id = e.id and status = 'accepted';
      perform app.paid_for_nothing(new.reference, y.id);
    end if;
  elsif new.reference like 'AJX-%' then$b$);
/* an email from the bank that waits for a person may be the payment of this number: a wrong no, or days that are taken away, would cost the customer */
create function app.bank_may_be_for(p_ref text) returns boolean language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select exists (select from app.bank_receipt b cross join lateral app._bank_candidates(b) k where b.status = 'new' and k.item = p_ref and (k.by_number or k.name_full or k.fits and cardinality(app._mail_numbers(b.memo)) = 0)) $$;
select pg_temp.patch_fn('app.d_etransfer_declined(jsonb)'::regprocedure, $a$if exists (select 1 from app.bank_receipt b cross join lateral app._bank_candidates(b) k where b.status = 'new' and k.item = v_ref and (k.by_number or k.name_full or k.fits and cardinality(app._mail_numbers(b.memo)) = 0)) then$a$,
  'if app.bank_may_be_for(v_ref) then');
-- a transfer for extra days did not work: the renter gets the hours to pay again, never past the last of those days
select pg_temp.patch_fn('app.d_etransfer_declined(jsonb)'::regprocedure, 'declare o record;', 'declare o record; v_ext app.rental_extension;');
select pg_temp.patch_fn('app.d_etransfer_declined(jsonb)'::regprocedure, $a$  if not app.rate_check('etno:'$a$, $b$  if v_ref like 'AJE-%' and app.back_owed(v_ref) = 0 then
    select e.* into v_ext from app.rental_extension e where e.number = v_ref for update;
    if v_ext.new_end < app.toronto_today() or not exists (select from app.rent_request r where r.id = v_ext.request_id and r.status in ('confirmed', 'active')) then
      raise exception 'These extra days are over, so the customer cannot send it again. Leave it open: when no money comes in three days it closes, and a late charge can be added.' using errcode = 'P0001'; end if;
    update app.rental_extension set pay_by = greatest(pay_by, app.extension_pay_by(new_end)) where id = v_ext.id and status = 'accepted' and pay_by is not null returning pay_by into v_ext.pay_by;
  end if;
  if not app.rate_check('etno:'$b$);
select pg_temp.patch_fn('app.d_etransfer_declined(jsonb)'::regprocedure, $a$'reason', v_why, 'path', o.path$a$, $b$'reason', v_why, 'path', o.path, 'pay_by', v_ext.pay_by$b$);
/* the item was kept for days that were agreed and never paid: a person decides on a late charge (0236, now in one place) */
create function app.extra_days_kept(q app.rent_request, e app.rental_extension) returns void language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
begin
  if (coalesce(q.returned_at, now()) at time zone 'America/Toronto')::date <= e.old_end or coalesce(q.returned_at, now()) <= app.rental_due(q) then return; end if;  -- back in time, or inside a later time that was agreed
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Rental ' || q.number || ' came back after its last day, and the agreed extra days ($' || app.dollars(e.total_cents) || ') were never paid. Add a late charge if it is owed', 1, 'payment', 'extra_days_unpaid', 'finance', '/staff/requests/' || q.id, 'extra-days:' || e.id)
    on conflict (subject) where done_at is null do nothing;
end $$;
/* days that were agreed and not paid in time are free again. Not while an e-Transfer is on its way or waits for a person, or a card was charged */
create function app.extensions_unpaid() returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare v jsonb := '[]'; c record; q app.rent_request; x app.rental_extension; n jsonb;
begin
  for c in select e.id, e.request_id from app.rental_extension e where e.status = 'accepted' and e.payment_id is null and e.pay_by < now() order by e.pay_by limit 50 loop
    begin
      select * into q from app.rent_request where id = c.request_id for update skip locked;  -- the rental first (payreq_lock)
      continue when q.id is null;
      select * into x from app.rental_extension e where e.id = c.id and e.status = 'accepted' and e.payment_id is null for update;
      continue when x.id is null or app.extension_transfer(x.number) or app.bank_may_be_for(x.number) or exists (select from app.payment y where y.reference = x.number and y.kind in ('charge', 'manual') and y.status = 'succeeded');
      update app.payment_request set status = 'canceled' where reference = x.number and status = 'open';
      if q.status not in ('confirmed', 'active') then  -- the rental is over: nobody is told to bring it back
        update app.rental_extension set status = 'cancelled' where id = x.id;
        if q.status in ('returned', 'closed') then perform app.extra_days_kept(q, x); end if;
        continue;
      end if;
      update app.rental_extension set status = 'lapsed' where id = x.id;
      n := app.extension_to_pay(x);
      v := v || jsonb_build_array(jsonb_build_object('code', 'renter_extension_declined', 'to', n -> 'to', 'data', (n -> 'data') || jsonb_build_object('lapsed', true, 'unpaid', true, 'sent', exists (select from app.payment_request f where f.reference = x.number and f.sent_at is not null))));
      perform app.push_notify(q.lister_id, null, 'bookings', 'Extra days were not paid', 'The days after ' || to_char(x.old_end, 'FMMonth FMDD') || ' on ' || q.number || ' are free again. The rental ends as first agreed.', '/account/requests/' || q.id, 'request-' || q.number);
    exception when others then raise warning 'extension % was not closed: %', c.id, sqlerrm;
    end;
  end loop;
  return v;
end $$;
select pg_temp.patch_fn('app.rental_extra_days_closed()'::regprocedure, $a$    if new.status = 'returned' and e.status <> 'asked' and (coalesce(new.returned_at, now()) at time zone 'America/Toronto')::date > e.old_end then
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('Rental ' || new.number || ' came back after its last day, and the agreed extra days ($' || app.dollars(e.total_cents) || ') were never paid. Add a late charge if it is owed', 1, 'payment', 'extra_days_unpaid', 'finance', '/staff/requests/' || new.id, 'extra-days:' || e.id)
        on conflict (subject) where done_at is null do nothing;
    end if;$a$, $b$    if new.status = 'returned' and e.status <> 'asked' then perform app.extra_days_kept(new, e); end if;$b$);
-- the item is back, or the rental is cancelled, while the money may be on its way
select pg_temp.patch_fn('app.rental_extra_days_closed()'::regprocedure, '    continue when app.transfer_reported(array[e.number]);  -- a reported e-Transfer is left alone: its money is matched by a person', $b$    if new.status in ('returned', 'closed') and e.status <> 'asked' then
      -- the days were used, so they stay open until the money is matched or the time runs out (app.extensions_unpaid). No card is charged for them
      update app.rental_extension set status = 'accepted', no_card = true, pay_by = coalesce(pay_by, now()) where id = e.id;
      continue when app.extension_sent(e) or app.bank_may_be_for(e.number);
    elsif new.status = 'cancelled' and app.extension_sent(e) then
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('Rental ' || new.number || ' was cancelled while an e-Transfer of $' || app.dollars(e.total_cents) || ' for its extra days (' || e.number || ') was on its way. Give it back when it arrives', 1, 'payment', 'extra_days_back', 'finance', '/staff/requests/' || new.id, 'extra-days-back:' || e.id)
        on conflict (subject) where done_at is null do nothing;
      update app.todo set done_at = now() where subject = 'etransfer:' || e.number and done_at is null;
    end if;$b$);
select pg_temp.patch_fn('app.api_extensions_due(jsonb)'::regprocedure, $a$  return jsonb_build_object('notices', v_notices,$a$, $b$  v_notices := v_notices || app.extensions_unpaid();
  return jsonb_build_object('notices', v_notices,$b$);

-- ---- what the rental page shows of it
create function app.rental_help(q app.rent_request, p_account uuid) returns jsonb language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select jsonb_build_object('back_by', app.back_by(q), 'agreed', q.return_agreed_at is not null,
    'can_later', q.lister_id = p_account and q.status in ('confirmed', 'active'), 'later_hours', coalesce(app.setting_int('later_return_max_hours'), 48),
    'team_only', app.members_blocked(q.renter_id, q.lister_id),
    'can_report', q.renter_id = p_account and (q.status = 'active' or (q.status = 'confirmed' and q.start_date <= app.toronto_today()))) $$;
select pg_temp.patch_fn('app.api_request_view(jsonb)'::regprocedure, $a$jsonb_build_object('role', v_role, 'request', v,$a$, $b$jsonb_build_object('role', v_role, 'request', v, 'back', (select app.rental_help(q, v_me) from app.rent_request q where q.id = v_id),$b$);

-- ---- something went wrong during a rental
create function app.api_rental_incident(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request; l app.listing; r app.account; o app.account; v_kind text := p ->> 'kind'; v_label text; v_text text := left(app.mask_contact(btrim(coalesce(p ->> 'text', ''))), 1500); v_open boolean; v_danger boolean; v_alone boolean; v_body text; d jsonb; a record;
begin
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') for update;
  if q.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if not (app.rental_help(q, q.renter_id) ->> 'can_report')::boolean then raise exception 'You can report a problem from the first day until the item is back. Send our team a message instead.' using errcode = 'P0001'; end if;
  v_label := case v_kind when 'danger' then 'Someone is hurt or in danger' when 'broken' then 'It does not work' when 'damaged' then 'It was damaged' when 'lost' then 'It is lost or stolen' when 'other' then 'Something else' end;
  if v_label is null then raise exception 'Choose what happened.' using errcode = 'P0001'; end if;
  if v_kind <> 'danger' and length(v_text) < 5 then raise exception 'Write in a few words what happened.' using errcode = 'P0001'; end if;
  v_alone := app.members_blocked(q.renter_id, q.lister_id);
  -- someone who is hurt has a count of their own: five smaller reports never stand in the way
  if not app.rate_limit('incident:' || case when v_kind = 'danger' then 'danger:' else '' end || q.id, 5, '1 day') then
    raise exception 'You reported this already today, and our team has it. %', case when v_alone then 'Send our team a message with anything new.' else 'Write anything new in the messages on this page.' end using errcode = 'P0001'; end if;
  v_body := v_label || coalesce(': ' || nullif(v_text, ''), '');
  select * into l from app.listing where id = q.listing_id; select * into r from app.account where id = q.renter_id; select * into o from app.account where id = q.lister_id;
  -- one alert and one email while the to do is open, and again when it turns to someone who is hurt
  v_danger := exists (select from app.todo t where t.subject = 'incident:' || q.id and t.done_at is null and t.detail ~ '(^|\n)Someone is hurt or in danger');
  v_open := v_danger or (v_kind <> 'danger' and app.todo_open('incident:' || q.id));
  insert into app.todo (title, priority, source, kind, role, url, subject, detail)
    values ('Problem on rental ' || q.number || ': ' || lower(v_label) || '. Call the renter', 1, 'rental', 'incident', 'trust_safety', '/staff/requests/' || q.id, 'incident:' || q.id, v_body || case when v_alone then E'\nThey blocked each other: only our team sees this report.' else '' end)
    on conflict (subject) where done_at is null do update set detail = left(excluded.detail || E'\n' || coalesce(app.todo.detail, ''), 2000), title = case when v_danger then app.todo.title else excluded.title end, snoozed_until = null;
  -- between two people who blocked each other only our team hears it
  if not v_alone then insert into app.rent_request_message (request_id, from_role, body) values (q.id, 'renter', 'Problem reported. ' || v_body); end if;
  select * into a from app.alert_rule where rule = 'rental_incident' and enabled;
  if found and not v_open then
    insert into app.alert (staff_id, code, tier, title, body, url, grp)
      select s.id, a.rule, a.tier, 'Problem on rental ' || q.number || ': ' || lower(v_label), left(v_body, 400), '/staff/requests/' || q.id, a.grp
        from app.staff s where s.active and s.email not like '%agents.invalid' and (s.role = any (a.who) or (s.owner and 'admin' = any (a.who)));
  end if;
  perform app.act('request', 'The renter reported a problem on ' || q.number, '/staff/requests/' || q.id, 'incident', 'rent_request', q.id::text);
  perform app.live_bump(array['requests', 'todos', 'alerts']);
  d := jsonb_build_object('title', l.title, 'number', q.number, 'id', q.id, 'kind', v_kind, 'kind_label', v_label, 'text', v_text, 'team_only', v_alone);
  return jsonb_build_object('kind', v_kind, 'notices', case when v_open then '[]'::jsonb else jsonb_build_array(jsonb_build_object('code', 'staff_rental_incident', 'to', app.staff_emails('admin', 'trust_safety'), 'data', d)) end
    || case when v_open or v_alone then '[]'::jsonb else jsonb_build_array(jsonb_build_object('code', 'lister_rental_incident', 'to', jsonb_build_array(o.email), 'data', d || jsonb_build_object('first', app.first_name(o.name), 'renter', app.first_name(r.name)))) end);
end $$;

-- ---- a sign-in on a new device
/* Writes the device down. The notice comes back only for a device that is new on an account with another one: never for the first device after today. */
create function app.device_seen(p_account uuid, p_hash text, p_label text, p_tell boolean) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare v_known boolean; v_new boolean; a app.account; v_label text := left(coalesce(nullif(btrim(p_label), ''), 'A browser'), 80);
begin
  delete from app.account_device where account_id = p_account and seen_at < now() - interval '400 days';
  v_known := exists (select from app.account_device where account_id = p_account);
  insert into app.account_device (account_id, device_hash, label) values (p_account, p_hash, v_label) on conflict (account_id, device_hash) do update set seen_at = now(), label = excluded.label returning xmax = 0 into v_new;
  if not (v_known and v_new and p_tell) then return null; end if;
  select * into a from app.account where id = p_account;
  -- one a day for the same kind of device: a browser that forgets its cookies does not fill the inbox
  if not app.notice_first('account_new_device', p_account || ':' || v_label || ':' || app.toronto_today(), a.email) then return null; end if;
  return jsonb_build_object('code', 'account_security_notice', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'what', 'device', 'device', v_label, 'at', now()));
end $$;
select pg_temp.patch_fn('app.api_session_create(jsonb)'::regprocedure, $a$  return jsonb_build_object('ok', true);$a$,
  $b$  return jsonb_build_object('ok', true, 'notice', case when length(p ->> 'device_hash') >= 16 then app.device_seen(app.uuid_of(p, 'account_id'), p ->> 'device_hash', p ->> 'device', coalesce((p ->> 'tell')::boolean, false)) end);$b$);
-- a new password, another owner or an erased account: the devices are forgotten with the sessions
select pg_temp.patch_fn('app.api_password_set(jsonb)'::regprocedure, $a$returning 1)
$a$, $b$returning 1),
       k as (delete from app.account_device where account_id in (select id from u))
$b$);
select pg_temp.patch_fn('app.account_erase(uuid)'::regprocedure, '  delete from app.account_session where account_id = p_account;', '  delete from app.account_session where account_id = p_account; delete from app.account_device where account_id = p_account;');
select pg_temp.patch_fn('app.account_hand_over(uuid)'::regprocedure, '  delete from app.account_session where account_id = p_id;', '  delete from app.account_session where account_id = p_id; delete from app.account_device where account_id = p_id;');
select pg_temp.patch_fn('app.privacy_export(uuid)'::regprocedure, $a$    'made_at', now())$a$, $b$    'devices', (select coalesce(jsonb_agg(jsonb_build_object('device', d.label, 'first_sign_in', d.created_at, 'last_sign_in', d.seen_at) order by d.created_at), '[]'::jsonb) from app.account_device d where d.account_id = p_account),
    'made_at', now())$b$);

-- ---- failed jobs (kit 0.123.0, heal)
-- a failed job stays visible until its next good run, and one that is no longer in the plan is forgotten
select pg_temp.patch_fn('app.heal_signals(timestamptz)'::regprocedure, $o$where not t.ok and t.at > p_now - interval '2 hours' and t.job <> 'heal'$o$, $n$where not t.ok and t.job <> 'heal'$n$);
select pg_temp.patch_fn('app.heal_tick_report(jsonb,timestamptz)'::regprocedure, $o$    continue when coalesce(r ->> 'name', '')$o$, $n$    if jsonb_typeof(r -> 'plan') = 'array' and r -> 'plan' <> '[]' then delete from app.heal_tick_run t where not t.ok and not (r -> 'plan' ? t.job); end if;
    continue when coalesce(r ->> 'name', '')$n$);
-- failures from before the longest pace belong to jobs that are gone: no alarm about them on the first run
delete from app.heal_tick_run where not ok and at < now() - interval '8 days';

-- ---- what is still owed, read once (the list Waiting for an e-Transfer, and the matcher of bank emails)
-- the amount of a line is worked out once, and only for a line that can still have money on it
select pg_temp.patch_fn('app.owed_open()'::regprocedure, '  with r as (', '  with r as materialized (');
select pg_temp.patch_fn('app.owed_open()'::regprocedure, $a$where e.status in ('accepted', 'failed')$a$,
  $b$where e.status in ('accepted', 'failed')
      and (e.old_end = q.end_date and (q.status in ('confirmed', 'active') or q.status in ('returned', 'closed') and e.status = 'accepted') or exists (select from app.payment_back b where b.reference = e.number and b.again and b.settled_at is null))$b$);
select pg_temp.patch_fn('app.owed_open()'::regprocedure, $a$(app.todo_open('claim-balance:' || c.id) or app.todo_open('claim-capture:' || c.id))$a$,
  $b$exists (select from app.todo t where t.subject in ('claim-balance:' || c.id, 'claim-capture:' || c.id) and t.done_at is null)$b$);
-- a changed rental: the same sum as app.owed_cents (what its changes add up to, less what was paid, given back or let go), for all
-- rentals in one read. The test compares the two line by line
select pg_temp.patch_fn('app.owed_open()'::regprocedure, $a$d join app.rent_request q on q.id = d.request_id where q.status in ('confirmed', 'active', 'returned', 'closed')$a$,
  $b$d join app.rent_request q on q.id = d.request_id
        join (select x.request_id, sum(x.delta_cents + x.plan_cents + x.hand_cents) filter (where x.settles) as cents from app.rental_change x group by 1) g on g.request_id = q.id
        left join (select x.request_id, sum(y.captured_cents) as cents from app.rental_change x join app.payment y on y.reference = x.number and y.kind in ('charge', 'manual') and y.status = 'succeeded' group by 1) p on p.request_id = q.id
        left join (select a.request_id, sum(a.amount_cents) as cents from app.refund_ask a where a.change and a.status in ('approved', 'sending', 'done', 'failed') group by 1) w on w.request_id = q.id
       where q.status in ('confirmed', 'active', 'returned', 'closed')$b$);
select pg_temp.patch_fn('app.owed_open()'::regprocedure, 'select d.number, q.renter_id, null, app.owed_cents(d.number),', $b$select d.number, q.renter_id, null,
        (greatest(g.cents - coalesce(p.cents, 0) + coalesce(w.cents, 0) - q.change_let_go, 0) + case when exists (select from app.payment_back b where b.reference = d.number and b.again and b.settled_at is null) then app.back_owed(d.number) else 0 end)::bigint,$b$);
select pg_temp.patch_fn('app.owed_open()'::regprocedure, 'and app.back_owed(f.reference) = 0 and',
  'and case when exists (select from app.payment_back b where b.reference = f.reference and b.again and b.settled_at is null) then app.back_owed(f.reference) = 0 else true end and');
/* the person behind one line of app.owed_open, without reading the whole list again */
create function app.owed_party(p_ref text) returns uuid language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select coalesce((select q.renter_id from app.rent_request q where q.number = p_ref), (select q.renter_id from app.rent_request q where q.id = app.owed_request(p_ref)),
    (select m.account_id from app.company_invoice i join app.company_member m on m.company_id = i.company_id and m.role = 'owner' where i.number = p_ref order by m.created_at limit 1),
    (select f.party_id from app.payment_request f where f.reference = p_ref and f.kind = 'charge' order by f.created_at desc limit 1),
    (select b.party_id from app.payment_back b where b.reference = p_ref and b.again and b.settled_at is null)) $$;
-- the matcher asks this for every open line: it read the whole list each time
select pg_temp.patch_fn('app._bank_words(text,timestamptz,timestamptz)'::regprocedure, 'from app.owed_open() o join app.account a on a.id = o.party_id where o.ref = p_item)', 'from app.account a where a.id = app.owed_party(p_item))');

-- ---- rights
insert into app.api_allow (name) values ('rental_facts'), ('rental_later'), ('rental_incident');
insert into app.door_allow (call, name) values ('ops_do', 'request_later');
do $$
declare f regprocedure;
begin
  foreach f in array array['app.rental_due(app.rent_request)', 'app.back_by(app.rent_request)', 'app.rental_return_time()', 'app.api_rental_facts(jsonb)', 'app.rental_later(uuid, text, uuid, timestamptz, text)', 'app.api_rental_later(jsonb)', 'app.d_request_later(jsonb)',
    'app.calendar_unread(app.listing)', 'app.instant_now(app.listing)', 'app.extend_at_once(app.rent_request, app.listing)', 'app.extension_to_pay(app.rental_extension)', 'app.extension_pay_by(date)', 'app.owed_party(text)', 'app.extension_transfer(text)', 'app.extension_first_sent(text)', 'app.extension_sent(app.rental_extension)', 'app.extension_open(app.rental_extension)', 'app.agreed_end(app.rent_request)', 'app.bank_may_be_for(text)', 'app.extra_days_kept(app.rent_request, app.rental_extension)', 'app.extensions_unpaid()', 'app.rental_help(app.rent_request, uuid)', 'app.api_rental_incident(jsonb)',
    'app.device_seen(uuid, text, text, boolean)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
update app.schema_marker set version = 279, applied_at = now();
