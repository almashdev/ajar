-- 0135 Gift cards. A member buys a card for an amount, pays on the usual pay page (card or e-Transfer), and the person it
-- is for gets the code by email on the day the buyer picks. The code adds its whole value to that member's wallet, once;
-- the wallet is spent first at checkout. A gift card sold for money never expires (Ontario) and no tax is charged on the
-- sale: tax is in the rental it later pays for. The books hold it as gift cards outstanding (2350) until it is used.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
insert into app.setting (key, value, label, grp, is_public) values
  ('gift_cards_on', 'true', 'Gift cards: members may buy them', 'rentals', true),
  ('gift_card_min_cents', '2500', 'Gift cards: smallest amount (cents)', 'rentals', true),
  ('gift_card_max_cents', '50000', 'Gift cards: largest amount (cents)', 'rentals', true),
  ('gift_card_presets_cents', '[5000, 10000, 20000]', 'Gift cards: the amounts offered (cents)', 'rentals', true);
insert into app.ledger_account (code, name, type) select '2350', 'Gift cards not used yet', type from app.ledger_account where code = '2300';

create table app.gift_card (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique check (code ~ '^AJAR-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'),
  purchase_id     uuid not null unique references app.purchase (id),
  buyer_id        uuid not null references app.account (id),
  amount_cents    integer not null check (amount_cents > 0),
  recipient_name  text not null check (length(btrim(recipient_name)) between 1 and 80),
  recipient_email text not null check (recipient_email = lower(recipient_email) and recipient_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  message         text check (length(message) <= 300),
  send_on         date not null,
  status          text not null default 'unpaid' check (status in ('unpaid', 'active', 'used', 'voided')),
  sent_at         timestamptz,
  used_by         uuid references app.account (id),
  used_at         timestamptz,
  wallet_entry_id uuid unique references app.wallet_entry (id),
  voided_by       uuid references app.staff (id),
  void_reason     text check (length(void_reason) between 3 and 300),
  created_at      timestamptz not null default now(),
  check ((status = 'used') = (used_by is not null and used_at is not null and wallet_entry_id is not null)),
  check ((status = 'voided') = (voided_by is not null and void_reason is not null))
);
create index gift_card_buyer on app.gift_card (buyer_id, created_at desc);
create index gift_card_used_by on app.gift_card (used_by);
create index gift_card_voided_by on app.gift_card (voided_by);
create index gift_card_to_send on app.gift_card (send_on) where status = 'active' and sent_at is null;
comment on table app.gift_card is 'A gift card a member bought. Its whole value goes to one wallet, once. It never expires.';

-- twelve letters and numbers without the ones people mix up, from the system's own random source
create function app.gift_code() returns text language plpgsql volatile security definer set search_path = app, pg_temp as $$
declare a constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; v text := '';
begin
  b := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  -- bytes 6 and 8 of a uuid are not fully random and are skipped; 32 letters, so five bits of each byte are used
  for i in 0..31 loop
    if i % 16 not in (6, 8) and length(v) < 12 then v := v || substr(a, (get_byte(b, i) & 31) + 1, 1); end if;
  end loop;
  return 'AJAR-' || substr(v, 1, 4) || '-' || substr(v, 5, 4) || '-' || substr(v, 9, 4);
end $$;

alter table app.purchase drop constraint purchase_kind_check;
alter table app.purchase add constraint purchase_kind_check check (kind in ('ad_topup', 'featured', 'store_plan', 'lister_plan', 'gift_card'));
alter table app.wallet_entry drop constraint wallet_entry_kind_check;
alter table app.wallet_entry add constraint wallet_entry_kind_check check (kind in ('refund', 'gift', 'reimbursement', 'spent', 'returned', 'adjust', 'gift_card'));

create function app.api_gift_card_begin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; u app.purchase; g app.gift_card; v_cents integer := app.cents_of(p ->> 'amount'); v_min integer := app.setting_int('gift_card_min_cents'); v_max integer := app.setting_int('gift_card_max_cents');
  v_on date; v_today date := (now() at time zone 'America/Toronto')::date; v_req uuid; v_email text := lower(btrim(coalesce(p ->> 'recipient_email', '')));
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.suspended_at is not null then raise exception 'Sign in to buy a gift card.' using errcode = 'P0001'; end if;
  if a.email_verified_at is null then raise exception 'Confirm your email first. The button is in the email we sent you.' using errcode = 'P0001'; end if;
  if not app.setting_bool('gift_cards_on') or not app.setting_bool('wallet_on') then raise exception 'Gift cards are not sold right now.' using errcode = 'P0001'; end if;
  if v_cents is null or v_cents not between v_min and v_max then raise exception 'A gift card is from $% to $%.', v_min / 100, v_max / 100 using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'recipient_name', ''))) not between 1 and 80 then raise exception 'Write who it is for.' using errcode = 'P0001'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then raise exception 'Enter the email address of the person it is for.' using errcode = 'P0001'; end if;
  begin v_on := coalesce(nullif(p ->> 'send_on', '')::date, v_today); exception when others then raise exception 'Choose the day to send it.' using errcode = 'P0001'; end;
  if v_on < v_today or v_on > v_today + 365 then raise exception 'Choose a day from today to a year from now.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  insert into app.purchase (account_id, kind, title, amount_cents) values (a.id, 'gift_card', 'Gift card for ' || left(btrim(p ->> 'recipient_name'), 80), v_cents) returning * into u;
  insert into app.gift_card (code, purchase_id, buyer_id, amount_cents, recipient_name, recipient_email, message, send_on)
    values (app.gift_code(), u.id, a.id, v_cents, btrim(p ->> 'recipient_name'), v_email, nullif(app.mask_contact(btrim(left(coalesce(p ->> 'message', ''), 300))), ''), v_on) returning * into g;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at)
    values (p ->> 'token_sha256', u.number, a.id, 'charge', v_cents, u.title, now() + interval '2 hours') returning id into v_req;
  return jsonb_build_object('payreq_id', v_req, 'reference', u.number, 'amount_cents', v_cents, 'currency', lower(u.currency), 'title', u.title,
    'party', jsonb_build_object('id', a.id, 'email', a.email, 'name', a.name), 'customer_id', (select customer_id from app.payment_customer where party_id = a.id));
