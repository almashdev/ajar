-- R2 payments. First the kit's payments template as it is (kit 0.1.2 src/sql/payments.sql.tmpl, see
-- packages/kit/VENDORED_FROM): the payment ledger, pay links, deposit holds, refunds, disputes, Connect Express
-- accounts and payouts. Then Ajar's own part: a renter pays an accepted rental on one page and it is booked at once;
-- the deposit hold is placed the morning of pickup and released after the return; the lister's balance (pending,
-- available, withdrawn) with the withdrawal rules (YP-07); refunds above a limit need an Admin.
-- Reference: ported in shape from carmacars 0019 booking app, 0261 deposit pickup day, 0541 deposit holds stay, 0007 split.
-- Payments beyond Checkout, and Stripe Connect Express payouts (kit/payments; SHARED_TODO rows 7 and 8). After
-- platform.sql.tmpl. Pay links, payments taken outside the site, deposit holds with extended authorization, one
-- charge of the card on file, unlinked processor payments, manual payments within role limits, payouts.
-- Brand neutral: a payment belongs to a `reference` (the business's order, booking or invoice number) and a
-- `party_id` (the business's own customer id).
--
-- Money is integer cents. The server role only READS these tables: every write goes through a function below, so the
-- rules (one hold per reference, a refund never above the payment, a manual payment within the role's limit, a payout
-- only after its hold window and only once) cannot be skipped by a server bug. No card number is ever stored: brand,
-- last four digits and expiry only.

-- The person at the processor, and the card on file.
create table app.payment_customer (
  party_id       uuid primary key,
  customer_id    text not null unique,
  method_id      text,
  card_brand     text,
  card_last4     text check (card_last4 ~ '^[0-9]{4}$'),
  card_exp_month integer check (card_exp_month between 1 and 12),
  card_exp_year  integer,
  card_funding   text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- The ledger: one row per charge, hold, saved card, refund or manual payment.
create table app.payment (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  reference       text not null check (length(reference) between 1 and 200),
  party_id        uuid,
  kind            text not null check (kind in ('charge', 'hold', 'setup', 'refund', 'manual')),
  method          text not null default 'card' check (method in ('card', 'cash', 'etransfer', 'cheque', 'bank', 'other')),
  -- pending: asked, not confirmed. authorized: a hold in place. succeeded: money taken (a hold: captured).
  -- released: a hold given back. failed, canceled: nothing was taken.
  status          text not null check (status in ('pending', 'authorized', 'succeeded', 'failed', 'canceled', 'released')),
  amount_cents    bigint not null check (amount_cents >= 0),
  captured_cents  bigint not null default 0 check (captured_cents >= 0),
  refunded_cents  bigint not null default 0 check (refunded_cents >= 0),
  currency        text not null default 'cad' check (currency ~ '^[a-z]{3}$'),
  intent_id       text unique,
  charge_id       text,
  refund_id       text unique,
  parent_id       uuid references app.payment (id),
  off_session     boolean not null default false,
  capture_before  timestamptz,
  extended        boolean not null default false,
  disputed        boolean not null default false,
  card_brand      text,
  card_last4      text,
  card_funding    text,
  error           text,
  note            text,
  recorded_by     uuid references app.staff (id),
  check (captured_cents <= amount_cents and refunded_cents <= captured_cents),
  check (kind <> 'setup' or amount_cents = 0),
  check (kind = 'setup' or amount_cents > 0),
  check (kind <> 'manual' or (recorded_by is not null and method <> 'card')),
  check (kind <> 'refund' or parent_id is not null)
);
create index payment_reference on app.payment (reference, created_at desc);
create index payment_party on app.payment (party_id, created_at desc);
create index payment_parent on app.payment (parent_id);
create index payment_recorded_by on app.payment (recorded_by);
create index payment_charge on app.payment (charge_id) where charge_id is not null;
create index payment_holds_open on app.payment (capture_before) where kind = 'hold' and status = 'authorized';
-- one hold in place per reference: a second authorization is refused, never two holds on one card
create unique index payment_one_hold on app.payment (reference) where kind = 'hold' and status = 'authorized';

-- How one charge of the card on file is split across the parts it paid (a balance and its fees), the first part first.
create table app.payment_part (
  payment_id   uuid not null references app.payment (id) on delete cascade,
  part         text not null check (length(part) between 1 and 60),
  amount_cents bigint not null check (amount_cents > 0),
  primary key (payment_id, part)
);

-- Webhook events already applied: an event id is accepted once.
create table app.payment_event (
  id          text primary key,
  type        text not null,
  received_at timestamptz not null default now()
);

-- Tokenised pay links staff start: a charge, a hold or saving a card. Only the token's SHA-256 is kept.
create table app.payment_request (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  created_by   uuid references app.staff (id),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  reference    text not null check (length(reference) between 1 and 200),
  party_id     uuid,
  kind         text not null check (kind in ('charge', 'hold', 'setup')),
  amount_cents bigint not null check (amount_cents >= 0),
  reason       text,
  status       text not null default 'open' check (status in ('open', 'paid', 'canceled', 'expired')),
  expires_at   timestamptz not null,
  opened_at    timestamptz,
  settled_at   timestamptz,
  intent_id    text unique,
  payment_id   uuid references app.payment (id),
  check ((kind = 'setup') = (amount_cents = 0))
);
create index payment_request_reference on app.payment_request (reference, created_at desc);
create index payment_request_created_by on app.payment_request (created_by);
create index payment_request_payment on app.payment_request (payment_id);

-- What each role may record by hand in one payment. No row: the role cannot record payments (owners always can).
create table app.manual_payment_limit (
  role      text primary key,
  max_cents bigint not null check (max_cents > 0)
);

-- Processor payments the site has no record for (taken in Stripe's dashboard, or on a link the site did not make), so
-- staff can link each to a reference or mark it as not ours.
create table app.payment_unlinked (
  intent_id    text primary key,
  seen_at      timestamptz not null default now(),
  amount_cents bigint not null,
  currency     text not null default 'cad',
  status       text not null,
  description  text,
  email        text,
  resolution   text check (resolution in ('linked', 'ignored')),
  payment_id   uuid references app.payment (id),
  resolved_by  uuid references app.staff (id),
  resolved_at  timestamptz
);
create index payment_unlinked_open on app.payment_unlinked (seen_at desc) where resolution is null;
create index payment_unlinked_payment on app.payment_unlinked (payment_id);
create index payment_unlinked_resolved_by on app.payment_unlinked (resolved_by);

create table app.payment_dispute (
  dispute_id      text primary key,
  payment_id      uuid references app.payment (id),
  intent_id       text,
  charge_id       text,
  status          text not null,
  amount_cents    bigint,
  reason          text,
  evidence_due_at timestamptz,
  updated_at      timestamptz not null default now()
);
create index payment_dispute_payment on app.payment_dispute (payment_id);

-- ---------------------------------------------------------------- Connect Express
-- The person paid out (a host, a seller, a contractor) as a connected account.
create table app.connect_account (
  party_id          uuid primary key,
  account_id        text not null unique,
  country           text,
  charges_enabled   boolean not null default false,
  payouts_enabled   boolean not null default false,
  details_submitted boolean not null default false,
  currently_due     jsonb not null default '[]'::jsonb,
  disabled_reason   text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
-- Money owed to a person: queued when it is earned, sent as one transfer once its hold window has passed.
create table app.payout (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  party_id       uuid not null,
  reference      text not null check (length(reference) between 1 and 200),
  source_payment uuid references app.payment (id),
  amount_cents   bigint not null check (amount_cents > 0),
  reversed_cents bigint not null default 0 check (reversed_cents >= 0),
  currency       text not null default 'cad' check (currency ~ '^[a-z]{3}$'),
  eligible_at    timestamptz not null,
  -- pending: waiting for its window or for the account. held: staff stopped it. sending: claimed by a tick.
  -- sent: the transfer exists. failed: gave up after 5 tries (staff retry). reversed, canceled: not owed any more.
  status         text not null default 'pending' check (status in ('pending', 'held', 'sending', 'sent', 'failed', 'reversed', 'canceled')),
  transfer_id    text unique,
  attempts       integer not null default 0,
  claimed_at     timestamptz,
  sent_at        timestamptz,
  error          text,
  held_by        uuid references app.staff (id),
  hold_reason    text,
  unique (party_id, reference),
  check (reversed_cents <= amount_cents),
  check ((status in ('sent', 'reversed')) = (transfer_id is not null) or status = 'canceled')
);
create index payout_due on app.payout (eligible_at) where status = 'pending';
create index payout_source on app.payout (source_payment);
create index payout_held_by on app.payout (held_by);

-- ---------------------------------------------------------------- functions
create function app.payment_event_once(p_id text, p_type text) returns boolean
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce(p_id, '') = '' then raise exception 'An event needs an id.' using errcode = '22023'; end if;
  insert into app.payment_event (id, type) values (p_id, coalesce(p_type, ''));
  return true;
exception when unique_violation then return false;
end $$;

create function app.payment_customer_set(p_party uuid, p_customer text) returns void
language sql security definer set search_path = app, pg_temp as $$
  insert into app.payment_customer (party_id, customer_id) values (p_party, p_customer)
  on conflict (party_id) do update set customer_id = excluded.customer_id, updated_at = now()
    where app.payment_customer.customer_id is distinct from excluded.customer_id $$;

-- The ledger status of an intent as the processor reports it.
create function app.payment_status_of(p_kind text, p_intent jsonb) returns text
language sql immutable set search_path = '' as $$
  select case p_intent ->> 'status'
    when 'requires_capture' then 'authorized'
    when 'succeeded' then 'succeeded'
    when 'canceled' then case when p_kind = 'hold' then 'released' else 'canceled' end
    when 'processing' then 'pending'
    when 'requires_action' then 'pending'
    else case when coalesce(p_intent ->> 'error', '') <> '' then 'failed' else 'pending' end
  end $$;

-- Record an intent (from the pay page, an off-session charge or a webhook): the same intent again updates its row, and a
-- row never goes backwards (a late "processing" does not undo "succeeded"). p: reference, party_id, kind
-- (charge|hold|setup), off_session, parts [{part, amount_cents}], intent {id, status, amount, amount_capturable,
-- amount_received, charge_id, customer_id, method_id, error, capture_before, extended, card {brand, last4, ...}}.
create function app.payment_record(p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  i        jsonb := p -> 'intent';
  v_kind   text := p ->> 'kind';
  v_intent text := i ->> 'id';
  v_status text;
  v_amount bigint := coalesce((i ->> 'amount')::bigint, 0);
  v_row    app.payment;
  v_rank   constant text[] := array['pending', 'failed', 'authorized', 'canceled', 'released', 'succeeded'];
  v_part   jsonb;
  v_sum    bigint := 0;
begin
  if v_kind is null or v_kind not in ('charge', 'hold', 'setup') then raise exception 'A payment is a charge, a hold or a saved card.' using errcode = '22023'; end if;
  if coalesce(v_intent, '') = '' or coalesce(p ->> 'reference', '') = '' then raise exception 'A payment needs its reference and its processor id.' using errcode = '22023'; end if;
  v_status := app.payment_status_of(v_kind, i);
  select * into v_row from app.payment where intent_id = v_intent for update;
  if found then
    if v_row.reference <> p ->> 'reference' or v_row.kind <> v_kind then raise exception 'This processor payment belongs to another record.' using errcode = '23505'; end if;
    if array_position(v_rank, v_status) < array_position(v_rank, v_row.status) then return v_row.id; end if;
  else
    insert into app.payment (reference, party_id, kind, status, amount_cents, currency, intent_id, off_session)
    values (p ->> 'reference', (p ->> 'party_id')::uuid, v_kind, 'pending', v_amount, coalesce(i ->> 'currency', 'cad'), v_intent, coalesce((p ->> 'off_session')::boolean, false))
    returning * into v_row;
  end if;
  begin
    update app.payment set status = v_status, updated_at = now(), charge_id = coalesce(i ->> 'charge_id', charge_id),
        captured_cents = case when v_status = 'succeeded' and v_kind <> 'setup' then least(amount_cents, coalesce(nullif((i ->> 'amount_received')::bigint, 0), amount_cents)) else captured_cents end,
        capture_before = case when v_status = 'authorized' then coalesce((i ->> 'capture_before')::timestamptz, capture_before, now() + interval '7 days') else null end,
        extended = coalesce((i ->> 'extended')::boolean, extended),
        card_brand = coalesce(i #>> '{card,brand}', card_brand), card_last4 = coalesce(i #>> '{card,last4}', card_last4), card_funding = coalesce(i #>> '{card,funding}', card_funding),
        error = case when v_status = 'failed' then left(i ->> 'error', 300) else null end
      where id = v_row.id;
  exception when unique_violation then
    raise exception 'A hold has already been taken for %.', v_row.reference using errcode = '23505';
  end;
  -- the split of one charge across its parts, written once
  if v_kind = 'charge' and jsonb_typeof(p -> 'parts') = 'array' and not exists (select 1 from app.payment_part where payment_id = v_row.id) then
    for v_part in select * from jsonb_array_elements(p -> 'parts') loop
      insert into app.payment_part (payment_id, part, amount_cents) values (v_row.id, v_part ->> 'part', (v_part ->> 'amount_cents')::bigint);
      v_sum := v_sum + (v_part ->> 'amount_cents')::bigint;
    end loop;
    if v_sum <> v_row.amount_cents then raise exception 'The parts of a charge must add up to it.' using errcode = '23514'; end if;
  end if;
  -- the card on file: kept when a card was saved or charged successfully for a known person
  -- (a processor customer already kept for someone else is left alone: recording the payment matters more)
  if v_row.party_id is not null and v_status in ('authorized', 'succeeded') and i ->> 'customer_id' is not null and i ->> 'method_id' is not null then
    begin
    insert into app.payment_customer (party_id, customer_id, method_id, card_brand, card_last4, card_exp_month, card_exp_year, card_funding)
    values (v_row.party_id, i ->> 'customer_id', i ->> 'method_id', i #>> '{card,brand}', i #>> '{card,last4}', (i #>> '{card,exp_month}')::integer, (i #>> '{card,exp_year}')::integer, i #>> '{card,funding}')
    on conflict (party_id) do update set customer_id = excluded.customer_id, method_id = excluded.method_id, card_brand = coalesce(excluded.card_brand, app.payment_customer.card_brand),
      card_last4 = coalesce(excluded.card_last4, app.payment_customer.card_last4), card_exp_month = coalesce(excluded.card_exp_month, app.payment_customer.card_exp_month),
      card_exp_year = coalesce(excluded.card_exp_year, app.payment_customer.card_exp_year), card_funding = coalesce(excluded.card_funding, app.payment_customer.card_funding), updated_at = now();
    exception when unique_violation then null;
    end;
  end if;
  return v_row.id;
end $$;

-- A webhook's intent: updates the payment the site knows; an unknown one that took or holds money is listed as unlinked.
create function app.payment_intent_event(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_row app.payment;
begin
  select * into v_row from app.payment where intent_id = p ->> 'id';
  if found then
    perform app.payment_record(jsonb_build_object('reference', v_row.reference, 'party_id', v_row.party_id, 'kind', v_row.kind, 'intent', p));
    update app.payment_request set status = 'paid', settled_at = coalesce(settled_at, now()), payment_id = v_row.id
      where intent_id = p ->> 'id' and status = 'open' and p ->> 'status' in ('succeeded', 'requires_capture') and (kind <> 'charge' or p ->> 'status' = 'succeeded');
    return jsonb_build_object('known', true, 'payment_id', v_row.id);
  end if;
  if coalesce((p ->> 'setup')::boolean, false) or p ->> 'status' not in ('succeeded', 'requires_capture') then return jsonb_build_object('known', false); end if;
  insert into app.payment_unlinked (intent_id, amount_cents, currency, status, description, email)
  values (p ->> 'id', coalesce((p ->> 'amount')::bigint, 0), coalesce(p ->> 'currency', 'cad'), p ->> 'status', left(p ->> 'description', 300), p ->> 'email')
  on conflict (intent_id) do update set status = excluded.status;
  return jsonb_build_object('known', false, 'unlinked', true);
end $$;

-- A hold captured (all or part; the rest is released) or released, after the processor did it.
create function app.hold_captured(p_intent text, p_amount_cents bigint) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_row app.payment;
begin
  select * into v_row from app.payment where intent_id = p_intent and kind = 'hold' for update;
  if not found then raise exception 'There is no hold with that processor id.' using errcode = 'P0002'; end if;
  if v_row.status = 'succeeded' then return v_row.id; end if;
  if v_row.status <> 'authorized' then raise exception 'This hold is not in place any more.' using errcode = '22023'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > v_row.amount_cents then raise exception 'The amount captured must be above zero and no more than the hold.' using errcode = '22023'; end if;
  update app.payment set status = 'succeeded', captured_cents = p_amount_cents, capture_before = null, updated_at = now() where id = v_row.id;
  return v_row.id;
end $$;
create function app.hold_released(p_intent text) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_row app.payment;
begin
  select * into v_row from app.payment where intent_id = p_intent and kind = 'hold' for update;
  if not found then raise exception 'There is no hold with that processor id.' using errcode = 'P0002'; end if;
  if v_row.status = 'released' then return v_row.id; end if;
  if v_row.status = 'succeeded' then raise exception 'This hold was captured. Refund it instead.' using errcode = '22023'; end if;
  update app.payment set status = 'released', capture_before = null, updated_at = now() where id = v_row.id;
  return v_row.id;
end $$;
-- Holds that lapse soon (the tick places them again or tells staff), soonest first.
create function app.holds_expiring(p_within text default '1 day') returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'reference', reference, 'party_id', party_id, 'intent_id', intent_id, 'amount_cents', amount_cents, 'capture_before', capture_before, 'extended', extended) order by capture_before), '[]'::jsonb)
    from app.payment where kind = 'hold' and status = 'authorized' and capture_before <= now() + p_within::interval $$;

-- A refund the processor made (asked by the site, or in its dashboard). The total refunded never passes what was taken.
-- p: refund_id, status, amount, intent_id, charge_id, failure_reason, total (true: amount is the charge's running total).
create function app.refund_event(p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_parent app.payment;
  v_id     uuid;
  v_amount bigint := coalesce((p ->> 'amount')::bigint, 0);
  v_status text := case p ->> 'status' when 'succeeded' then 'succeeded' when 'failed' then 'failed' when 'canceled' then 'canceled' else 'pending' end;
begin
  if coalesce(p ->> 'refund_id', '') = '' then raise exception 'A refund needs its processor id.' using errcode = '22023'; end if;
  select * into v_parent from app.payment
   where kind in ('charge', 'hold') and ((p ->> 'intent_id' is not null and intent_id = p ->> 'intent_id') or (p ->> 'charge_id' is not null and charge_id = p ->> 'charge_id'))
   order by created_at limit 1 for update;
  if not found then return null; end if;
  if coalesce((p ->> 'total')::boolean, false) then
    -- a running total stands for refunds not listed one by one: only what is not recorded yet is added
    v_amount := v_amount - v_parent.refunded_cents;
    if v_amount <= 0 then return null; end if;
  end if;
  select id into v_id from app.payment where refund_id = p ->> 'refund_id' for update;
  if v_id is null then
    if v_amount <= 0 then raise exception 'A refund needs an amount.' using errcode = '22023'; end if;
    insert into app.payment (reference, party_id, kind, status, amount_cents, currency, refund_id, parent_id, error)
    values (v_parent.reference, v_parent.party_id, 'refund', v_status, v_amount, v_parent.currency, p ->> 'refund_id', v_parent.id, left(p ->> 'failure_reason', 300))
    returning id into v_id;
  else
    update app.payment set status = v_status, updated_at = now(), error = left(p ->> 'failure_reason', 300) where id = v_id and status <> 'succeeded';
  end if;
  update app.payment set updated_at = now(),
      refunded_cents = (select coalesce(sum(r.amount_cents), 0) from app.payment r where r.parent_id = v_parent.id and r.kind = 'refund' and r.status = 'succeeded')
    where id = v_parent.id;
  return v_id;
exception when check_violation then
  raise exception 'The refunds of a payment cannot be more than what was taken.' using errcode = '23514';
end $$;

create function app.dispute_event(p jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_payment uuid;
begin
  select id into v_payment from app.payment
   where kind in ('charge', 'hold') and ((p ->> 'intent_id' is not null and intent_id = p ->> 'intent_id') or (p ->> 'charge_id' is not null and charge_id = p ->> 'charge_id')) order by created_at limit 1;
  insert into app.payment_dispute (dispute_id, payment_id, intent_id, charge_id, status, amount_cents, reason, evidence_due_at)
  values (p ->> 'dispute_id', v_payment, p ->> 'intent_id', p ->> 'charge_id', coalesce(p ->> 'status', 'unknown'), (p ->> 'amount')::bigint, p ->> 'reason', (p ->> 'evidence_due_at')::timestamptz)
  on conflict (dispute_id) do update set status = excluded.status, amount_cents = excluded.amount_cents, evidence_due_at = excluded.evidence_due_at, payment_id = coalesce(app.payment_dispute.payment_id, excluded.payment_id), updated_at = now();
  if v_payment is not null then update app.payment set disputed = coalesce(p ->> 'status', '') not in ('won', 'warning_closed'), updated_at = now() where id = v_payment; end if;
end $$;

-- ---- pay links
-- p: token_sha256, reference, party_id, kind, amount_cents, reason, expires_in (an interval as text, default 3 days).
create function app.payreq_create(p_staff uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid; v_kind text := p ->> 'kind'; v_amount bigint := coalesce((p ->> 'amount_cents')::bigint, 0);
begin
  if not exists (select 1 from app.staff where id = p_staff and active) then raise exception 'You do not have access.' using errcode = '42501'; end if;
  if v_kind is null or v_kind not in ('charge', 'hold', 'setup') then raise exception 'A pay link is a charge, a hold or saving a card.' using errcode = '22023'; end if;
  if v_kind = 'setup' then v_amount := 0; elsif v_amount <= 0 then raise exception 'Enter an amount above zero.' using errcode = '22023'; end if;
  if v_kind = 'hold' and exists (select 1 from app.payment where reference = p ->> 'reference' and kind = 'hold' and status = 'authorized') then
    raise exception 'A hold has already been taken for %.', p ->> 'reference' using errcode = '23505';
  end if;
  insert into app.payment_request (created_by, token_sha256, reference, party_id, kind, amount_cents, reason, expires_at)
  values (p_staff, p ->> 'token_sha256', p ->> 'reference', (p ->> 'party_id')::uuid, v_kind, v_amount, left(p ->> 'reason', 300), now() + coalesce(p ->> 'expires_in', '3 days')::interval)
  returning id into v_id;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'payment.link', v_id::text, jsonb_build_object('reference', p ->> 'reference', 'kind', v_kind, 'amount_cents', v_amount));
  return v_id;
end $$;
-- What the pay page shows for a token (null: no such link). An open link past its time reads as expired.
create function app.payreq_facts(p_token_sha256 text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.payment_request;
begin
  update app.payment_request set status = 'expired' where token_sha256 = p_token_sha256 and status = 'open' and expires_at <= now();
  update app.payment_request set opened_at = now() where token_sha256 = p_token_sha256 and opened_at is null and status = 'open';
  select * into r from app.payment_request where token_sha256 = p_token_sha256;
  if not found then return null; end if;
  return jsonb_build_object('id', r.id, 'reference', r.reference, 'party_id', r.party_id, 'kind', r.kind, 'amount_cents', r.amount_cents, 'reason', r.reason,
    'status', r.status, 'expires_at', r.expires_at, 'intent_id', r.intent_id);
end $$;
create function app.payreq_attach(p_id uuid, p_intent text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.payment_request set intent_id = p_intent where id = p_id and status = 'open' and expires_at > now();
  if not found then raise exception 'This link is not open any more.' using errcode = '22023'; end if;
end $$;
create function app.payreq_cancel(p_staff uuid, p_id uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff where id = p_staff and active) then raise exception 'You do not have access.' using errcode = '42501'; end if;
  update app.payment_request set status = 'canceled' where id = p_id and status = 'open';
  if found then insert into app.audit_log (actor, action, subject) values (p_staff::text, 'payment.link_cancel', p_id::text); end if;
end $$;
-- What the processor reports for the link's intent, read again from the processor by the server (the pay page's action
-- and the webhook both end here; the second call is a repeat). Returns {ok, reason, payment_id}.
create function app.payreq_settle(p_id uuid, p_intent jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.payment_request; v_payment uuid; v_status text := p_intent ->> 'status'; v_done boolean;
begin
  select * into r from app.payment_request where id = p_id for update;
  if not found then raise exception 'There is no such link.' using errcode = 'P0002'; end if;
  if r.status = 'paid' then return jsonb_build_object('ok', true, 'repeat', true, 'payment_id', r.payment_id); end if;
  if r.status <> 'open' then return jsonb_build_object('ok', false, 'reason', r.status); end if;
  if r.intent_id is distinct from p_intent ->> 'id' then return jsonb_build_object('ok', false, 'reason', 'other_intent'); end if;
  if r.kind <> 'setup' and coalesce((p_intent ->> 'amount')::bigint, -1) <> r.amount_cents then return jsonb_build_object('ok', false, 'reason', 'amount'); end if;
  v_done := case r.kind when 'hold' then v_status = 'requires_capture' when 'charge' then v_status = 'succeeded' else v_status = 'succeeded' end;
  if not v_done and v_status not in ('processing', 'requires_action') and coalesce(p_intent ->> 'error', '') = '' then return jsonb_build_object('ok', false, 'reason', 'not_confirmed'); end if;
  v_payment := app.payment_record(jsonb_build_object('reference', r.reference, 'party_id', r.party_id, 'kind', r.kind, 'intent', p_intent));
  if not v_done then return jsonb_build_object('ok', false, 'reason', case when coalesce(p_intent ->> 'error', '') <> '' then 'declined' else 'pending' end, 'payment_id', v_payment); end if;
  update app.payment_request set status = 'paid', settled_at = now(), payment_id = v_payment where id = p_id;
  return jsonb_build_object('ok', true, 'payment_id', v_payment);
end $$;

-- ---- manual payments
create function app.manual_payment_limit_set(p_staff uuid, p_role text, p_max_cents bigint) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff where id = p_staff and active and (owner or role = 'admin')) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  if p_max_cents is null or p_max_cents <= 0 then delete from app.manual_payment_limit where role = p_role;
  else insert into app.manual_payment_limit (role, max_cents) values (p_role, p_max_cents) on conflict (role) do update set max_cents = excluded.max_cents; end if;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'payment.manual_limit', p_role, jsonb_build_object('max_cents', p_max_cents));
end $$;
-- p: reference, party_id, amount_cents, method (cash|etransfer|cheque|bank|other), note.
create function app.manual_payment_record(p_staff uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_role text; v_owner boolean; v_limit bigint; v_amount bigint := (p ->> 'amount_cents')::bigint; v_id uuid;
begin
  select role, owner into v_role, v_owner from app.staff where id = p_staff and active;
  if v_role is null then raise exception 'You do not have access.' using errcode = '42501'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter an amount above zero.' using errcode = '22023'; end if;
  if coalesce(p ->> 'method', '') not in ('cash', 'etransfer', 'cheque', 'bank', 'other') then raise exception 'Choose how the payment was made.' using errcode = '22023'; end if;
  if not v_owner then
    select max_cents into v_limit from app.manual_payment_limit where role = v_role;
    if v_limit is null then raise exception 'Your role cannot record payments.' using errcode = '42501'; end if;
    if v_amount > v_limit then raise exception 'Your role can record up to $% at a time. Ask an administrator for more.', to_char(v_limit / 100.0, 'FM999999990.00') using errcode = '42501'; end if;
  end if;
  insert into app.payment (reference, party_id, kind, method, status, amount_cents, captured_cents, note, recorded_by)
  values (p ->> 'reference', (p ->> 'party_id')::uuid, 'manual', p ->> 'method', 'succeeded', v_amount, v_amount, left(p ->> 'note', 500), p_staff)
  returning id into v_id;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'payment.manual', v_id::text, jsonb_build_object('reference', p ->> 'reference', 'amount_cents', v_amount, 'method', p ->> 'method'));
  return v_id;
end $$;

-- ---- unlinked processor payments
create function app.payment_unlinked_list() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('intent_id', intent_id, 'seen_at', seen_at, 'amount_cents', amount_cents, 'currency', currency, 'status', status, 'description', description, 'email', email) order by seen_at desc), '[]'::jsonb)
    from app.payment_unlinked where resolution is null $$;
-- Link one to a reference (it becomes a payment of that reference), or mark it as not ours (p_reference null).
create function app.payment_unlinked_resolve(p_staff uuid, p_intent text, p_reference text default null, p_party uuid default null) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare u app.payment_unlinked; v_id uuid;
begin
  if not exists (select 1 from app.staff where id = p_staff and active) then raise exception 'You do not have access.' using errcode = '42501'; end if;
  select * into u from app.payment_unlinked where intent_id = p_intent for update;
  if not found then raise exception 'There is no such payment.' using errcode = 'P0002'; end if;
  if u.resolution is not null then raise exception 'This payment was already dealt with.' using errcode = '22023'; end if;
  if coalesce(p_reference, '') <> '' then
    v_id := app.payment_record(jsonb_build_object('reference', p_reference, 'party_id', p_party, 'kind', case when u.status = 'requires_capture' then 'hold' else 'charge' end,
      'intent', jsonb_build_object('id', u.intent_id, 'status', u.status, 'amount', u.amount_cents, 'currency', u.currency)));
  end if;
  update app.payment_unlinked set resolution = case when v_id is null then 'ignored' else 'linked' end, payment_id = v_id, resolved_by = p_staff, resolved_at = now() where intent_id = p_intent;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'payment.unlinked', p_intent, jsonb_build_object('reference', p_reference));
  return v_id;
end $$;

-- ---- Connect
-- p: account_id, party_id (needed the first time), charges_enabled, payouts_enabled, details_submitted, country,
-- currently_due, disabled_reason. From the onboarding return page and from the account.updated webhook.
create function app.connect_account_sync(p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_party uuid;
begin
  if coalesce(p ->> 'account_id', '') = '' then raise exception 'An account needs its processor id.' using errcode = '22023'; end if;
  select party_id into v_party from app.connect_account where account_id = p ->> 'account_id';
  if v_party is null then
    v_party := (p ->> 'party_id')::uuid;
    if v_party is null then return null; end if;   -- an account the site did not make: nothing to keep
    insert into app.connect_account (party_id, account_id) values (v_party, p ->> 'account_id');
  end if;
  update app.connect_account set country = coalesce(p ->> 'country', country), charges_enabled = coalesce((p ->> 'charges_enabled')::boolean, false),
      payouts_enabled = coalesce((p ->> 'payouts_enabled')::boolean, false), details_submitted = coalesce((p ->> 'details_submitted')::boolean, false),
      currently_due = coalesce(p -> 'currently_due', '[]'::jsonb), disabled_reason = p ->> 'disabled_reason', updated_at = now()
    where party_id = v_party;
  return v_party;
exception when unique_violation then
  raise exception 'This person already has another payout account.' using errcode = '23505';
end $$;
-- Queue money owed. p: party_id, reference, amount_cents, source_payment, hold (an interval as text, default 3 days)
-- or eligible_at. The same party and reference again returns the same payout (and refuses another amount).
create function app.payout_queue(p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid; v_amount bigint := (p ->> 'amount_cents')::bigint; v_existing app.payout;
begin
  if v_amount is null or v_amount <= 0 then raise exception 'A payout needs an amount above zero.' using errcode = '22023'; end if;
  select * into v_existing from app.payout where party_id = (p ->> 'party_id')::uuid and reference = p ->> 'reference';
  if found then
    if v_existing.amount_cents <> v_amount then raise exception 'A payout for % already exists with another amount.', p ->> 'reference' using errcode = '23505'; end if;
    return v_existing.id;
  end if;
  insert into app.payout (party_id, reference, source_payment, amount_cents, currency, eligible_at)
  values ((p ->> 'party_id')::uuid, p ->> 'reference', (p ->> 'source_payment')::uuid, v_amount, coalesce(p ->> 'currency', 'cad'),
          coalesce((p ->> 'eligible_at')::timestamptz, now() + coalesce(p ->> 'hold', '3 days')::interval))
  returning id into v_id;
  return v_id;
end $$;
-- The tick: claim payouts whose window has passed and whose account can be paid. A claimed row is `sending`, so two
-- ticks never send one payout twice; a claim older than 15 minutes (a tick that died) is claimed again, and the
-- transfer's idempotency key (`payout:<id>`) makes that second try the same transfer. A payout whose source payment
-- was refunded in full or is disputed is not claimed.
create function app.payout_claim(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_out jsonb;
begin
  with due as (
    select o.id from app.payout o join app.connect_account a on a.party_id = o.party_id
     where ((o.status = 'pending' and o.eligible_at <= now()) or (o.status = 'sending' and o.claimed_at < now() - interval '15 minutes'))
       and a.payouts_enabled
       and not exists (select 1 from app.payment s where s.id = o.source_payment and (s.disputed or s.status <> 'succeeded' or s.refunded_cents >= s.captured_cents))
     order by o.eligible_at limit greatest(1, least(coalesce(p_limit, 20), 200)) for update of o skip locked
  ), claimed as (
    update app.payout o set status = 'sending', claimed_at = now(), attempts = o.attempts + 1, updated_at = now() from due where o.id = due.id
    returning o.id, o.party_id, o.reference, o.amount_cents, o.currency, o.source_payment
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'party_id', c.party_id, 'reference', c.reference, 'amount_cents', c.amount_cents, 'currency', c.currency,
      'account_id', a.account_id, 'source_charge_id', s.charge_id, 'idempotency_key', 'payout:' || c.id)), '[]'::jsonb) into v_out
    from claimed c join app.connect_account a on a.party_id = c.party_id left join app.payment s on s.id = c.source_payment;
  return v_out;
end $$;
create function app.payout_sent(p_id uuid, p_transfer text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce(p_transfer, '') = '' then raise exception 'A sent payout needs its transfer id.' using errcode = '22023'; end if;
  update app.payout set status = 'sent', transfer_id = p_transfer, sent_at = now(), error = null, updated_at = now() where id = p_id and status = 'sending';
  if not found and not exists (select 1 from app.payout where id = p_id and transfer_id = p_transfer) then raise exception 'This payout was not being sent.' using errcode = '22023'; end if;
end $$;
-- A try that failed: back to pending an hour later; after 5 tries it stops and staff decide.
create function app.payout_failed(p_id uuid, p_error text) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_status text;
begin
  update app.payout set status = case when attempts >= 5 then 'failed' else 'pending' end, eligible_at = greatest(eligible_at, now() + interval '1 hour'),
      error = left(p_error, 300), claimed_at = null, updated_at = now()
    where id = p_id and status = 'sending' returning status into v_status;
  return v_status;
end $$;
-- Staff stop a payout (a complaint, a claim) or let it go again; a failed one is put back in the queue the same way.
create function app.payout_hold(p_staff uuid, p_id uuid, p_hold boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff where id = p_staff and active and (owner or role in ('admin', 'ops'))) then raise exception 'This is for operations staff.' using errcode = '42501'; end if;
  if p_hold then
    update app.payout set status = 'held', held_by = p_staff, hold_reason = left(p_reason, 300), updated_at = now() where id = p_id and status in ('pending', 'failed');
  else
    update app.payout set status = 'pending', attempts = 0, error = null, held_by = null, hold_reason = null, updated_at = now() where id = p_id and status in ('held', 'failed');
  end if;
  if not found then raise exception 'This payout cannot be changed now.' using errcode = '22023'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, case when p_hold then 'payout.hold' else 'payout.release' end, p_id::text, jsonb_build_object('reason', p_reason));
end $$;
create function app.payout_cancel(p_staff uuid, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff where id = p_staff and active and (owner or role = 'admin')) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  update app.payout set status = 'canceled', hold_reason = left(p_reason, 300), updated_at = now() where id = p_id and status in ('pending', 'held', 'failed');
  if not found then raise exception 'A payout that was sent cannot be cancelled. Reverse its transfer.' using errcode = '22023'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'payout.cancel', p_id::text, jsonb_build_object('reason', p_reason));
end $$;
-- transfer.created / updated / reversed. p: transfer_id, amount_reversed, reversed, payout_id (the transfer's metadata).
create function app.payout_transfer_event(p jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  -- the webhook can arrive before the tick wrote the transfer id: the payout is found by the id in the transfer's metadata
  update app.payout set transfer_id = p ->> 'transfer_id', status = 'sent', sent_at = coalesce(sent_at, now()), updated_at = now()
    where id::text = p ->> 'payout_id' and status = 'sending' and transfer_id is null;
  update app.payout set reversed_cents = least(amount_cents, coalesce((p ->> 'amount_reversed')::bigint, 0)),
      status = case when coalesce((p ->> 'reversed')::boolean, false) or coalesce((p ->> 'amount_reversed')::bigint, 0) >= amount_cents then 'reversed' else status end, updated_at = now()
    where transfer_id = p ->> 'transfer_id' and coalesce((p ->> 'amount_reversed')::bigint, 0) > reversed_cents;
end $$;

-- Nothing here is reachable from a browser role. The server role reads the tables and writes through the functions.
do $$
declare t text; f regprocedure;
begin
  foreach t in array array['payment_customer', 'payment', 'payment_part', 'payment_event', 'payment_request', 'manual_payment_limit', 'payment_unlinked', 'payment_dispute', 'connect_account', 'payout'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on app.%I to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['payment_event_once', 'payment_customer_set', 'payment_status_of', 'payment_record', 'payment_intent_event', 'hold_captured', 'hold_released',
              'holds_expiring', 'refund_event', 'dispute_event', 'payreq_create', 'payreq_facts', 'payreq_attach', 'payreq_cancel', 'payreq_settle', 'manual_payment_limit_set', 'manual_payment_record',
              'payment_unlinked_list', 'payment_unlinked_resolve', 'connect_account_sync', 'payout_queue', 'payout_claim', 'payout_sent', 'payout_failed', 'payout_hold', 'payout_cancel', 'payout_transfer_event']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ================================================================== Ajar
insert into app.setting (key, value, label, grp, is_public) values
  ('pay_link_hours', '72', 'Hours a renter has to pay an accepted rental before staff are told', 'payments', true),
  ('payout_auto', 'true', 'Pay listers by themselves when a rental closes (off: listers ask for a withdrawal)', 'payouts', true),
  ('payout_min_cents', '0', 'Smallest balance a lister can withdraw (cents)', 'payouts', true),
  ('payout_min_days', '0', 'Fewest days between two withdrawals of one lister', 'payouts', true),
  ('refund_admin_above_cents', '20000', 'A refund above this amount (cents) needs an Admin', 'payments', false),
  ('deposit_hold_hour', '7', 'Hour of the pickup day (Toronto time) from which the deposit hold is placed', 'payments', false);
alter table app.rent_request drop constraint rent_request_payment_mode_check;
alter table app.rent_request add constraint rent_request_payment_mode_check check (payment_mode in ('payment_by_link', 'card', 'manual'));
alter table app.rent_request
  add column paid_at timestamptz, add column payment_id uuid references app.payment (id), add column paid_notice_at timestamptz,
  add column deposit_payment_id uuid references app.payment (id), add column deposit_tried_at timestamptz, add column deposit_error text, add column deposit_released_at timestamptz,
  add column payout_id uuid references app.payout (id);
create index rent_request_payment on app.rent_request (payment_id);
create index rent_request_deposit_payment on app.rent_request (deposit_payment_id);
create index rent_request_payout on app.rent_request (payout_id);

-- A renter starts paying an accepted rental: one open pay link for the whole amount. The server made the token and
-- passes only its hash; an older open link for the same rental is closed.
create function app.api_pay_begin(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; r app.account; l app.listing; v_id uuid;
begin
  select * into v from app.rent_request where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') for update;
  if v.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if v.status <> 'accepted' then raise exception '%', case when v.status in ('confirmed', 'active', 'returned', 'closed') then 'This rental is already paid.' else 'This rental cannot be paid right now.' end using errcode = 'P0001'; end if;
  if coalesce(v.total_cents, 0) <= 0 then raise exception 'This rental has no amount to pay. Contact support.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  update app.payment_request set status = 'canceled' where reference = v.number and status = 'open';
  select * into r from app.account where id = v.renter_id; select * into l from app.listing where id = v.listing_id;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at)
    values (p ->> 'token_sha256', v.number, v.renter_id, 'charge', v.total_cents, left(l.title, 300), now() + interval '2 hours') returning id into v_id;
  return jsonb_build_object('payreq_id', v_id, 'reference', v.number, 'amount_cents', v.total_cents, 'currency', lower(v.currency), 'title', l.title,
    'party', jsonb_build_object('id', r.id, 'email', r.email, 'name', r.name), 'customer_id', (select customer_id from app.payment_customer where party_id = r.id));
end $$;
-- What the pay page shows for a link (the token is the key; no contact details of the lister).
create function app.api_pay_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('request_id', q.id, 'number', q.number, 'title', l.title, 'slug', l.slug, 'start_date', q.start_date, 'end_date', q.end_date, 'hours', q.hours, 'start_at', q.start_at, 'units', q.units, 'billable_days', q.billable_days,
    'subtotal_cents', q.subtotal_cents, 'renter_fee_cents', q.renter_fee_cents, 'tax_cents', q.tax_cents, 'total_cents', q.total_cents, 'deposit_cents', q.deposit_cents, 'currency', q.currency, 'status', q.status,
    'lister_terms', app.mask_contact(l.terms), 'renter_id', q.renter_id)
  from app.payment_request f join app.rent_request q on q.number = f.reference join app.listing l on l.id = q.listing_id where f.token_sha256 = p ->> 'token_sha256' $$;
-- A paid link books the rental at once: confirmed, the to-do closed. Runs for the pay page and for the webhook alike.
create function app.rental_paid() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' and new.kind = 'charge' then
    update app.rent_request set status = 'confirmed', paid_at = now(), payment_id = new.payment_id, payment_mode = 'card' where number = new.reference and status = 'accepted' returning * into v;
    if v.id is not null then
      update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
      perform app.act('request', 'Rental ' || v.number || ' was paid and is booked', '/staff/requests/' || v.id, 'paid', 'rent_request', v.id::text);
      perform app.live_bump(array['requests']);
    end if;
  end if;
  return new;
end $$;
create trigger payment_request_paid after update of status on app.payment_request for each row execute function app.rental_paid();
-- Staff still confirm by hand when the money came another way (cash, e-transfer): the rental is marked manual.
create or replace function app.rent_request_confirm(p_request uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; r app.account; l app.listing;
begin
  update app.rent_request set status = 'confirmed', payment_mode = 'manual', paid_notice_at = now() where id = p_request and status = 'accepted' returning * into v;
  if v.id is null then raise exception 'Only an accepted request can be confirmed.' using errcode = 'P0001'; end if;
  update app.payment_request set status = 'canceled' where reference = v.number and status = 'open';
  update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
  perform app.act('request', 'Rent request ' || v.number || ' was confirmed', '/staff/requests/' || v.id, 'confirmed', 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  select * into r from app.account where id = v.renter_id; select * into l from app.listing where id = v.listing_id;
  return jsonb_build_object('id', v.id, 'number', v.number, 'title', l.title, 'renter_email', r.email, 'renter_first', app.first_name(r.name), 'start_date', v.start_date, 'end_date', v.end_date);
end $$;

-- The tick's money work, as lists for the server (it talks to the processor) and results it reports back.
create function app.api_tick_money(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_notices jsonb := '[]'::jsonb; r record; v_now timestamp := now() at time zone 'America/Toronto'; v_min bigint := coalesce(app.setting_int('payout_min_cents'), 0); v_days integer := coalesce(app.setting_int('payout_min_days'), 0);
begin
  -- receipts and the lister's notice for rentals paid by card
  for r in update app.rent_request q set paid_notice_at = now() where q.paid_at is not null and q.paid_notice_at is null returning q.* loop
    v_notices := v_notices || (select jsonb_build_array(
      jsonb_build_object('code', 'renter_payment_receipt', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number, 'start_date', r.start_date, 'end_date', r.end_date,
        'subtotal_cents', r.subtotal_cents, 'renter_fee_cents', r.renter_fee_cents, 'tax_cents', r.tax_cents, 'total_cents', r.total_cents, 'deposit_cents', r.deposit_cents, 'currency', r.currency)),
      jsonb_build_object('code', 'lister_booking_confirmed', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'title', l.title, 'id', r.id, 'number', r.number, 'start_date', r.start_date, 'end_date', r.end_date,
        'lister_earnings_cents', r.lister_earnings_cents, 'currency', r.currency)))
      from app.account a, app.account o, app.listing l where a.id = r.renter_id and o.id = r.lister_id and l.id = r.listing_id);
  end loop;
  -- an accepted rental nobody paid: staff are told once
  for r in update app.rent_request q set waiting_alerted_at = now() where q.status = 'accepted' and q.paid_at is null and q.answered_at < now() - make_interval(hours => coalesce(app.setting_int('pay_link_hours'), 72))
           and (q.waiting_alerted_at is null or q.waiting_alerted_at < q.answered_at) returning q.id, q.number loop
    insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, 'payment_waiting', 'normal', 'Rental ' || r.number || ' is accepted and not paid', 'Remind the renter, or cancel it to free the days.', '/staff/requests/' || r.id, 'requests'
      from app.staff s where s.active and s.role in ('admin', 'support');
  end loop;
  -- automatic payouts: every closed, card-paid rental not yet in a payout, for listers who pass the withdrawal rules
  if app.setting_bool('payout_auto') then
    for r in select q.lister_id from app.rent_request q where q.status = 'closed' and q.payment_id is not null and q.payout_id is null and coalesce(q.lister_earnings_cents, 0) > 0 group by q.lister_id
             having sum(q.lister_earnings_cents) >= v_min
                and not exists (select 1 from app.payout o where o.party_id = q.lister_id and o.status <> 'canceled' and o.created_at > now() - make_interval(days => v_days) and v_days > 0) loop
      perform app.lister_withdraw(r.lister_id);
    end loop;
  end if;
  return jsonb_build_object('notices', v_notices,
    -- deposit holds to place now: confirmed, card on file, pickup today from the set hour (or an hourly start within 12 hours), not tried in the last 6 hours
    'holds', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'party_id', q.renter_id, 'amount_cents', q.deposit_cents, 'customer_id', c.customer_id, 'method_id', c.method_id)), '[]'::jsonb)
      from app.rent_request q join app.payment_customer c on c.party_id = q.renter_id
      where q.status = 'confirmed' and q.deposit_cents > 0 and q.deposit_payment_id is null and c.method_id is not null and (q.deposit_tried_at is null or q.deposit_tried_at < now() - interval '6 hours')
        and ((q.start_at is null and q.start_date = v_now::date and extract(hour from v_now) >= coalesce(app.setting_int('deposit_hold_hour'), 7)) or (q.start_at is not null and q.start_at between now() and now() + interval '12 hours'))),
    -- deposit holds to give back: the rental closed (the return window passed with no claim)
    'releases', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'intent_id', y.intent_id)), '[]'::jsonb)
      from app.rent_request q join app.payment y on y.id = q.deposit_payment_id where q.status in ('closed', 'cancelled') and q.deposit_released_at is null and y.status = 'authorized'));
end $$;
create function app.api_deposit_result(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; a app.account; l app.listing;
begin
  if coalesce((p ->> 'released')::boolean, false) then
    update app.rent_request set deposit_released_at = now() where id = app.uuid_of(p, 'id') returning * into v;
    select * into a from app.account where id = v.renter_id; select * into l from app.listing where id = v.listing_id;
    return jsonb_build_object('notice', jsonb_build_object('code', 'renter_deposit_released', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'number', v.number, 'id', v.id, 'deposit_cents', v.deposit_cents, 'currency', v.currency)));
  end if;
  if app.uuid_of(p, 'payment_id') is not null then
    update app.rent_request set deposit_payment_id = app.uuid_of(p, 'payment_id'), deposit_tried_at = now(), deposit_error = null where id = app.uuid_of(p, 'id');
    return jsonb_build_object('ok', true);
  end if;
  update app.rent_request set deposit_tried_at = now(), deposit_error = left(p ->> 'error', 300) where id = app.uuid_of(p, 'id') returning * into v;
  if v.id is null then return jsonb_build_object('ok', false); end if;
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('The deposit hold for ' || v.number || ' did not go through', 1, 'payment', 'deposit_failed', 'trust_safety', '/staff/requests/' || v.id, 'deposit:' || v.id)
    on conflict (subject) where done_at is null do nothing;
  select * into a from app.account where id = v.renter_id; select * into l from app.listing where id = v.listing_id;
  return jsonb_build_object('notice', jsonb_build_object('code', 'renter_deposit_declined', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'number', v.number, 'id', v.id, 'deposit_cents', v.deposit_cents, 'currency', v.currency)));
end $$;

-- ------------------------------------------------------------------ the lister's balance and withdrawals (YP-07)
-- pending: paid by card, not closed yet. available: closed and in no payout yet. withdrawn: in a payout.
create function app.lister_balance(p_lister uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'pending_cents', coalesce(sum(q.lister_earnings_cents) filter (where q.status in ('confirmed', 'active', 'returned')), 0),
    'available_cents', coalesce(sum(q.lister_earnings_cents) filter (where q.status = 'closed' and q.payout_id is null), 0),
    'withdrawn_cents', coalesce(sum(q.lister_earnings_cents) filter (where q.payout_id is not null and (select o.status from app.payout o where o.id = q.payout_id) <> 'canceled'), 0),
    'sent_cents', coalesce((select sum(o.amount_cents - o.reversed_cents) from app.payout o where o.party_id = p_lister and o.status = 'sent'), 0),
    'rows', coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'title', (select title from app.listing where id = q.listing_id), 'end_date', q.end_date, 'earnings_cents', q.lister_earnings_cents,
       'state', case when q.payout_id is not null then coalesce((select o.status from app.payout o where o.id = q.payout_id), 'pending') when q.status = 'closed' then 'available' else 'pending' end) order by q.end_date desc) filter (where true), '[]'::jsonb))
  from app.rent_request q where q.lister_id = p_lister and q.payment_id is not null and q.status in ('confirmed', 'active', 'returned', 'closed') $$;
