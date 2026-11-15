-- R2, the rest of the rental: the rental terms signed with each rental (YP-15), Book it now for staff, drafts that
-- staff finish later, holds on dates while a renter decides, conflicting dates on the request, cancelling a confirmed
-- rental with the refund tiers, refunds that wait for a second Admin above the Finance limit, card failures and
-- disputes, and the notices: every email also an update in the account, a text as well only when it is urgent, and the
-- morning digest for staff.
-- Reference: ported in shape from carmacars 0154, 0186, 0720 (agreements per booking), 0770, 0810 (book it now), 0148
-- (drafts), 0283, 0284 (placeholders, conflicting dates), 0003, 0241 (cancellation tiers), 0250 (refund limits and
-- approvals), 0230 (one notice per booking moment), 0096 (texts), _digest (staff digests). YP-15 is a new build.

-- Put at the top of any migration that changes a function in place.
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

-- ------------------------------------------------------------------ settings (defaults to confirm, OPEN_QUESTIONS)
insert into app.setting (key, value, label, grp, is_public) values
  ('cancel_full_refund_hours', '48', 'A renter who cancels this many hours or more before the pickup day gets a full refund', 'rentals', true),
  ('cancel_late_refund_percent', '50', 'A renter who cancels later than that gets this percent of the rental price back (the service fee is kept)', 'rentals', true),
  ('hold_dates_hours', '24', 'Hours a staff hold on dates lasts while a renter decides', 'rentals', false),
  ('rental_terms_required', 'true', 'The renter signs the rental terms before paying', 'rentals', false),
  ('texts_urgent_on', 'true', 'Urgent notices also go by text on the shared line (email always goes)', 'notices', false),
  ('texts_urgent_codes', '["renter_booking_cancelled_by_us", "lister_booking_cancelled", "renter_deposit_declined", "renter_payment_failed", "rental_pickup_soon"]', 'Notices that are urgent enough for a text as well', 'notices', false),
  ('digest_hour', '8', 'Hour (Toronto time) the morning digest goes to staff', 'notices', false);

-- ------------------------------------------------------------------ the rental terms (YP-15)
-- The platform's clauses are fixed blocks in one agreement version; the lister's own terms go into one field, under
-- their own heading, followed by the fixed clause that Ajar's terms apply where they differ. The values are copied into
-- the sign request when it is made, so a lister who edits their terms later never changes a signed rental.
insert into app.agreement_version (kind, version, title, body, body_sha256)
select 'rental_terms', 1, 'Ajar rental terms', b, app.sha256_hex(b) from (select $t$# Ajar rental terms

## The rental

- Rental: {{number}}
- Item: {{item}}
- Renter: {{renter_name}}
- Lister: {{lister_first}}
- When: {{when}}
- Paid on Ajar: {{total}}
- Deposit hold: {{deposit}}

## What the renter agrees to

- Use the item with care, for its normal purpose, yourself or with people you supervise.
- Return it on time, clean, and in the condition you got it, with every part and accessory.
- Tell the lister and Ajar at once about any damage, loss or problem.
- You are responsible for loss of the item and for damage beyond normal wear while you have it.
- Pay only on Ajar. Never pay a lister outside Ajar.

## What the lister agrees to

- Hand over the item as the listing describes and shows it, safe and working.
- Keep the pickup and return times you agree, or tell the renter through Ajar in good time.

## The deposit hold

When a deposit hold is shown above, it is placed on the renter's card the morning of pickup. It is a hold, not a charge. It is released after the return, unless Ajar approves a claim for damage, a late return or a loss after hearing both sides.

## Cancellations

- Cancelled by the renter {{cancel_hours}} hours or more before the pickup day: a full refund.
- Cancelled by the renter later than that: a refund of {{late_refund}} percent of the rental price. The service fee is kept.
- After pickup: no refund for the time left.
- Cancelled by the lister or by Ajar: a full refund.

## The lister's own terms

{{lister_terms}}

## Which terms apply

The lister's terms add to these terms. Where they say something different, these terms and the Ajar terms of use apply. Disagreements are handled as the Ajar terms of use describe.$t$ as b) x;

alter table app.rent_request
  add column sign_request_id uuid references app.sign_request (id),
  add column signed_at timestamptz,
  add column booked_by uuid references app.staff (id),
  add column book_now_reason text check (book_now_reason is null or length(book_now_reason) <= 500),
  add column cancelled_at timestamptz,
  add column cancelled_by text check (cancelled_by is null or cancelled_by in ('renter', 'lister', 'staff')),
  add column cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 1000),
  add column pay_failed_noticed_at timestamptz,
  add column renter_chased_at timestamptz;
create index rent_request_sign_request on app.rent_request (sign_request_id);
create index rent_request_booked_by on app.rent_request (booked_by);

-- The values printed into the terms of one rental. The lister's text loses any heading marks, so it can never pass
-- itself off as one of the platform's clauses.
create function app.rental_terms_fields(q app.rent_request) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('number', q.number, 'item', l.title, 'renter_name', r.name, 'lister_first', app.first_name(o.name),
    'when', case when q.start_at is not null then to_char(q.start_at at time zone 'America/Toronto', 'FMDay, FMMonth FMDD, YYYY "from" FMHH12:MI a.m.') || ', ' || trim(to_char(q.hours, 'FM990.##')) || ' hours'
                 else to_char(q.start_date, 'FMDay, FMMonth FMDD, YYYY') || ' to ' || to_char(q.end_date, 'FMDay, FMMonth FMDD, YYYY') end
             || case when q.units > 1 then ', ' || q.units || ' items' else '' end,
    'total', '$' || trim(to_char(coalesce(q.total_cents, q.subtotal_cents) / 100.0, 'FM999999990.00')) || ' ' || q.currency,
    'deposit', case when q.deposit_cents > 0 then '$' || trim(to_char(q.deposit_cents / 100.0, 'FM999999990.00')) || ' ' || q.currency else 'None for this item' end,
    'cancel_hours', app.setting_int('cancel_full_refund_hours')::text, 'late_refund', app.setting_int('cancel_late_refund_percent')::text,
    'lister_terms', coalesce(nullif(btrim(regexp_replace(app.mask_contact(l.terms), '^[ \t]*[#*-]+[ \t]*', '', 'gn')), ''), 'The lister has added no terms of their own.'))
  from app.listing l, app.account r, app.account o where l.id = q.listing_id and r.id = q.renter_id and o.id = q.lister_id $$;
