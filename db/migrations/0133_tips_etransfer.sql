-- 0133 Money that arrived but was not credited.
-- 1. A tip after the rental that the renter replaced: the old pay link stayed open for two hours, and paying it settled the
--    card but left the tip cancelled, so the lister was never credited. The old link now closes with the old tip, and a tip
--    whose link was paid is credited once, whatever its state. Tips already lost this way are credited here.
-- 2. Cards off (e-Transfer instead of a card): Finance had no screen to record the transfer, so a rental confirmed by hand
--    never reached the lister's balance. Finance now records the exact amount against the waiting reference, once, and it
--    books the same way a card payment does. The payer can say "I sent it", which gives Finance a to-do.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. tips. The link is closed first: a settlement running at the same moment finishes before the tip is looked at.
select pg_temp.patch_fn('app.api_tip_set(jsonb)'::regprocedure, $o$  update app.tip set status = 'cancelled' where request_id = q.id and status = 'open';$o$,
  $n$  update app.payment_request set status = 'canceled' where status = 'open' and reference in (select number from app.tip where request_id = q.id and status = 'open');
  update app.tip set status = 'cancelled' where request_id = q.id and status = 'open';$n$);
select pg_temp.patch_fn('app.tip_paid()'::regprocedure, $o$where number = new.reference and status = 'open' returning$o$,
  $n$where number = new.reference and status in ('open', 'cancelled') and payment_id is null and new.payment_id is not null returning$n$);
-- one payment is one tip
create unique index tip_one_payment on app.tip (payment_id) where payment_id is not null;
-- tips lost before this: credited when nothing of the payment went back; otherwise Finance looks at them
insert into app.todo (title, priority, source, kind, role, url, subject)
  select 'Check tip ' || t.number || ': it was paid on a replaced link and part of the payment went back', 1, 'payment', 'tip_check', 'finance', '/staff/money', 'tip-check:' || t.id
    from app.tip t join app.payment_request f on f.reference = t.number and f.status = 'paid' join app.payment y on y.id = f.payment_id
   where t.status = 'cancelled' and t.payment_id is null and (y.refunded_cents > 0 or y.disputed or y.status <> 'succeeded')
  on conflict (subject) where done_at is null do nothing;
update app.tip t set status = 'paid', paid_at = coalesce(f.settled_at, now()), payment_id = y.id
  from app.payment_request f join app.payment y on y.id = f.payment_id
 where f.reference = t.number and f.status = 'paid' and t.status = 'cancelled' and t.payment_id is null and y.status = 'succeeded' and y.refunded_cents = 0 and not y.disputed and y.captured_cents = t.cents;

-- 2. e-Transfers
alter table app.payment add column bank_ref text check (bank_ref is null or length(bank_ref) between 4 and 40);
create unique index payment_bank_ref on app.payment (upper(bank_ref)) where bank_ref is not null;
alter table app.payment_request add column sent_at timestamptz;
comment on column app.payment.bank_ref is 'The bank''s own number of an e-Transfer, so one transfer is never recorded twice';
comment on column app.payment_request.sent_at is 'The payer said the e-Transfer was sent';
-- the owner may record any amount; these are the limits for the two roles that take money in
insert into app.manual_payment_limit (role, max_cents) values ('admin', 1000000), ('finance', 500000) on conflict (role) do nothing;

-- a rental or cart paid by hand is not a card payment: a later refund is a to-do for Finance, never a card refund
select pg_temp.patch_fn('app.rental_paid()'::regprocedure, $o$payment_mode = 'card' where$o$, $n$payment_mode = case when (select kind from app.payment where id = new.payment_id) = 'manual' then 'manual' else 'card' end where$n$);
select pg_temp.patch_fn('app.cart_paid()'::regprocedure, $o$payment_mode = 'card',$o$, $n$payment_mode = case when (select kind from app.payment where id = new.payment_id) = 'manual' then 'manual' else 'card' end,$n$);
select pg_temp.patch_fn('app.cart_paid()'::regprocedure, $o$      elsif new.payment_id is not null then$o$, $n$      elsif (select kind from app.payment where id = new.payment_id) = 'manual' then
        insert into app.todo (title, priority, source, kind, role, url, subject)
          select 'Give $' || trim(to_char(cl.total_cents / 100.0, 'FM999999990.00')) || ' back by hand: rental ' || q.number || ' was no longer waiting when cart ' || c.number || ' was paid', 1, 'payment', 'refund_by_hand', 'finance', '/staff/requests/' || q.id, 'refund_hand:' || q.id
            from app.cart_line cl where cl.cart_id = c.id and cl.request_id = q.id
          on conflict (subject) where done_at is null do nothing;
      elsif new.payment_id is not null then$n$);
