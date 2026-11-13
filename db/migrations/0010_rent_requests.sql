-- Rent requests (ported from carmacars 0016 request to book, 0090 contact capture; adapted: the request goes to the
-- lister and to the staff queue, the lister answers, no payment until the payments release: an accepted request is
-- confirmed by staff by hand and marked "payment by link"). Two-sided privacy: neither side sees the other's contact.
create sequence app.rent_request_number start 10001;
create table app.rent_request (
  id            uuid primary key default gen_random_uuid(),
  number        text not null unique default 'AJ-' || nextval('app.rent_request_number'),
  listing_id    uuid not null references app.listing (id) on delete restrict,
  renter_id     uuid not null references app.account (id) on delete restrict,
  lister_id     uuid not null references app.account (id) on delete restrict,
  start_date    date not null,
  end_date      date not null,
  days          integer generated always as (end_date - start_date + 1) stored,
  status        text not null default 'new' check (status in ('new', 'needs_info', 'accepted', 'declined', 'confirmed', 'cancelled', 'expired')),
  price_day_cents integer not null check (price_day_cents > 0),
  subtotal_cents  integer not null check (subtotal_cents > 0),
  currency      text not null default 'CAD',
  payment_mode  text check (payment_mode in ('payment_by_link')),
  answer_token_hash text unique,
  answered_at   timestamptz,
  answered_by   text check (answered_by in ('lister', 'staff')),
  assignee_staff_id uuid references app.staff (id) on delete set null,
  waiting_alerted_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (end_date >= start_date)
);
create index rent_request_listing on app.rent_request (listing_id, start_date);
create index rent_request_renter on app.rent_request (renter_id, created_at desc);
create index rent_request_lister on app.rent_request (lister_id, created_at desc);
create index rent_request_placed on app.rent_request (created_at desc, id);
create index rent_request_open on app.rent_request (created_at) where status in ('new', 'needs_info', 'accepted');
create trigger rent_request_touch before update on app.rent_request for each row execute function app.touch_updated();

create table app.rent_request_message (
  id          bigint generated always as identity primary key,
  request_id  uuid not null references app.rent_request (id) on delete cascade,
  from_role   text not null check (from_role in ('renter', 'lister', 'staff', 'system')),
  body        text not null check (length(body) between 1 and 2000),
  staff_only  boolean not null default false,
  at          timestamptz not null default now()
);
create index rent_request_message_request on app.rent_request_message (request_id, at);

create function app.token_hash(p text) returns text language sql immutable as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