-- What the server needs to make the sign request for a rental: refused unless the rental waits for payment.
create function app.api_terms_begin(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v app.rent_request; r app.account;
begin
  select q.* into v from app.rent_request q join app.payment_request f on f.reference = q.number where f.token_sha256 = p ->> 'token_sha256' and f.status = 'open';
  if v.id is null then raise exception 'This payment link is no longer open. Start again from your rental.' using errcode = 'P0001'; end if;
  if v.status <> 'accepted' then raise exception 'This rental cannot be signed right now.' using errcode = 'P0001'; end if;
  select * into r from app.account where id = v.renter_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'subject', 'rental:' || v.number, 'party_id', r.id, 'signer_name', r.name, 'signer_email', r.email, 'fields', app.rental_terms_fields(v),
    'signed', v.signed_at is not null);
end $$;
-- A signed rental terms request marks its rental signed (the terms are kept with the sign request).
create function app.rental_terms_signed() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.status = 'signed' and old.status is distinct from 'signed' and new.subject like 'rental:%' then
    update app.rent_request set signed_at = coalesce(signed_at, now()), sign_request_id = new.id where number = substr(new.subject, 8) and signed_at is null;
  end if;
  return new;
end $$;
create trigger sign_request_rental after update of status on app.sign_request for each row execute function app.rental_terms_signed();
-- The signed copy of a rental's terms: the renter, the lister and staff may download it. Nobody else learns it exists.
create function app.api_document_access(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select jsonb_build_object('ok', true, 'key', d.storage_key, 'content_type', d.content_type, 'filename', coalesce(d.filename, 'ajar-rental-terms.pdf'))
    from app.document d join app.sign_request s on s.document_id = d.id join app.rent_request q on q.sign_request_id = s.id
   where d.id = app.uuid_of(p, 'id') and (app.uuid_of(p, 'account_id') in (q.renter_id, q.lister_id) or coalesce((p ->> 'staff')::boolean, false))), jsonb_build_object('ok', false)) $$;
-- Signed copies filed since the last tick: the renter and the lister are told, once.
alter table app.sign_request add column copy_noticed_at timestamptz;
create function app.api_signed_notices(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.sign_request s set copy_noticed_at = now() where s.document_id is not null and s.copy_noticed_at is null and s.subject like 'rental:%' returning s.id, s.document_id, s.subject)
  select jsonb_build_object('notices', coalesce((select jsonb_agg(jsonb_build_object('code', 'renter_agreement_signed', 'to', jsonb_build_array(a.email, o.email),
      'data', jsonb_build_object('title', l.title, 'id', q.id, 'number', q.number, 'document_id', u.document_id)))
    from u join app.rent_request q on q.number = substr(u.subject, 8) join app.account a on a.id = q.renter_id join app.account o on o.id = q.lister_id join app.listing l on l.id = q.listing_id), '[]'::jsonb)) $$;

-- The card frame is shown only after the terms are signed; the test card refuses too (the server asks this).
create function app.api_pay_ready(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('signed', q.signed_at is not null or not app.setting_bool('rental_terms_required'), 'document_id', (select document_id from app.sign_request where id = q.sign_request_id))
    from app.payment_request f join app.rent_request q on q.number = f.reference where f.token_sha256 = p ->> 'token_sha256' $$;
-- A rental paid without signed terms (paid outside the page, by an old link): it is booked, and Support asks for the signature.
select pg_temp.patch_fn('app.rental_paid()'::regprocedure,
  $o$      update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;$o$,
  $n$      update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
      if v.signed_at is null and app.setting_bool('rental_terms_required') then
        insert into app.todo (title, priority, source, kind, role, url, subject) values ('Rental ' || v.number || ' is paid but the terms are not signed: ask the renter to sign', 1, 'request', 'terms_unsigned', 'support', '/staff/requests/' || v.id, 'terms:' || v.id)
          on conflict (subject) where done_at is null do nothing;
      end if;$n$);

-- ------------------------------------------------------------------ Book it now (staff create a rental for a renter)
-- Admin and Support book a listing for a renter who asked by phone or chat: the rental is made as the renter's own
-- request, then accepted at once with the reason kept. The renter gets the sign-and-pay email; nothing is booked until
-- they pay. Marketing cannot (your default, confirm).
create function app.d_book_now(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.account; v jsonb; q app.rent_request; l app.listing; o app.account; v_reason text := nullif(btrim(left(coalesce(p ->> 'reason', ''), 500)), ''); v_price integer;
begin
  perform app.need_role('admin', 'support');
  select * into r from app.account where email = lower(btrim(coalesce(p ->> 'renter_email', '')));
  if r.id is null then raise exception 'No account uses that email. Ask the renter to create an account first, then book again.' using errcode = 'P0001'; end if;
  if v_reason is null or length(v_reason) < 3 then raise exception 'Write why you are booking for the renter.' using errcode = 'P0001'; end if;
  if nullif(p ->> 'price', '') is not null then v_price := round((p ->> 'price')::numeric * 100)::integer; end if;
  v := app.rental_create(jsonb_build_object('slug', p ->> 'slug', 'account_id', r.id, 'start', p ->> 'start', 'end', p ->> 'end', 'units', p ->> 'units', 'start_time', p ->> 'start_time', 'hours', p ->> 'hours', 'message', p ->> 'message'));
  select * into q from app.rent_request where id = (v ->> 'id')::uuid;
  select * into l from app.listing where id = q.listing_id;
  if v_price is not null then
    if v_price < 100 or v_price > 50000000 then raise exception 'Enter a price for the whole rental of at least 1 dollar.' using errcode = 'P0001'; end if;
    perform app.rental_price_set(q.id, app.quote(l, q.start_date, q.end_date, q.units, q.hours, v_price));
  end if;
  update app.rent_request set status = 'accepted', instant = false, answered_at = now(), answered_by = 'staff', answer_token_hash = null, payment_mode = 'payment_by_link', booked_by = app.me(), book_now_reason = v_reason
   where id = q.id returning * into q;
  update app.todo set title = 'Rental ' || q.number || ' was booked for the renter: waiting for the renter to sign and pay', priority = 2 where subject = 'request:' || q.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'rental.book_now', q.id::text, jsonb_build_object('number', q.number, 'reason', v_reason, 'price_cents', v_price));
  perform app.act('request', 'Rental ' || q.number || ' was booked for the renter by the team', '/staff/requests/' || q.id, 'booked', 'rent_request', q.id::text);
  select * into o from app.account where id = q.lister_id;
  return jsonb_build_object('id', q.id, 'number', q.number, 'title', l.title, 'slug', l.slug, 'start_date', q.start_date, 'end_date', q.end_date, 'start_at', q.start_at, 'hours', q.hours, 'units', q.units,
    'subtotal_cents', q.subtotal_cents, 'total_cents', q.total_cents, 'renter_fee_cents', q.renter_fee_cents, 'tax_cents', q.tax_cents, 'deposit_cents', q.deposit_cents, 'currency', q.currency,
    'lister_earnings_cents', q.lister_earnings_cents, 'renter_email', r.email, 'renter_first', app.first_name(r.name), 'lister_email', o.email, 'lister_first', app.first_name(o.name), 'low_units', app.low_units_check(l.id));
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Enter the price in dollars, for example 45.00.' using errcode = 'P0001';
end $$;
-- The listings staff can book: search by title, published only, with the lister's first name.
create function app.d_book_search(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', l.slug, 'title', l.title, 'lister', app.first_name(a.name), 'price_day_cents', l.price_day_cents, 'rent_mode', l.rent_mode, 'units', l.units) order by l.published_at desc), '[]'::jsonb)
    from (select * from app.listing l where l.status = 'published' and (coalesce(p ->> 'q', '') = '' or l.title ilike '%' || replace(replace(left(p ->> 'q', 60), '%', ''), '_', '') || '%') order by l.published_at desc limit 20) l
    join app.account a on a.id = l.account_id $$;

-- ------------------------------------------------------------------ drafts staff finish later
create table app.staff_draft (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references app.staff (id) on delete cascade,
  kind       text not null check (kind in ('book_now')),
  title      text not null default '' check (length(title) <= 120),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and length(data::text) <= 8000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at  timestamptz
);
create index staff_draft_staff on app.staff_draft (staff_id, updated_at desc) where closed_at is null;
create function app.d_drafts(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'title', title, 'data', data, 'updated_at', updated_at) order by updated_at desc), '[]'::jsonb)
    from app.staff_draft where staff_id = app.me() and closed_at is null and (p ->> 'kind' is null or kind = p ->> 'kind') $$;