end $$;
-- paid: the card works from now on
select pg_temp.patch_fn('app.purchase_settle(uuid,text,uuid)'::regprocedure, $o$  if u.kind in ('store_plan', 'lister_plan') then$o$,
  $n$  if u.kind = 'gift_card' then update app.gift_card set status = 'active' where purchase_id = u.id and status = 'unpaid'; end if;
  if u.kind in ('store_plan', 'lister_plan') then$n$);

-- add a code to my wallet: the whole value, once, whoever asks first
create function app.api_gift_card_use(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; g app.gift_card; v_code text := upper(regexp_replace(coalesce(p ->> 'code', ''), '[^A-Za-z0-9]', '', 'g')); w uuid;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.suspended_at is not null then raise exception 'Sign in to use a gift card.' using errcode = 'P0001'; end if;
  if a.email_verified_at is null then raise exception 'Confirm your email first, then add the code.' using errcode = 'P0001'; end if;
  if v_code like 'AJAR%' and length(v_code) = 16 then v_code := substr(v_code, 5); end if;
  select * into g from app.gift_card where code = 'AJAR-' || substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9) for update;
  if g.id is null or g.status = 'unpaid' then raise exception 'That code was not found. Check it and try again.' using errcode = 'P0001'; end if;
  if g.status = 'used' then raise exception '%', case when g.used_by = a.id then 'You added this card already. It is in your wallet.' else 'This card was already used.' end using errcode = 'P0001'; end if;
  if g.status = 'voided' then raise exception 'This card is not valid any more. Contact our team.' using errcode = 'P0001'; end if;
  -- a card whose payment is disputed or was given back does not become credit
  if exists (select 1 from app.purchase u join app.payment y on y.id = u.payment_id where u.id = g.purchase_id and (y.disputed or y.refunded_cents > 0 or y.status <> 'succeeded')) then
    raise exception 'This card cannot be used right now. Contact our team.' using errcode = 'P0001'; end if;
  w := app.wallet_add(a.id, g.amount_cents, 'gift_card', 'Gift card ending ' || right(g.code, 4), null, null, null, true);
  update app.gift_card set status = 'used', used_by = a.id, used_at = now(), wallet_entry_id = w where id = g.id;
  return jsonb_build_object('amount_cents', g.amount_cents, 'balance_cents', app.wallet_balance(a.id));
end $$;
create function app.api_gift_cards(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('gift_cards_on') and app.setting_bool('wallet_on'), 'balance_cents', app.wallet_balance(app.uuid_of(p, 'account_id')),
    'bought', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'for', g.recipient_name, 'email', g.recipient_email, 'amount_cents', g.amount_cents, 'code', g.code, 'status', g.status, 'send_on', g.send_on, 'sent_at', g.sent_at, 'used_at', g.used_at) order by g.created_at desc), '[]'::jsonb)
      from app.gift_card g where g.buyer_id = app.uuid_of(p, 'account_id') and g.status <> 'unpaid')) $$;