-- Move the available balance into payouts (one per rental, so each is reconciled with its payment). The rules: a
-- connected payout account, the smallest withdrawal, the days between withdrawals.
create function app.lister_withdraw(p_lister uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_min bigint := coalesce(app.setting_int('payout_min_cents'), 0); v_days integer := coalesce(app.setting_int('payout_min_days'), 0); v_sum bigint; r record; v_payout uuid; n integer := 0; v_last timestamptz;
begin
  perform 1 from app.account where id = p_lister for update;
  select coalesce(sum(lister_earnings_cents), 0) into v_sum from app.rent_request where lister_id = p_lister and status = 'closed' and payment_id is not null and payout_id is null;
  if v_sum <= 0 then raise exception 'There is nothing to withdraw yet. Money becomes available when a rental closes.' using errcode = 'P0001'; end if;
  if v_sum < v_min then raise exception 'The smallest withdrawal is $%. Your available balance is $%.', trim(to_char(v_min / 100.0, 'FM999990.00')), trim(to_char(v_sum / 100.0, 'FM999990.00')) using errcode = 'P0001'; end if;
  select max(created_at) into v_last from app.payout where party_id = p_lister and status <> 'canceled';
  if v_days > 0 and v_last is not null and v_last > now() - make_interval(days => v_days) then
    raise exception 'You can withdraw once every % days. The next withdrawal is possible on %.', v_days, to_char((v_last + make_interval(days => v_days)) at time zone 'America/Toronto', 'FMMonth FMDD') using errcode = 'P0001';
  end if;
  for r in select * from app.rent_request where lister_id = p_lister and status = 'closed' and payment_id is not null and payout_id is null and coalesce(lister_earnings_cents, 0) > 0 order by closed_at loop
    v_payout := app.payout_queue(jsonb_build_object('party_id', p_lister, 'reference', r.number, 'source_payment', r.payment_id, 'amount_cents', r.lister_earnings_cents, 'currency', lower(r.currency), 'eligible_at', now()));
    update app.rent_request set payout_id = v_payout where id = r.id;
    n := n + 1;
  end loop;
  return jsonb_build_object('payouts', n, 'amount_cents', v_sum, 'account_ready', coalesce((select payouts_enabled from app.connect_account where party_id = p_lister), false));
end $$;
create function app.api_balance(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.lister_balance(app.uuid_of(p, 'account_id')) || jsonb_build_object(
    'account', (select jsonb_build_object('account_id', account_id, 'payouts_enabled', payouts_enabled, 'details_submitted', details_submitted, 'currently_due', currently_due) from app.connect_account where party_id = app.uuid_of(p, 'account_id')),
    'party', (select jsonb_build_object('id', id, 'email', email, 'name', name) from app.account where id = app.uuid_of(p, 'account_id')),
    'auto', app.setting_bool('payout_auto'), 'min_cents', coalesce(app.setting_int('payout_min_cents'), 0), 'min_days', coalesce(app.setting_int('payout_min_days'), 0)) $$;
create function app.api_withdraw(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.lister_withdraw(app.uuid_of(p, 'account_id')) $$;
-- payout notices for the tick (sent once)
alter table app.payout add column noticed_at timestamptz;
create function app.api_payout_notices(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.payout o set noticed_at = now() where o.status = 'sent' and o.noticed_at is null returning o.party_id, o.reference, o.amount_cents, o.currency)
  select jsonb_build_object('notices', (select coalesce(jsonb_agg(jsonb_build_object('code', 'lister_payout_sent', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'number', u.reference, 'amount_cents', u.amount_cents, 'currency', upper(u.currency)), 'party_id', a.id)), '[]'::jsonb)
    from u join app.account a on a.id = u.party_id)) $$;

-- ------------------------------------------------------------------ staff: the money of a rental, refunds, the deposit, payouts
create function app.d_money(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance', 'support', 'trust_safety');
  return jsonb_build_object(
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'reference', y.reference, 'kind', y.kind, 'method', y.method, 'status', y.status, 'amount_cents', y.amount_cents, 'captured_cents', y.captured_cents, 'refunded_cents', y.refunded_cents, 'card', y.card_brand || ' ' || y.card_last4,
        'created_at', y.created_at, 'disputed', y.disputed, 'request_id', (select id from app.rent_request where number = y.reference)) order by y.created_at desc), '[]'::jsonb)
      from (select * from app.payment where (p ->> 'reference' is null or reference = p ->> 'reference') order by created_at desc limit 200) y),
    'payouts', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'reference', o.reference, 'lister', a.name, 'lister_id', a.id, 'amount_cents', o.amount_cents, 'status', o.status, 'eligible_at', o.eligible_at, 'sent_at', o.sent_at, 'error', o.error, 'hold_reason', o.hold_reason,
        'account_ready', coalesce((select payouts_enabled from app.connect_account c where c.party_id = o.party_id), false)) order by o.created_at desc), '[]'::jsonb)
      from (select * from app.payout where (p ->> 'reference' is null or reference = p ->> 'reference') order by created_at desc limit 200) o join app.account a on a.id = o.party_id),
    'totals', jsonb_build_object('charged_cents', (select coalesce(sum(captured_cents - refunded_cents), 0) from app.payment where kind = 'charge' and status = 'succeeded'),
      'holds_cents', (select coalesce(sum(amount_cents), 0) from app.payment where kind = 'hold' and status = 'authorized'), 'paid_out_cents', (select coalesce(sum(amount_cents - reversed_cents), 0) from app.payout where status = 'sent'),
      'owed_cents', (select coalesce(sum(lister_earnings_cents), 0) from app.rent_request where status = 'closed' and payment_id is not null and payout_id is null) + (select coalesce(sum(amount_cents), 0) from app.payout where status in ('pending', 'sending', 'held', 'failed'))),
    'refund_admin_above_cents', app.setting_int('refund_admin_above_cents'));