create function app.d_draft_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := app.uuid_of(p, 'id'); v_data jsonb := coalesce(p -> 'data', '{}'::jsonb) - 'id';
begin
  if (select count(*) from app.staff_draft where staff_id = app.me() and closed_at is null) >= 50 and v_id is null then raise exception 'You have 50 drafts open. Finish or close one first.' using errcode = 'P0001'; end if;
  if v_id is not null then
    update app.staff_draft set data = v_data, title = left(coalesce(p ->> 'title', title), 120), updated_at = now() where id = v_id and staff_id = app.me() and closed_at is null returning id into v_id;
    if v_id is null then raise exception 'That draft was not found.' using errcode = 'P0001'; end if;
  else
    insert into app.staff_draft (staff_id, kind, title, data) values (app.me(), coalesce(p ->> 'kind', 'book_now'), left(coalesce(p ->> 'title', ''), 120), v_data) returning id into v_id;
  end if;
  return jsonb_build_object('id', v_id);
end $$;
create function app.d_draft_close(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.staff_draft set closed_at = now() where id = app.uuid_of(p, 'id') and staff_id = app.me() and closed_at is null returning 1)
  select jsonb_build_object('ok', exists (select 1 from u)) $$;

-- ------------------------------------------------------------------ holds on dates (placeholders) and conflicting dates
alter table app.listing_block add column staff_id uuid references app.staff (id) on delete set null, add column expires_at timestamptz;
create index listing_block_staff on app.listing_block (staff_id);
create index listing_block_expiring on app.listing_block (expires_at) where expires_at is not null;
create function app.d_hold_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v_start date := (p ->> 'start')::date; v_end date := coalesce(nullif(p ->> 'end', '')::date, (p ->> 'start')::date); v_units integer := greatest(coalesce(nullif(p ->> 'units', '')::integer, 1), 1); v_id uuid;
  v_until timestamptz := now() + make_interval(hours => coalesce(app.setting_int('hold_dates_hours'), 24));
begin
  perform app.need_role('admin', 'support', 'marketing');
  if coalesce((p ->> 'remove')::boolean, false) then
    delete from app.listing_block where id = app.uuid_of(p, 'id') and staff_id is not null returning id into v_id;
    if v_id is null then raise exception 'That hold was not found.' using errcode = 'P0001'; end if;
    return jsonb_build_object('ok', true);
  end if;
  select * into l from app.listing where slug = p ->> 'slug' and status = 'published' for update;
  if l.id is null then raise exception 'That listing was not found or is not live.' using errcode = 'P0001'; end if;
  if v_start is null or v_end < v_start or v_start < (now() at time zone 'America/Toronto')::date then raise exception 'Choose days from today on, the last day on or after the first.' using errcode = 'P0001'; end if;
  if app.units_free(l, v_start, v_end) < v_units then raise exception 'Those days are not free.' using errcode = 'P0001'; end if;
  insert into app.listing_block (listing_id, start_date, end_date, units, note, staff_id, expires_at)
    values (l.id, v_start, v_end, v_units, left('Held by the Ajar team: ' || coalesce(nullif(btrim(p ->> 'note'), ''), 'a renter is deciding'), 200), app.me(), v_until) returning id into v_id;
  perform app.act('listing', 'Days on ' || l.title || ' are held until ' || to_char(v_until at time zone 'America/Toronto', 'FMMonth FMDD FMHH12:MI a.m.'), '/staff/book', 'held', 'listing', l.id::text);
  return jsonb_build_object('id', v_id, 'until', v_until);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then raise exception 'Choose the days to hold.' using errcode = 'P0001';
end $$;
create function app.d_holds(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'title', l.title, 'slug', l.slug, 'start_date', b.start_date, 'end_date', b.end_date, 'units', b.units, 'note', b.note, 'expires_at', b.expires_at,
      'by', (select name from app.staff where id = b.staff_id)) order by b.expires_at), '[]'::jsonb)
    from app.listing_block b join app.listing l on l.id = b.listing_id where b.staff_id is not null and b.expires_at > now() $$;
