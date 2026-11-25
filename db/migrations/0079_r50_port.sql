-- Release 50 port. Card processor seam (from the reference platform hotfix 3650 and release 50: 3650_hotfix_card_off, 3710_r50_helcim),
-- and Book instantly or Request to book (3900).
-- PAYMENTS_PROVIDER picks helcim, stripe, off or fake; a processor with a key missing is off and the pay pages show
-- Interac e-Transfer steps instead of a card form. This migration adds the Helcim store (the kit's helcim.sql.tmpl as it
-- is, kit payments/helcim.ts keeps one row per payment there) and the e-Transfer email the steps show (Settings).
-- Changed for Ajar: the e-Transfer email is a public setting (the pay page reads it from the site boot).

-- Helcim as the card processor (kit/payments helcim.ts; reference platform release 50). After payments.sql.tmpl.
-- Helcim has no PaymentIntent, so the adapter keeps one row per payment here, in Stripe's words, and the call results it
-- must not repeat (Helcim keeps an idempotency key only 5 minutes; these are kept for good). The rows hold no card
-- number: the brand, the last four digits and Helcim's card token. The checkout session's secret token is kept only
-- until the payment is settled (it checks the modal's answer). The server role only reads; it writes through the
-- functions below.

create table app.helcim_intent (
  id                     text primary key check (id ~ '^hc_[a-z0-9]{24}$'),
  key                    text not null unique check (length(key) between 1 and 300),
  checkout_token         text unique,
  transaction_id         bigint unique,
  capture_transaction_id bigint unique,
  customer_code          text,
  amount_cents           bigint not null check (amount_cents >= 0),
  status                 text not null check (status in ('requires_payment_method', 'requires_capture', 'succeeded', 'canceled')),
  created_ms             bigint not null,
  row                    jsonb not null,
  updated_at             timestamptz not null default now()
);
create index helcim_intent_open on app.helcim_intent (customer_code, amount_cents, created_ms) where status = 'requires_payment_method';

create table app.helcim_call (
  key        text primary key check (length(key) between 1 and 400),
  result     jsonb not null,
  created_at timestamptz not null default now()
);

create function app.helcim_intent_put(p_row jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_status text := p_row ->> 'status';
begin
  if coalesce(p_row ->> 'id', '') !~ '^hc_[a-z0-9]{24}$' then raise exception 'A Helcim payment needs its hc_ id.' using errcode = '22023'; end if;
  if v_status not in ('requires_payment_method', 'requires_capture', 'succeeded', 'canceled') then raise exception 'Unknown payment status.' using errcode = '22023'; end if;
  -- the session's secret checks the modal's answer only: dropped once the payment has left the checkout
  if v_status <> 'requires_payment_method' then p_row := jsonb_set(p_row, '{secretToken}', 'null'::jsonb); end if;
  insert into app.helcim_intent (id, key, checkout_token, transaction_id, capture_transaction_id, customer_code, amount_cents, status, created_ms, row)
  values (p_row ->> 'id', p_row ->> 'key', nullif(p_row ->> 'checkoutToken', ''), (p_row ->> 'transactionId')::bigint, (p_row ->> 'captureTransactionId')::bigint,
    nullif(p_row ->> 'customerCode', ''), (p_row ->> 'amountCents')::bigint, v_status, (p_row ->> 'createdAt')::bigint, p_row)
  on conflict (id) do update set checkout_token = excluded.checkout_token, transaction_id = excluded.transaction_id, capture_transaction_id = excluded.capture_transaction_id,
    customer_code = excluded.customer_code, amount_cents = excluded.amount_cents, status = excluded.status, row = excluded.row, updated_at = now();
end $$;

create function app.helcim_intent_find(p_by text, p_value text) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select h.row from app.helcim_intent h
   where case p_by when 'id' then h.id = p_value when 'key' then h.key = p_value when 'checkout' then h.checkout_token = p_value
                   when 'transaction' then p_value ~ '^[0-9]{1,18}$' and (h.transaction_id = p_value::bigint or h.capture_transaction_id = p_value::bigint) else false end
   limit 1
$$;

create function app.helcim_intent_open(p_customer text, p_amount bigint, p_since_ms bigint) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(h.row order by h.created_ms desc), '[]'::jsonb) from app.helcim_intent h
   where h.status = 'requires_payment_method' and h.amount_cents = p_amount and coalesce(h.customer_code, '') = coalesce(p_customer, '') and h.created_ms >= p_since_ms
$$;

create function app.helcim_call_get(p_key text) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$ select result from app.helcim_call where key = p_key $$;

create function app.helcim_call_put(p_key text, p_result jsonb) returns void
language sql security definer set search_path = app, pg_temp as $$
  insert into app.helcim_call (key, result) values (p_key, p_result) on conflict (key) do nothing
$$;

do $$
declare t text; f regprocedure;
begin
  foreach t in array array['helcim_intent', 'helcim_call'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on app.%I to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['helcim_intent_put', 'helcim_intent_find', 'helcim_intent_open', 'helcim_call_get', 'helcim_call_put']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- starts as the support email (an Admin changes it in Settings to the bank's e-Transfer address)
insert into app.setting (key, value, label, grp, is_public)
select 'etransfer_email', coalesce((select value from app.setting where key = 'support_email'), '""'::jsonb), 'Interac e-Transfer email shown on the pay page while card payments are off', 'money', true
on conflict (key) do nothing;

-- ------------------------------------------------------------------ Book instantly or Request to book (3900)
-- On a listing with instant book the renter chooses. Book instantly still needs what it needed (instant book on for the
-- listing and site, a confirmed email, one finished rental); when those are missing the request goes to the lister as
-- a request and says why. The choice is kept on the request (null for older requests and listings without instant book).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table app.rent_request
  add column book_choice      text check (book_choice in ('instant', 'request')),
  add column book_choice_note text check (length(book_choice_note) <= 300);

select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure,
  $o$v_instant := l.instant_book and app.setting_bool('instant_book_on') and r.email_verified_at is not null$o$,
  $n$v_instant := l.instant_book and app.setting_bool('instant_book_on') and coalesce(p ->> 'how', 'instant') <> 'request' and r.email_verified_at is not null$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure,
  $o$  perform app.live_bump(array['requests']);$o$,
  $n$  if l.instant_book and app.setting_bool('instant_book_on') then
    update app.rent_request set book_choice = case when p ->> 'how' = 'request' then 'request' else 'instant' end,
      book_choice_note = case when coalesce(p ->> 'how', 'instant') <> 'request' and not v_instant
        then 'Asked to book instantly. Book instantly needs a confirmed email and one finished rental on Ajar, so it was sent as a request.' end
    where id = v.id;
  end if;
  perform app.live_bump(array['requests']);$n$);
select pg_temp.patch_fn('app.request_staff_json(app.rent_request)'::regprocedure,
  $o$  select jsonb_build_object('id', q.id,$o$,
  $n$  select jsonb_build_object('book_choice', q.book_choice, 'book_choice_note', q.book_choice_note) || jsonb_build_object('id', q.id,$n$);

update app.schema_marker set version = 79, applied_at = now();