-- the emails: the code to the person it is for on the chosen day, once. The buyer's receipt goes with the other purchases.
create function app.api_gift_cards_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  with g as (update app.gift_card x set sent_at = now() where x.id in (select id from app.gift_card where status = 'active' and sent_at is null and send_on <= (now() at time zone 'America/Toronto')::date order by send_on limit 50 for update skip locked) returning x.*)
  select coalesce(jsonb_agg(jsonb_build_object('code', 'gift_card_received', 'to', jsonb_build_array(g.recipient_email),
      'data', jsonb_build_object('first', app.first_name(g.recipient_name), 'from', app.first_name(b.name), 'amount_cents', g.amount_cents, 'gift_code', g.code, 'message', g.message))), '[]'::jsonb) into v
    from g join app.account b on b.id = g.buyer_id;
  return jsonb_build_object('notices', v);
end $$;
select pg_temp.patch_fn('app.api_tick_sponsored(jsonb)'::regprocedure, $o$when 'featured' then 'lister_featured_receipt' else$o$, $n$when 'featured' then 'lister_featured_receipt' when 'gift_card' then 'gift_card_receipt' else$n$);

-- staff: what is outstanding; void a card that was not used (its money is given back by hand or from the purchase)
create function app.d_gift_cards(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance', 'support');
  return jsonb_build_object('outstanding_cents', (select coalesce(sum(amount_cents), 0) from app.gift_card where status = 'active'), 'sold_cents', (select coalesce(sum(amount_cents), 0) from app.gift_card where status in ('active', 'used')),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'last4', right(g.code, 4), 'number', u.number, 'buyer', b.name, 'for', g.recipient_name, 'amount_cents', g.amount_cents, 'status', g.status, 'send_on', g.send_on, 'sent_at', g.sent_at, 'used_by', x.name, 'used_at', g.used_at, 'void_reason', g.void_reason) order by g.created_at desc), '[]'::jsonb)
      from (select * from app.gift_card where status <> 'unpaid' order by created_at desc limit 200) g join app.purchase u on u.id = g.purchase_id join app.account b on b.id = g.buyer_id left join app.account x on x.id = g.used_by));
end $$;
create function app.d_gift_card_void(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare g app.gift_card; u app.purchase;
begin
  perform app.need_role('admin', 'finance');
  if length(btrim(coalesce(p ->> 'reason', ''))) < 3 then raise exception 'Write why the card is cancelled.' using errcode = 'P0001'; end if;
  update app.gift_card set status = 'voided', voided_by = app.me(), void_reason = left(btrim(p ->> 'reason'), 300) where id = app.uuid_of(p, 'id') and status = 'active' returning * into g;
  if g.id is null then raise exception 'Only a card nobody has used can be cancelled.' using errcode = 'P0001'; end if;
  select * into u from app.purchase where id = g.purchase_id;
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Give $' || trim(to_char(g.amount_cents / 100.0, 'FM999999990.00')) || ' back for cancelled gift card ' || u.number, 1, 'payment', 'refund_by_hand', 'finance', '/staff/money', 'gift-void:' || g.id)
    on conflict (subject) where done_at is null do nothing;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'gift_card.void', g.id::text, jsonb_build_object('number', u.number, 'amount_cents', g.amount_cents, 'reason', g.void_reason));
  return jsonb_build_object('ok', true);
end $$;

-- the books: sold = owed to whoever uses it (no revenue, no tax); used = moved to that member's wallet
select pg_temp.patch_fn('app.ledger_parts(text,text)'::regprocedure, $o$    if u.id is null then return null; end if;
    v_tax :=$o$, $n$    if u.id is null then return null; end if;
    if u.kind = 'gift_card' then return jsonb_build_array(jsonb_build_object('a', '2350', 'cents', u.amount_cents)); end if;
    v_tax :=$n$);
select pg_temp.patch_fn('app.ledger_wallet(app.wallet_entry)'::regprocedure, $o$  else
    v_lines := jsonb_build_array(jsonb_build_object('a', '5020'$o$, $n$  elsif w.kind = 'gift_card' then
    v_lines := jsonb_build_array(jsonb_build_object('a', '2350', 'cents', v_amt), jsonb_build_object('a', '2300', 'party', w.account_id, 'cents', -v_amt));
  else
    v_lines := jsonb_build_array(jsonb_build_object('a', '5020'$n$);

insert into app.api_allow (name) values ('gift_card_begin'), ('gift_card_use'), ('gift_cards'), ('gift_cards_due');
insert into app.door_allow (call, name) values ('staff_read', 'gift_cards'), ('staff_do', 'gift_card_void');
insert into app.door_area (name, area) values ('gift_cards', 'payments'), ('gift_card_void', 'payments');
alter table app.gift_card enable row level security;
revoke all on app.gift_card from public, anon, authenticated, service_role;
-- new functions are reached only through app.api and app.door
do $$ declare r record; begin
  for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and (p.proacl is null or has_function_privilege('anon', p.oid, 'execute')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', r.f);
  end loop;
end $$;
update app.schema_marker set version = 135, applied_at = now();