-- ------------------------------------------------------------------ refunds: the Finance limit and a second Admin
-- Every card refund is a row here first. Finance or an Admin asks; within the Finance limit it is approved at once;
-- above it, it waits for an Admin other than the person who asked. Refunds the cancellation rules give are approved
-- by the rules (no person asked). The minute tick sends approved ones to the payment provider.
create table app.refund_ask (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references app.rent_request (id) on delete cascade,
  payment_id   uuid not null references app.payment (id),
  amount_cents integer not null check (amount_cents > 0),
  reason       text not null check (length(reason) between 3 and 500),
  asked_by     uuid references app.staff (id),
  status       text not null check (status in ('waiting', 'approved', 'sending', 'done', 'declined', 'failed')),
  decided_by   uuid references app.staff (id),
  decided_at   timestamptz,
  refund_id    text,
  error        text,
  noticed_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index refund_ask_request on app.refund_ask (request_id, created_at desc);
create index refund_ask_payment on app.refund_ask (payment_id);
create index refund_ask_asked_by on app.refund_ask (asked_by);
create index refund_ask_decided_by on app.refund_ask (decided_by);
create index refund_ask_open on app.refund_ask (created_at) where status in ('waiting', 'approved', 'sending');
update app.setting set label = 'Finance may refund up to this amount (cents); above it a second Admin approves' where key = 'refund_admin_above_cents';
create function app.refund_left(p_payment uuid) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select greatest(y.captured_cents - y.refunded_cents - coalesce((select sum(amount_cents) from app.refund_ask where payment_id = y.id and status in ('waiting', 'approved', 'sending')), 0), 0)::bigint
    from app.payment y where y.id = p_payment $$;
create function app.refund_add(p_request uuid, p_cents bigint, p_reason text, p_asker uuid) returns app.refund_ask
language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; y app.payment; a app.refund_ask; v_limit bigint := coalesce(app.setting_int('refund_admin_above_cents'), 0); v_ok boolean;
begin
  select * into q from app.rent_request where id = p_request;
  select * into y from app.payment where id = q.payment_id and kind = 'charge' and status = 'succeeded' for update;
  if y.id is null then raise exception 'This rental has no card payment to refund. Give money paid another way back by hand.' using errcode = 'P0001'; end if;
  if p_cents is null or p_cents <= 0 then raise exception 'Enter the amount to refund.' using errcode = 'P0001'; end if;
  if p_cents > app.refund_left(y.id) then raise exception 'Refund up to $%.', trim(to_char(app.refund_left(y.id) / 100.0, 'FM999999990.00')) using errcode = 'P0001'; end if;
  v_ok := p_asker is null or p_cents <= v_limit;
  insert into app.refund_ask (request_id, payment_id, amount_cents, reason, asked_by, status, decided_by, decided_at)
    values (q.id, y.id, p_cents, left(btrim(p_reason), 500), p_asker, case when v_ok then 'approved' else 'waiting' end, case when v_ok then p_asker end, case when v_ok then now() end)
    returning * into a;
  if not v_ok then
    insert into app.alert (staff_id, code, tier, title, body, url, grp)
      select s.id, 'refund_approval', 'urgent', 'A refund of $' || trim(to_char(p_cents / 100.0, 'FM999999990.00')) || ' on ' || q.number || ' waits for approval', a.reason, '/staff/approvals', 'money'
        from app.staff s where s.active and (s.role = 'admin' or s.owner) and s.id is distinct from p_asker;
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Approve or decline a refund of $' || trim(to_char(p_cents / 100.0, 'FM999999990.00')) || ' on ' || q.number, 1, 'payment', 'refund_approval', 'admin', '/staff/approvals', 'refund:' || a.id)
      on conflict (subject) where done_at is null do nothing;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (coalesce(p_asker::text, 'rules'), 'refund.ask', a.id::text, jsonb_build_object('number', q.number, 'amount_cents', p_cents, 'status', a.status));
  perform app.live_bump(array['requests', 'approvals']);
  return a;
end $$;
create function app.d_refund_ask(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.refund_ask; v_cents bigint := round((p ->> 'amount')::numeric * 100)::bigint;
begin
  perform app.need_role('admin', 'finance');
  if length(btrim(coalesce(p ->> 'reason', ''))) < 3 then raise exception 'Write why this refund is made.' using errcode = 'P0001'; end if;
  a := app.refund_add(app.uuid_of(p, 'id'), v_cents, p ->> 'reason', app.me());
  return jsonb_build_object('id', a.id, 'status', a.status, 'staff', case when a.status = 'waiting' then (select coalesce(jsonb_agg(email), '[]'::jsonb) from app.staff where active and (role = 'admin' or owner) and id <> app.me()) end,
    'amount_cents', a.amount_cents, 'number', (select number from app.rent_request where id = a.request_id), 'reason', a.reason);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Enter the amount to refund, in dollars.' using errcode = 'P0001';
end $$;
create function app.d_refund_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.refund_ask; v_approve boolean := coalesce((p ->> 'approve')::boolean, false);
begin
  perform app.need_role('admin');
  select * into a from app.refund_ask where id = app.uuid_of(p, 'id') for update;
  if a.id is null or a.status <> 'waiting' then raise exception 'That refund is not waiting for a decision.' using errcode = 'P0001'; end if;
  if a.asked_by = app.me() then raise exception 'You asked for this refund, so another Admin approves it.' using errcode = '42501'; end if;
  if v_approve and a.amount_cents > app.refund_left(a.payment_id) + a.amount_cents then raise exception 'Less is left to refund on this payment now. Decline it and ask again.' using errcode = 'P0001'; end if;
  update app.refund_ask set status = case when v_approve then 'approved' else 'declined' end, decided_by = app.me(), decided_at = now() where id = a.id returning * into a;
  update app.todo set done_at = now() where subject = 'refund:' || a.id and done_at is null;
  update app.alert set read_at = now() where code = 'refund_approval' and read_at is null and url = '/staff/approvals' and not exists (select 1 from app.refund_ask where status = 'waiting');
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, case when v_approve then 'refund.approve' else 'refund.decline' end, a.id::text, jsonb_build_object('amount_cents', a.amount_cents));
  perform app.live_bump(array['requests', 'approvals']);
  return jsonb_build_object('id', a.id, 'status', a.status);
end $$;
create function app.d_approvals(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance');
  return jsonb_build_object('refunds', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'number', q.number, 'request_id', q.id, 'amount_cents', a.amount_cents, 'reason', a.reason, 'asked_by', s.name, 'mine', a.asked_by = app.me(), 'created_at', a.created_at) order by a.created_at), '[]'::jsonb)
      from app.refund_ask a join app.rent_request q on q.id = a.request_id left join app.staff s on s.id = a.asked_by where a.status = 'waiting'),
    'recent', (select coalesce(jsonb_agg(x order by x ->> 'decided_at' desc), '[]'::jsonb) from (select jsonb_build_object('id', a.id, 'number', q.number, 'amount_cents', a.amount_cents, 'status', a.status, 'asked_by', coalesce(s.name, 'Cancellation rules'),
        'decided_by', (select name from app.staff where id = a.decided_by), 'decided_at', a.decided_at) x
      from app.refund_ask a join app.rent_request q on q.id = a.request_id left join app.staff s on s.id = a.asked_by where a.status <> 'waiting' order by a.created_at desc limit 30) r),
    'limit_cents', app.setting_int('refund_admin_above_cents'), 'admin', app.role_in('admin'));
end $$;
-- The tick: approved refunds to send (claimed), and what the provider answered.
create function app.api_refunds_due(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with c as (update app.refund_ask a set status = 'sending' where a.id in (select id from app.refund_ask where status = 'approved' order by created_at limit 20 for update skip locked) returning a.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'amount_cents', c.amount_cents, 'intent_id', y.intent_id, 'charge_id', y.charge_id, 'reference', y.reference, 'key', 'refund:' || c.id)), '[]'::jsonb)
    from c join app.payment y on y.id = c.payment_id $$;