end $$;
-- A refund is asked: who may, and how much. The server then asks the processor and records what it answers.
create function app.d_refund_begin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare y app.payment; v_amount bigint := round((p ->> 'amount')::numeric * 100)::bigint; v_limit bigint := coalesce(app.setting_int('refund_admin_above_cents'), 0);
begin
  perform app.need_role('admin', 'finance');
  select * into y from app.payment where id = app.uuid_of(p, 'id') and kind = 'charge' and status = 'succeeded';
  if y.id is null then raise exception 'That payment was not found, or it cannot be refunded.' using errcode = 'P0001'; end if;
  if v_amount is null or v_amount <= 0 or v_amount > y.captured_cents - y.refunded_cents then raise exception 'Refund up to $%.', trim(to_char((y.captured_cents - y.refunded_cents) / 100.0, 'FM999990.00')) using errcode = 'P0001'; end if;
  if v_amount > v_limit and not app.role_in('admin') then raise exception 'A refund above $% needs an Admin.', trim(to_char(v_limit / 100.0, 'FM999990.00')) using errcode = '42501'; end if;
  if length(btrim(coalesce(p ->> 'reason', ''))) < 3 then raise exception 'Write why this refund is made.' using errcode = 'P0001'; end if;
  return jsonb_build_object('payment_id', y.id, 'intent_id', y.intent_id, 'charge_id', y.charge_id, 'amount_cents', v_amount, 'reference', y.reference, 'key', 'refund:' || y.id || ':' || y.refunded_cents || ':' || v_amount);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Enter the amount to refund.' using errcode = 'P0001';