-- what the renter still has paid on a rental: its own payments, and its share of a cart paid by hand
create or replace function app.kept_cents(q app.rent_request) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(sum(x.captured_cents - x.refunded_cents), 0)::bigint
       + coalesce((select least(q.total_cents, y.captured_cents - y.refunded_cents) from app.payment y where y.id = q.payment_id and y.kind = 'manual' and y.reference <> q.number), 0)::bigint
    from app.payment x where x.reference = q.number and x.kind in ('charge', 'manual') and x.status = 'succeeded' $$;
select pg_temp.patch_fn('app.d_money(jsonb)'::regprocedure, $o$from app.payment where kind = 'charge' and status = 'succeeded')$o$, $n$from app.payment where kind in ('charge', 'manual') and status = 'succeeded')$n$);

-- the payer says the transfer is sent: Finance gets one to-do and the link waits three days
create function app.api_etransfer_sent(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare f app.payment_request;
begin
  select * into f from app.payment_request where token_sha256 = p ->> 'token_sha256' for update;
  if f.id is null or f.kind <> 'charge' then raise exception 'This payment link is not valid.' using errcode = 'P0001'; end if;
  if f.status = 'paid' then return jsonb_build_object('ok', true, 'paid', true); end if;
  if f.status <> 'open' then raise exception 'This payment link has closed. Start again from your rental.' using errcode = 'P0001'; end if;
  if f.intent_id is not null then raise exception 'This link takes a card.' using errcode = 'P0001'; end if;
  update app.payment_request set sent_at = coalesce(sent_at, now()), expires_at = greatest(expires_at, now() + interval '3 days') where id = f.id;
  insert into app.todo (title, priority, source, kind, role, url, subject)
    values ('Look for an e-Transfer of $' || trim(to_char(f.amount_cents / 100.0, 'FM999999990.00')) || ' for ' || f.reference || ' and record it', 1, 'payment', 'etransfer_sent', 'finance', '/staff/money', 'etransfer:' || f.reference)
    on conflict (subject) where done_at is null do nothing;
  return jsonb_build_object('ok', true, 'paid', false);
end $$;

-- the references waiting for an e-Transfer: the newest link of each, from the last 14 days, that no card is behind
create function app.d_etransfers(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance');
  return jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('reference', x.reference, 'what', x.reason, 'payer', a.name, 'amount_cents', x.amount_cents, 'sent_at', x.sent_at, 'created_at', x.created_at, 'plan', x.plan)
      order by x.sent_at desc nulls last, x.created_at desc), '[]'::jsonb)
    from (select distinct on (f.reference) f.* from app.payment_request f where f.created_at > now() - interval '14 days' order by f.reference, f.created_at desc) x left join app.account a on a.id = x.party_id
    where x.kind = 'charge' and x.status in ('open', 'expired') and x.intent_id is null));
end $$;