create function app.api_refund_result(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.refund_ask; q app.rent_request; r app.account; l app.listing;
begin
  update app.refund_ask set status = case when coalesce((p ->> 'ok')::boolean, false) then 'done' when coalesce((p ->> 'retry')::boolean, false) then 'approved' else 'failed' end,
      refund_id = coalesce(p ->> 'refund_id', refund_id), error = left(p ->> 'error', 300)
    where id = app.uuid_of(p, 'id') and status = 'sending' returning * into a;
  if a.id is null then return jsonb_build_object('ok', false); end if;
  select * into q from app.rent_request where id = a.request_id; select * into r from app.account where id = q.renter_id; select * into l from app.listing where id = q.listing_id;
  if a.status = 'failed' then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('A refund on ' || q.number || ' failed at the payment provider', 1, 'payment', 'refund_failed', 'finance', '/staff/requests/' || q.id, 'refund:' || a.id)
      on conflict (subject) where done_at is null do nothing;
    return jsonb_build_object('ok', true);
  end if;
  if a.status <> 'done' then return jsonb_build_object('ok', true); end if;
  update app.refund_ask set noticed_at = now() where id = a.id;
  return jsonb_build_object('ok', true, 'notice', jsonb_build_object('code', 'renter_refund_issued', 'to', jsonb_build_array(r.email),
    'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'id', q.id, 'number', q.number, 'amount_cents', a.amount_cents, 'currency', q.currency)));
end $$;
-- The old direct refund is replaced by the ask above.
delete from app.door_allow where call = 'staff_do' and name = 'refund_begin';
drop function app.d_refund_begin(jsonb);

-- More of one request for its staff page: other live rentals on the same item and days (conflicting dates), the terms,
-- the signed copy, refunds asked and any holds on the item.
create function app.d_request_more(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'conflicts', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'number', x.number, 'status', x.status, 'start_date', x.start_date, 'end_date', x.end_date, 'units', x.units) order by x.start_date), '[]'::jsonb)
      from app.rent_request x where x.listing_id = q.listing_id and x.id <> q.id and x.status in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active')
       and daterange(x.start_date, x.end_date, '[]') && daterange(q.start_date, q.end_date, '[]')),
    'units', (select units from app.listing where id = q.listing_id),
    'free', app.units_free((select l from app.listing l where l.id = q.listing_id), q.start_date, q.end_date, q.start_at, q.end_at, q.id),
    'signed_at', q.signed_at, 'document_id', (select document_id from app.sign_request where id = q.sign_request_id),
    'booked_by', (select name from app.staff where id = q.booked_by), 'book_now_reason', q.book_now_reason,
    'cancelled_at', q.cancelled_at, 'cancelled_by', q.cancelled_by, 'cancel_reason', q.cancel_reason, 'paid_cents', app.kept_cents(q),
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'amount_cents', a.amount_cents, 'reason', a.reason, 'status', a.status, 'asked_by', coalesce((select name from app.staff where id = a.asked_by), 'Cancellation rules'),
        'decided_by', (select name from app.staff where id = a.decided_by), 'error', a.error, 'created_at', a.created_at) order by a.created_at desc), '[]'::jsonb) from app.refund_ask a where a.request_id = q.id),
    'card_payment_id', (select y.id from app.payment y where y.id = q.payment_id and y.kind = 'charge' and y.status = 'succeeded'),
    'refund_left_cents', (select app.refund_left(q.payment_id)))
  from app.rent_request q where q.id = app.uuid_of(p, 'id') $$;


-- ------------------------------------------------------------------ cancelling a confirmed rental
-- Who and when decide the refund (settings, OPEN_QUESTIONS defaults): the renter early, all of it; the renter late, a
-- share of the rental price (the service fee is kept); the lister or Ajar, all of it; staff may set the amount. What
-- the renter does not get back is what the lister earns, less the commission, and it can be withdrawn at once.
create function app.rental_cancel(p_request uuid, p_by text, p_actor uuid, p_reason text, p_refund_cents bigint default null) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; r app.account; o app.account; l app.listing; v_paid bigint; v_refund bigint; v_hours numeric; v_kept_sub bigint; v_com bigint; a app.refund_ask; v_reason text := nullif(btrim(left(coalesce(p_reason, ''), 1000)), '');
  v_pickup timestamptz;