end $$;
create function app.d_deposit_release(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; y app.payment;
begin
  perform app.need_role('admin', 'finance');
  select * into v from app.rent_request where id = app.uuid_of(p, 'id');
  select * into y from app.payment where id = v.deposit_payment_id and status = 'authorized';
  if y.id is null then raise exception 'There is no deposit hold in place for this rental.' using errcode = 'P0001'; end if;
  if v.status not in ('returned', 'closed', 'cancelled') then raise exception 'The deposit is released after the item is returned.' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', v.id, 'intent_id', y.intent_id, 'number', v.number);
end $$;
create function app.d_payout_hold(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance');
  perform app.payout_hold(app.me(), app.uuid_of(p, 'id'), coalesce((p ->> 'hold')::boolean, true), p ->> 'reason');
  return jsonb_build_object('ok', true);
end $$;
create or replace function app.request_staff_json(q app.rent_request) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', q.id, 'number', q.number, 'status', q.status, 'start_date', q.start_date, 'end_date', q.end_date, 'days', q.days, 'units', q.units, 'hours', q.hours, 'start_at', q.start_at, 'subtotal_cents', q.subtotal_cents, 'currency', q.currency,
    'renter_fee_cents', q.renter_fee_cents, 'tax_cents', q.tax_cents, 'total_cents', q.total_cents, 'deposit_cents', q.deposit_cents, 'commission_bps', q.commission_bps, 'commission_cents', q.commission_cents, 'lister_earnings_cents', q.lister_earnings_cents, 'instant', q.instant,
    'payment_mode', q.payment_mode, 'paid_at', q.paid_at, 'payment_id', q.payment_id, 'deposit_state', (select status from app.payment where id = q.deposit_payment_id), 'deposit_error', q.deposit_error,
    'payout_state', (select status from app.payout where id = q.payout_id), 'created_at', q.created_at, 'answered_at', q.answered_at, 'answered_by', q.answered_by, 'assignee_staff_id', q.assignee_staff_id,
    'title', l.title, 'slug', l.slug, 'renter', jsonb_build_object('id', r.id, 'name', r.name, 'email', r.email, 'phone', r.phone), 'lister', jsonb_build_object('id', o.id, 'name', o.name, 'email', o.email, 'phone', o.phone))
  from app.listing l, app.account r, app.account o where l.id = q.listing_id and r.id = q.renter_id and o.id = q.lister_id $$;
-- what the hub reads: money taken and still owed
create or replace function app.order_row(q app.rent_request) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', q.id::text, 'kind', 'rental', 'number', q.number, 'status', q.status, 'status_group', app.status_group(q.status), 'placed_at', q.created_at,
    'starts_at', coalesce(q.start_at, q.start_date::timestamp at time zone 'America/Toronto'), 'ends_at', coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto'), 'customer_id', q.renter_id::text,
    'customer_name', (select app.first_name(name) from app.account where id = q.renter_id), 'total_cents', coalesce(q.total_cents, q.subtotal_cents),
    'paid_cents', coalesce((select y.captured_cents - y.refunded_cents from app.payment y where y.id = q.payment_id), 0),
    'balance_cents', case when q.status = 'accepted' then coalesce(q.total_cents, q.subtotal_cents) else 0 end, 'currency', q.currency, 'assignee_staff_id', q.assignee_staff_id::text, 'url', '/staff/requests/' || q.id) $$;