create function app.d_etransfer_record(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare f app.payment_request; q app.rent_request; v_ref text := upper(btrim(coalesce(p ->> 'reference', ''))); v_amount integer := app.cents_of(p ->> 'amount'); v_bank text := upper(regexp_replace(coalesce(p ->> 'bank_ref', ''), '\s', '', 'g')); v_pay uuid; v_cur text;
begin
  perform app.need_role('admin', 'finance');
  if v_ref !~ '^AJ[A-Z]?-[0-9]+$' then raise exception 'Type the reference from the transfer message, like AJ-1001.' using errcode = 'P0001'; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Enter the amount that arrived.' using errcode = 'P0001'; end if;
  if length(v_bank) not between 4 and 40 then raise exception 'Enter the bank''s reference number of the e-Transfer.' using errcode = 'P0001'; end if;
  if v_ref like 'AJ-%' then select * into q from app.rent_request where number = v_ref for update; end if;
  select * into f from app.payment_request where reference = v_ref and kind = 'charge' order by created_at desc limit 1 for update;
  if f.status = 'paid' or exists (select 1 from app.payment where reference = v_ref and kind in ('charge', 'manual') and status = 'succeeded') then raise exception '% is already paid.', v_ref using errcode = 'P0001'; end if;
  if exists (select 1 from app.payment where upper(bank_ref) = v_bank) then raise exception 'That e-Transfer is already recorded.' using errcode = 'P0001'; end if;
  -- an accepted rental whose renter paid without opening the pay page has no link: its whole total is due
  if q.status = 'accepted' and (f.id is null or f.status = 'canceled') then
    insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (encode(sha256(gen_random_uuid()::text::bytea), 'hex'), v_ref, q.renter_id, 'charge', q.total_cents, 'e-Transfer', now() + interval '1 hour') returning * into f;
  end if;
  if f.id is null or f.status not in ('open', 'expired') then raise exception '% is not waiting for a payment. Check the reference, or give the money back.', v_ref using errcode = 'P0001'; end if;
  if f.plan = 'monthly' then raise exception 'Monthly payments need a card. Ask the renter to pay in full.' using errcode = 'P0001'; end if;
  v_cur := coalesce(case when v_ref like 'AJ-%' then q.currency when v_ref like 'AJC-%' then (select currency from app.cart_checkout where number = v_ref) when v_ref like 'AJS-%' then (select currency from app.sale_order where number = v_ref)
    when v_ref like 'AJT-%' then (select currency from app.tip where number = v_ref) end, 'CAD');
  if upper(v_cur) <> 'CAD' then raise exception 'An Interac e-Transfer is in Canadian dollars and % is in %.', v_ref, v_cur using errcode = 'P0001'; end if;
  if v_amount <> f.amount_cents then
    raise exception '% is waiting for exactly $%. Record it only when that amount arrived; otherwise ask for the rest or give it back.', v_ref, trim(to_char(f.amount_cents / 100.0, 'FM999999990.00')) using errcode = 'P0001';
  end if;
  v_pay := app.manual_payment_record(app.me(), jsonb_build_object('reference', v_ref, 'party_id', f.party_id, 'method', 'etransfer', 'amount_cents', v_amount, 'note', 'e-Transfer ' || v_bank));
  update app.payment set bank_ref = v_bank where id = v_pay;
  -- from here it is a paid link: the same triggers that book a card payment book this one
  update app.payment_request set status = 'paid', settled_at = now(), payment_id = v_pay where id = f.id;
  if not (exists (select 1 from app.rent_request where payment_id = v_pay) or exists (select 1 from app.cart_checkout where payment_id = v_pay) or exists (select 1 from app.sale_order where payment_id = v_pay)
       or exists (select 1 from app.purchase where payment_id = v_pay) or exists (select 1 from app.tip where payment_id = v_pay)) then
    raise exception '% is no longer waiting for a payment. Give the money back.', v_ref using errcode = 'P0001';
  end if;
  update app.todo set done_at = now() where subject = 'etransfer:' || v_ref and done_at is null;
  perform app.live_bump(array['requests']);
  return jsonb_build_object('ok', true, 'reference', v_ref, 'payment_id', v_pay);
exception when unique_violation then raise exception 'That e-Transfer is already recorded.' using errcode = 'P0001';
end $$;

insert into app.api_allow (name) values ('etransfer_sent');
insert into app.door_allow (call, name) values ('staff_read', 'etransfers'), ('staff_do', 'etransfer_record');
insert into app.door_area (name, area) values ('etransfers', 'payments'), ('etransfer_record', 'payments');
revoke all on function app.api_etransfer_sent(jsonb), app.d_etransfers(jsonb), app.d_etransfer_record(jsonb), app.kept_cents(app.rent_request) from public, anon, authenticated;
-- new functions are reached only through app.api and app.door
do $$ declare r record; begin
  for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and (p.proacl is null or has_function_privilege('anon', p.oid, 'execute')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', r.f);
  end loop;
end $$;
update app.schema_marker set version = 133, applied_at = now();