begin
  select * into q from app.rent_request where id = p_request for update;
  if q.id is null or (p_by = 'renter' and q.renter_id is distinct from p_actor) or (p_by = 'lister' and q.lister_id is distinct from p_actor) then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if q.status <> 'confirmed' and not (p_by = 'staff' and q.status = 'active') then
    raise exception '%', case when q.status = 'active' then 'The item is out. Contact the Ajar team about ending this rental early.' else 'Only a confirmed rental is cancelled here.' end using errcode = 'P0001';
  end if;
  if p_by in ('lister', 'staff') and v_reason is null then raise exception 'Write why the rental is cancelled. The renter reads it.' using errcode = 'P0001'; end if;
  v_pickup := coalesce(q.start_at, q.start_date::timestamp at time zone 'America/Toronto');
  v_hours := extract(epoch from v_pickup - now()) / 3600.0;
  v_paid := case when q.payment_mode = 'card' then coalesce(app.refund_left(q.payment_id), 0) else app.kept_cents(q) end;
  v_refund := case when p_by = 'staff' and p_refund_cents is not null then p_refund_cents
                   when p_by = 'renter' and v_hours < coalesce(app.setting_int('cancel_full_refund_hours'), 48) then least(round(q.subtotal_cents * coalesce(app.setting_int('cancel_late_refund_percent'), 50) / 100.0)::bigint, v_paid)
                   else v_paid end;
  if v_refund < 0 or v_refund > v_paid then raise exception 'Refund up to $%.', trim(to_char(v_paid / 100.0, 'FM999999990.00')) using errcode = 'P0001'; end if;
  -- the lister earns what the renter keeps paying of the rental price, less the commission
  v_kept_sub := case when p_by = 'lister' then 0 else greatest(least(q.subtotal_cents::bigint, v_paid - v_refund - (q.renter_fee_cents + q.tax_cents)), 0) end;
  if p_by = 'renter' and v_refund < v_paid then v_kept_sub := greatest(q.subtotal_cents - v_refund, 0); end if;
  v_com := round(v_kept_sub * coalesce(q.commission_bps, 0) / 10000.0);
  update app.rent_request set status = 'cancelled', cancelled_at = now(), cancelled_by = p_by, cancel_reason = v_reason, answer_token_hash = null,
    commission_cents = v_com, lister_earnings_cents = v_kept_sub - v_com, closed_at = case when v_kept_sub - v_com > 0 then now() end where id = q.id returning * into q;
  if v_refund > 0 and q.payment_mode = 'card' then
    a := app.refund_add(q.id, v_refund, case p_by when 'renter' then 'Cancelled by the renter' when 'lister' then 'Cancelled by the lister' else 'Cancelled by Ajar: ' || v_reason end, case when p_by = 'staff' then p_actor end);
  elsif v_refund > 0 then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Give $' || trim(to_char(v_refund / 100.0, 'FM999999990.00')) || ' back by hand for cancelled rental ' || q.number, 1, 'payment', 'refund_by_hand', 'finance', '/staff/requests/' || q.id, 'refund_hand:' || q.id)
      on conflict (subject) where done_at is null do nothing;
  end if;
  update app.todo set done_at = now() where subject in ('request:' || q.id, 'terms:' || q.id) and done_at is null;
  insert into app.todo (title, priority, source, kind, role, url, subject)
    select 'Rental ' || q.number || ' was cancelled by the ' || p_by || ': check the refund and help the renter find another item', case when p_by = 'lister' then 1 else 2 end, 'request', 'cancelled', 'support', '/staff/requests/' || q.id, 'cancelled:' || q.id
     where p_by <> 'staff' on conflict (subject) where done_at is null do nothing;
  perform app.act('request', 'Rental ' || q.number || ' was cancelled by the ' || case p_by when 'staff' then 'Ajar team' else p_by end, '/staff/requests/' || q.id, 'cancelled', 'rent_request', q.id::text);
  perform app.live_bump(array['requests']);
  select * into r from app.account where id = q.renter_id; select * into o from app.account where id = q.lister_id; select * into l from app.listing where id = q.listing_id;
  return jsonb_build_object('id', q.id, 'number', q.number, 'title', l.title, 'slug', l.slug, 'start_date', q.start_date, 'end_date', q.end_date, 'by', p_by, 'reason', v_reason, 'currency', q.currency,
    'refund_cents', v_refund, 'refund_waiting', a.status = 'waiting', 'lister_earnings_cents', q.lister_earnings_cents, 'soon', v_hours < 48,
    'renter_email', r.email, 'renter_first', app.first_name(r.name), 'lister_email', o.email, 'lister_first', app.first_name(o.name), 'staff', app.staff_emails('admin', 'support'));
end $$;
create function app.api_rental_cancel(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request;
begin
  select * into v from app.rent_request where id = app.uuid_of(p, 'id');
  if v.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  return app.rental_cancel(v.id, case when v.lister_id = app.uuid_of(p, 'account_id') then 'lister' else 'renter' end, app.uuid_of(p, 'account_id'), p ->> 'reason');
end $$;
-- What the renter would get back if they cancelled now (shown before they confirm).
create function app.api_cancel_quote(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('paid_cents', v.paid, 'refund_cents', case when v.h >= coalesce(app.setting_int('cancel_full_refund_hours'), 48) then v.paid else least(round(q.subtotal_cents * coalesce(app.setting_int('cancel_late_refund_percent'), 50) / 100.0)::bigint, v.paid) end,
      'full', v.h >= coalesce(app.setting_int('cancel_full_refund_hours'), 48), 'hours', app.setting_int('cancel_full_refund_hours'), 'percent', app.setting_int('cancel_late_refund_percent'))
    from app.rent_request q, lateral (select extract(epoch from coalesce(q.start_at, q.start_date::timestamp at time zone 'America/Toronto') - now()) / 3600.0 as h,
      case when q.payment_mode = 'card' then coalesce(app.refund_left(q.payment_id), 0) else app.kept_cents(q) end as paid) v
   where q.id = app.uuid_of(p, 'id') and q.renter_id = app.uuid_of(p, 'account_id') and q.status = 'confirmed' $$;
create function app.d_rental_cancel(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'support', 'trust_safety', 'finance');
  return app.rental_cancel(app.uuid_of(p, 'id'), 'staff', app.me(), p ->> 'reason', case when nullif(p ->> 'refund', '') is null then null else round((p ->> 'refund')::numeric * 100)::bigint end);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Enter the refund in dollars, or leave it empty for a full refund.' using errcode = 'P0001';
end $$;
-- The lister's balance counts what a cancelled rental still earns (available at once).
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$filter (where q.status = 'closed' and q.payout_id is null)$o$, $n$filter (where q.status in ('closed', 'cancelled') and q.payout_id is null)$n$);
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$when q.status = 'closed' then 'available'$o$, $n$when q.status in ('closed', 'cancelled') then 'available'$n$);
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$and q.status in ('confirmed', 'active', 'returned', 'closed') $o$, $n$and (q.status in ('confirmed', 'active', 'returned', 'closed') or (q.status = 'cancelled' and coalesce(q.lister_earnings_cents, 0) > 0)) $n$);
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, $o$status = 'closed' and payment_id is not null and payout_id is null$o$, $n$status in ('closed', 'cancelled') and payment_id is not null and payout_id is null$n$);
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$where q.status = 'closed' and q.payment_id is not null and q.payout_id is null and coalesce(q.lister_earnings_cents, 0) > 0 group by q.lister_id$o$,
  $n$where q.status in ('closed', 'cancelled') and q.payment_id is not null and q.payout_id is null and coalesce(q.lister_earnings_cents, 0) > 0 group by q.lister_id$n$);
select pg_temp.patch_fn('app.d_money(jsonb)'::regprocedure, $o$from app.rent_request where status = 'closed' and payment_id is not null and payout_id is null)$o$, $n$from app.rent_request where status in ('closed', 'cancelled') and payment_id is not null and payout_id is null)$n$);
-- The renter is reminded once when an accepted rental waits for payment past the pay window (staff were already told).
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure,
  $o$      from app.staff s where s.active and s.role in ('admin', 'support');
  end loop;$o$,
  $n$      from app.staff s where s.active and s.role in ('admin', 'support');
  end loop;
  for r in update app.rent_request q set renter_chased_at = now() where q.status = 'accepted' and q.paid_at is null and q.renter_chased_at is null
           and q.answered_at < now() - make_interval(hours => coalesce(app.setting_int('pay_link_hours'), 72)) returning q.* loop
    v_notices := v_notices || (select jsonb_build_array(jsonb_build_object('code', 'renter_balance_overdue', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number,
      'start_date', r.start_date, 'end_date', r.end_date, 'total_cents', r.total_cents, 'currency', r.currency))) from app.account a, app.listing l where a.id = r.renter_id and l.id = r.listing_id);
  end loop;
  -- a card that was declined on the pay page: the renter and Support hear once per failed try
  for r in select q.*, y.id as pay_id, y.error as pay_error from app.rent_request q join lateral (select * from app.payment x where x.reference = q.number and x.kind = 'charge' order by x.created_at desc limit 1) y on true
           where q.status = 'accepted' and y.status = 'failed' and (q.pay_failed_noticed_at is null or q.pay_failed_noticed_at < y.updated_at) loop
    update app.rent_request set pay_failed_noticed_at = now() where id = r.id;
    v_notices := v_notices || (select jsonb_build_array(
      jsonb_build_object('code', 'renter_payment_failed', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number, 'total_cents', r.total_cents, 'currency', r.currency)),
      jsonb_build_object('code', 'staff_payment_failed', 'to', app.staff_emails('admin', 'support'), 'data', jsonb_build_object('title', l.title, 'id', r.id, 'number', r.number, 'total_cents', r.total_cents, 'currency', r.currency, 'error', coalesce(r.pay_error, 'declined'))))
      from app.account a, app.listing l where a.id = r.renter_id and l.id = r.listing_id);
  end loop;$n$);