insert into app.api_allow (name) select unnest(array['pay_begin', 'pay_view', 'tick_money', 'deposit_result', 'balance', 'withdraw', 'payout_notices']);
insert into app.door_allow (call, name) values ('staff_read', 'money'), ('staff_do', 'refund_begin'), ('staff_do', 'deposit_release'), ('staff_do', 'payout_hold');
insert into app.owner_step (code, title, how, sort) values
  ('stripe', 'Stripe account for Ajar with Connect', 'Create the Stripe account for Ajar, switch Connect on (Express), and put PAYMENTS_PROVIDER=stripe, STRIPE_SECRET_KEY (a restricted live key), STRIPE_WEBHOOK_SECRET and NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY in the server env file. Webhook address: https://ajar.rent/api/webhooks/stripe.', 125);
select app.posture(array['payment_customer', 'payment', 'payment_part', 'payment_event', 'payment_request', 'manual_payment_limit', 'payment_unlinked', 'payment_dispute', 'connect_account', 'payout']);
-- the server reads the kit's payment tables (the kit's rule: read the tables, write through the functions)
grant select on app.payment_customer, app.payment, app.payment_part, app.payment_event, app.payment_request, app.manual_payment_limit, app.payment_unlinked, app.payment_dispute, app.connect_account, app.payout to service_role;
update app.schema_marker set version = 21, applied_at = now();