-- A renter asks to rent. Returns what the emails need; the answer token is returned once and only its hash is kept.
create function app.rent_request_create(p_listing uuid, p_renter uuid, p_start date, p_end date, p_message text) returns jsonb
language plpgsql security definer set search_path = app as $$
declare l app.listing; r app.account; o app.account; v app.rent_request; v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_days integer;
begin
  select * into l from app.listing where id = p_listing;
  if l.id is null or l.status <> 'published' then raise exception 'This listing is not available right now.' using errcode = 'P0001'; end if;
  select * into r from app.account where id = p_renter;
  if r.id is null then raise exception 'Sign in to send a rent request.' using errcode = 'P0001'; end if;
  if r.suspended_at is not null then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  if l.account_id = p_renter then raise exception 'This is your own listing.' using errcode = 'P0001'; end if;
  if p_start is null or p_end is null then raise exception 'Choose the first and last day.' using errcode = 'P0001'; end if;
  if p_start < (now() at time zone 'America/Toronto')::date then raise exception 'The first day cannot be in the past.' using errcode = 'P0001'; end if;
  if p_end < p_start then raise exception 'The last day must be on or after the first day.' using errcode = 'P0001'; end if;
  v_days := p_end - p_start + 1;
  if v_days < l.min_days then raise exception 'This item rents for at least % days.', l.min_days using errcode = 'P0001'; end if;
  if v_days > app.setting_int('request_max_days') then raise exception 'A request can cover up to % days.', app.setting_int('request_max_days') using errcode = 'P0001'; end if;
  if l.available_from is not null and p_start < l.available_from then raise exception 'This item is available from %.', to_char(l.available_from, 'FMMonth FMDD') using errcode = 'P0001'; end if;
  if exists (select 1 from app.rent_request q where q.listing_id = p_listing and q.renter_id = p_renter and q.status in ('new', 'needs_info', 'accepted', 'confirmed') and daterange(q.start_date, q.end_date, '[]') && daterange(p_start, p_end, '[]')) then
    raise exception 'You already have a request for these days. Open it from your account.' using errcode = 'P0001';
  end if;
  if exists (select 1 from app.rent_request q where q.listing_id = p_listing and q.status = 'confirmed' and daterange(q.start_date, q.end_date, '[]') && daterange(p_start, p_end, '[]')) then
    raise exception 'Those days are already booked. Try other dates.' using errcode = 'P0001';
  end if;
  insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, price_day_cents, subtotal_cents, currency, answer_token_hash)
  values (p_listing, p_renter, l.account_id, p_start, p_end, l.price_day_cents,
          case when l.price_week_cents is not null and v_days >= 7 then (v_days / 7) * l.price_week_cents + (v_days % 7) * l.price_day_cents else v_days * l.price_day_cents end,
          coalesce(app.setting('currency') #>> '{}', 'CAD'), app.token_hash(v_token))
  returning * into v;
  if length(btrim(coalesce(p_message, ''))) > 0 then
    insert into app.rent_request_message (request_id, from_role, body) values (v.id, 'renter', left(app.mask_contact(btrim(p_message)), 2000));
  end if;
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('New rent request ' || v.number, 2, 'request', 'rent_request', 'support', '/staff/requests/' || v.id, 'request:' || v.id);
  perform app.act('request', 'Rent request ' || v.number || ' was sent', '/staff/requests/' || v.id, 'created', 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  select * into o from app.account where id = l.account_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'token', v_token, 'days', v.days, 'subtotal_cents', v.subtotal_cents, 'currency', v.currency,
    'start_date', v.start_date, 'end_date', v.end_date, 'title', l.title, 'slug', l.slug,
    'renter_email', r.email, 'renter_first', app.first_name(r.name), 'lister_email', o.email, 'lister_first', app.first_name(o.name),
    'message', (select body from app.rent_request_message where request_id = v.id order by at limit 1));
end $$;

-- The lister (signed in, or by the link in the email) or staff answer: accept, decline or ask for more.
create function app.rent_request_answer(p_request uuid, p_by text, p_actor uuid, p_action text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v app.rent_request; l app.listing; r app.account; v_note text := nullif(left(app.mask_contact(btrim(coalesce(p_note, ''))), 2000), '');
begin
  select * into v from app.rent_request where id = p_request for update;
  if v.id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if p_by = 'lister' and v.lister_id is distinct from p_actor then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if p_by not in ('lister', 'staff') then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if p_action not in ('accept', 'decline', 'needs_info') then raise exception 'Choose accept, decline or ask a question.' using errcode = 'P0001'; end if;
  if v.status not in ('new', 'needs_info') then raise exception 'This request was already answered.' using errcode = 'P0001'; end if;
  if p_action = 'needs_info' and v_note is null then raise exception 'Write your question for the renter.' using errcode = 'P0001'; end if;
  if p_action = 'accept' and exists (select 1 from app.rent_request q where q.listing_id = v.listing_id and q.id <> v.id and q.status in ('accepted', 'confirmed') and daterange(q.start_date, q.end_date, '[]') && daterange(v.start_date, v.end_date, '[]')) then
    raise exception 'Another request for these days was already accepted.' using errcode = 'P0001';
  end if;
  update app.rent_request set status = case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else 'needs_info' end,
    payment_mode = case when p_action = 'accept' then 'payment_by_link' end, answered_at = now(), answered_by = p_by,
    answer_token_hash = case when p_action = 'needs_info' then answer_token_hash end where id = p_request returning * into v;
  if v_note is not null then insert into app.rent_request_message (request_id, from_role, body) values (v.id, p_by, v_note); end if;
  if p_action = 'decline' then update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
  elsif p_action = 'accept' then update app.todo set title = 'Confirm rent request ' || v.number || ' and send the payment link', priority = 1 where subject = 'request:' || v.id and done_at is null; end if;
  perform app.act('request', 'Rent request ' || v.number || case p_action when 'accept' then ' was accepted' when 'decline' then ' was declined' else ' needs more information' end, '/staff/requests/' || v.id, p_action, 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  select * into l from app.listing where id = v.listing_id; select * into r from app.account where id = v.renter_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'status', v.status, 'title', l.title, 'slug', l.slug, 'renter_email', r.email, 'renter_first', app.first_name(r.name),
    'start_date', v.start_date, 'end_date', v.end_date, 'note', v_note, 'subtotal_cents', v.subtotal_cents, 'currency', v.currency);
end $$;

create function app.rent_request_answer_by_token(p_token text, p_action text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v app.rent_request;
begin
  select * into v from app.rent_request where answer_token_hash = app.token_hash(p_token);
  if v.id is null then raise exception 'This link has expired or was already used. Open the request from your account.' using errcode = 'P0001'; end if;
  return app.rent_request_answer(v.id, 'lister', v.lister_id, p_action, p_note);
end $$;

-- The renter answers a question (back to new) or cancels.
create function app.rent_request_reply(p_request uuid, p_renter uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v app.rent_request; o app.account; l app.listing; v_body text := left(app.mask_contact(btrim(coalesce(p_body, ''))), 2000);
begin
  select * into v from app.rent_request where id = p_request and renter_id = p_renter for update;
  if v.id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if v.status not in ('new', 'needs_info') then raise exception 'This request is closed to new messages.' using errcode = 'P0001'; end if;
  if length(v_body) = 0 then raise exception 'Write your message.' using errcode = 'P0001'; end if;
  insert into app.rent_request_message (request_id, from_role, body) values (v.id, 'renter', v_body);
  update app.rent_request set status = 'new' where id = v.id;
  perform app.live_bump(array['requests']);
  select * into o from app.account where id = v.lister_id; select * into l from app.listing where id = v.listing_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'title', l.title, 'lister_email', o.email, 'lister_first', app.first_name(o.name), 'message', v_body);
end $$;

create function app.rent_request_cancel(p_request uuid, p_renter uuid) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v app.rent_request;
begin
  update app.rent_request set status = 'cancelled', answer_token_hash = null where id = p_request and renter_id = p_renter and status in ('new', 'needs_info', 'accepted') returning * into v;
  if v.id is null then raise exception 'This request can no longer be cancelled here. Contact support.' using errcode = 'P0001'; end if;
  update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
  perform app.act('request', 'Rent request ' || v.number || ' was cancelled by the renter', '/staff/requests/' || v.id, 'cancelled', 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  return jsonb_build_object('id', v.id, 'number', v.number);
end $$;

-- Staff confirm an accepted request by hand until payments arrive.
create function app.rent_request_confirm(p_request uuid) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v app.rent_request; r app.account; l app.listing;
begin
  update app.rent_request set status = 'confirmed' where id = p_request and status = 'accepted' returning * into v;
  if v.id is null then raise exception 'Only an accepted request can be confirmed.' using errcode = 'P0001'; end if;
  update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
  perform app.act('request', 'Rent request ' || v.number || ' was confirmed', '/staff/requests/' || v.id, 'confirmed', 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  select * into r from app.account where id = v.renter_id; select * into l from app.listing where id = v.listing_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'title', l.title, 'renter_email', r.email, 'renter_first', app.first_name(r.name), 'start_date', v.start_date, 'end_date', v.end_date);
end $$;

-- The views both portals read. Neither carries an email address, a phone number or the exact pickup address.
create view app.v_request_for_lister with (security_invoker = true) as
  select q.id, q.number, q.status, q.start_date, q.end_date, q.days, q.subtotal_cents, q.currency, q.payment_mode, q.created_at, q.answered_at,
         q.lister_id, q.listing_id, l.title, l.slug, app.first_name(r.name) as other_first, r.created_at as other_since,
         (r.email_verified_at is not null) as other_verified
  from app.rent_request q join app.listing l on l.id = q.listing_id join app.account r on r.id = q.renter_id;
create view app.v_request_for_renter with (security_invoker = true) as
  select q.id, q.number, q.status, q.start_date, q.end_date, q.days, q.subtotal_cents, q.currency, q.payment_mode, q.created_at, q.answered_at,
         q.renter_id, q.listing_id, l.title, l.slug, app.first_name(o.name) as other_first, o.created_at as other_since,
         (o.email_verified_at is not null) as other_verified, p.name as pickup_area
  from app.rent_request q join app.listing l on l.id = q.listing_id join app.account o on o.id = q.lister_id left join app.place p on p.id = l.place_id;
revoke all on app.v_request_for_lister, app.v_request_for_renter from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['rent_request', 'rent_request_message'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
update app.schema_marker set version = 10, applied_at = now();