-- The member's rental page: the signed terms, the cancellation, and what comes back if the renter cancels now.
select pg_temp.patch_fn('app.api_request_view(jsonb)'::regprocedure, $o$  return jsonb_build_object('role', v_role, 'request', v,$o$,
  $n$  return jsonb_build_object('role', v_role, 'request', v,
    'terms', (select jsonb_build_object('signed_at', q.signed_at, 'document_id', s.document_id, 'cancelled_by', q.cancelled_by, 'cancel_reason', q.cancel_reason, 'cancelled_at', q.cancelled_at, 'booked_by_team', q.booked_by is not null)
      from app.rent_request q left join app.sign_request s on s.id = q.sign_request_id where q.id = v_id),
    'cancel', case when v_role = 'renter' then app.api_cancel_quote(jsonb_build_object('id', v_id, 'account_id', v_me)) end,
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('amount_cents', a.amount_cents, 'status', a.status, 'at', a.created_at) order by a.created_at), '[]'::jsonb) from app.refund_ask a where a.request_id = v_id and v_role = 'renter' and a.status <> 'declined'),$n$);

-- Rentals search for staff: a number, an item, or a renter's or lister's name or email, across every status.
select pg_temp.patch_fn('app.d_requests(jsonb)'::regprocedure,
  $o$select * from app.rent_request where (nullif(p ->> 'status', '') is null and status in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned') or status = p ->> 'status') order by created_at desc limit 200$o$,
  $n$select * from app.rent_request r where (case when length(btrim(coalesce(p ->> 'q', ''))) >= 2 then
        (nullif(p ->> 'status', '') is null or r.status = p ->> 'status') and (r.number ilike '%' || btrim(p ->> 'q') || '%'
          or exists (select 1 from app.listing l where l.id = r.listing_id and l.title ilike '%' || replace(replace(btrim(p ->> 'q'), '%', ''), '_', '') || '%')
          or exists (select 1 from app.account a where a.id in (r.renter_id, r.lister_id) and (a.name ilike '%' || replace(replace(btrim(p ->> 'q'), '%', ''), '_', '') || '%' or a.email = lower(btrim(p ->> 'q')))))
      else (nullif(p ->> 'status', '') is null and r.status in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned') or r.status = p ->> 'status') end)
      order by r.created_at desc limit 200$n$);

-- ------------------------------------------------------------------ disputes: Finance is told at once
alter table app.payment_dispute add column noticed_at timestamptz;
create function app.dispute_opened() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v_number text := (select reference from app.payment where id = new.payment_id); v_id uuid := (select id from app.rent_request where number = v_number);
begin
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('A card dispute was opened on ' || coalesce(v_number, 'a payment') || ': answer it before ' || coalesce(to_char(new.evidence_due_at at time zone 'America/Toronto', 'FMMonth FMDD'), 'the due date'),
      1, 'payment', 'dispute', 'finance', coalesce('/staff/requests/' || v_id, '/staff/money'), 'dispute:' || new.dispute_id) on conflict (subject) where done_at is null do nothing;
  insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, 'dispute_opened', 'urgent', 'A card dispute was opened on ' || coalesce(v_number, 'a payment'), new.reason, coalesce('/staff/requests/' || v_id, '/staff/money'), 'money'
    from app.staff s where s.active and s.role in ('admin', 'finance');
  if v_id is not null then update app.payout set status = 'held', hold_reason = 'A card dispute is open', updated_at = now() where id = (select payout_id from app.rent_request where id = v_id) and status = 'pending'; end if;
  return new;
end $$;
create trigger payment_dispute_opened after insert on app.payment_dispute for each row execute function app.dispute_opened();
create function app.api_dispute_notices(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.payment_dispute d set noticed_at = now() where d.noticed_at is null returning d.*)
  select jsonb_build_object('notices', coalesce((select jsonb_agg(jsonb_build_object('code', 'staff_dispute_opened', 'to', app.staff_emails('admin', 'finance'),
      'data', jsonb_build_object('number', y.reference, 'amount_cents', u.amount_cents, 'reason', u.reason, 'evidence_due_at', u.evidence_due_at, 'id', (select id from app.rent_request where number = y.reference))))
    from u left join app.payment y on y.id = u.payment_id), '[]'::jsonb)) $$;

-- ------------------------------------------------------------------ notices: email always, an update in the account, a text when urgent
-- Every transactional email to a member is also an update on their account page. Codes the setting names as urgent
-- also go by text, on the shared line through the hub (which keeps quiet hours and STOP for every business).
create table app.account_update (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid not null references app.account (id) on delete cascade,
  code       text not null,
  title      text not null check (length(title) <= 200),
  body       text check (body is null or length(body) <= 400),
  url        text check (url is null or url ~ '^/'),
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index account_update_account on app.account_update (account_id, created_at desc);
create table app.text_outbox (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid references app.account (id) on delete cascade,
  to_phone   text not null check (to_phone ~ '^\+[0-9]{8,15}$'),
  code       text not null,
  body       text not null check (length(body) between 1 and 480),
  status     text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'dropped')),
  attempts   integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index text_outbox_account on app.text_outbox (account_id);
create index text_outbox_due on app.text_outbox (created_at) where status = 'queued';
-- p.rows: [{to, subject, html, text, category, unsubscribe_url, code, note, link, sms}]
create function app.api_notify(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r jsonb; a app.account; n integer := 0; u integer := 0; t integer := 0; v_urgent jsonb := coalesce(app.setting('texts_urgent_codes'), '[]'::jsonb);
begin
  for r in select * from jsonb_array_elements(coalesce(p -> 'rows', '[]'::jsonb)) loop
    continue when coalesce(r ->> 'to', '') !~ '^[^@\s]+@[^@\s]+$';
    insert into app.notification_outbox (to_address, subject, html, body_text, category, unsubscribe_url)
      values (lower(r ->> 'to'), r ->> 'subject', r ->> 'html', r ->> 'text', coalesce(r ->> 'category', 'transactional'), r ->> 'unsubscribe_url');
    n := n + 1;
    continue when coalesce(r ->> 'category', 'transactional') <> 'transactional';
    select * into a from app.account where email = lower(r ->> 'to');
    continue when a.id is null;
    insert into app.account_update (account_id, code, title, body, url) values (a.id, coalesce(r ->> 'code', 'notice'), left(r ->> 'subject', 200), nullif(left(r ->> 'note', 400), ''), case when r ->> 'link' ~ '^/' then left(r ->> 'link', 500) end);
    u := u + 1;
    if app.setting_bool('texts_urgent_on') and v_urgent ? (r ->> 'code') and app.is_e164(a.phone) and length(coalesce(r ->> 'sms', '')) > 0 then
      insert into app.text_outbox (account_id, to_phone, code, body) select a.id, a.phone, r ->> 'code', left(r ->> 'sms', 480)
        where not exists (select 1 from app.text_outbox x where x.account_id = a.id and x.code = r ->> 'code' and x.body = left(r ->> 'sms', 480) and x.created_at > now() - interval '1 day');
      t := t + 1;
    end if;
  end loop;
  return jsonb_build_object('queued', n, 'updates', u, 'texts', t);
end $$;
create function app.api_updates(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'body', x.body, 'url', x.url, 'at', x.created_at, 'new', x.read_at is null) order by x.created_at desc), '[]'::jsonb),
      'unread', (select count(*) from app.account_update where account_id = app.uuid_of(p, 'account_id') and read_at is null))
    into v from (select * from app.account_update where account_id = app.uuid_of(p, 'account_id') order by created_at desc limit least(coalesce((p ->> 'limit')::integer, 30), 100)) x;
  if coalesce((p ->> 'mark_read')::boolean, false) then update app.account_update set read_at = now() where account_id = app.uuid_of(p, 'account_id') and read_at is null; end if;
  return v;
end $$;
create function app.api_text_due(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with d as (update app.text_outbox set status = 'dropped', last_error = 'older than a day' where status = 'queued' and created_at < now() - interval '1 day' returning 1),
  c as (update app.text_outbox t set status = 'sending', attempts = attempts + 1 where t.id in (select id from app.text_outbox where status = 'queued' order by created_at limit 20 for update skip locked) returning t.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'to', to_phone, 'body', body, 'code', code)), '[]'::jsonb) from c $$;
create function app.api_text_result(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.text_outbox t set status = case o ->> 'status' when 'sent' then 'sent' when 'failed' then 'failed' else case when t.attempts >= 5 then 'failed' else 'queued' end end,
      sent_at = case when o ->> 'status' = 'sent' then now() end, last_error = left(o ->> 'error', 200)
    from jsonb_array_elements(coalesce(p -> 'outcomes', '[]'::jsonb)) o where t.id = (o ->> 'id')::uuid and t.status = 'sending' returning 1)
  select jsonb_build_object('n', (select count(*) from u)) $$;

-- ------------------------------------------------------------------ the morning digest for staff
alter table app.staff add column digest_sent_on date;
create function app.api_digest_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_now timestamp := now() at time zone 'America/Toronto'; v_out jsonb := '[]'::jsonb; s record; f jsonb;
begin
  if extract(hour from v_now) < coalesce(app.setting_int('digest_hour'), 8) then return jsonb_build_object('notices', v_out); end if;
  f := jsonb_build_object(
    'requests_waiting', (select count(*) from app.rent_request where status in ('new', 'needs_info')),
    'unpaid', (select count(*) from app.rent_request where status = 'accepted'),
    'pickups_today', (select count(*) from app.rent_request where status = 'confirmed' and start_date = v_now::date),
    'returns_today', (select count(*) from app.rent_request where status = 'active' and end_date = v_now::date),
    'listings_review', (select count(*) from app.listing where status = 'review'),
    'listers_pending', (select count(*) from app.account where lister_status = 'pending'),
    'refunds_waiting', (select count(*) from app.refund_ask where status = 'waiting'),
    'deposits_failed', (select count(*) from app.rent_request where status = 'confirmed' and deposit_error is not null and deposit_payment_id is null),
    'payouts_stuck', (select count(*) from app.payout where status in ('failed', 'held')),
    'disputes_open', (select count(*) from app.payment_dispute where status not in ('won', 'lost', 'charge_refunded')),
    'leads_new', (select count(*) from app.lead where status = 'new'));
  for s in update app.staff t set digest_sent_on = v_now::date where t.active and t.digest_sent_on is distinct from v_now::date returning t.id, t.email, t.name, t.role, t.owner loop
    v_out := v_out || jsonb_build_object('code', 'staff_digest', 'to', jsonb_build_array(s.email), 'data', f || jsonb_build_object('first', app.first_name(s.name), 'role', case when s.owner then 'admin' else s.role end,
      'todos', (select count(*) from app.todo where done_at is null and (role is null or role = s.role or s.owner or s.role = 'admin'))));
  end loop;
  return jsonb_build_object('notices', v_out);
end $$;

-- ------------------------------------------------------------------ the tick for this part: expired holds
create function app.api_tick_holds(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with d as (delete from app.listing_block where staff_id is not null and expires_at <= now() returning 1) select jsonb_build_object('released', (select count(*) from d)) $$;

-- the staff page of a request names the new door calls
insert into app.api_allow (name) select unnest(array['terms_begin', 'document_access', 'signed_notices', 'pay_ready', 'rental_cancel', 'cancel_quote', 'refunds_due', 'refund_result', 'dispute_notices',
  'notify', 'updates', 'text_due', 'text_result', 'digest_due', 'tick_holds']);
insert into app.door_allow (call, name) values ('staff_do', 'book_now'), ('staff_read', 'book_search'), ('staff_read', 'drafts'), ('staff_do', 'draft_save'), ('staff_do', 'draft_close'),
  ('staff_do', 'hold_set'), ('staff_read', 'holds'), ('staff_read', 'request_more'), ('staff_do', 'refund_ask'), ('admin_do', 'refund_decide'), ('staff_read', 'approvals'), ('ops_do', 'rental_cancel');
insert into app.owner_step (code, title, how, sort) values
  ('rental_terms', 'Read the rental terms', 'Admin, Rental terms shows the text every renter signs with a rental (Ajar''s clauses, then the lister''s own terms). The default text is in place; a lawyer''s review is recommended before launch.', 126);
select app.posture(array['staff_draft', 'refund_ask', 'account_update', 'text_outbox']);
update app.schema_marker set version = 28, applied_at = now();
