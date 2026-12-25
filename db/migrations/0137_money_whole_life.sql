-- 0137 Money faults found by the whole-life tests of 2026-12-24 (REQ-031), each fixed where it starts:
-- one open card link per rental, wallet credit spent once, a cancellation that gives back every payment of the rental,
-- cash fees less the promo, fees taken before any payout, collections and refunds that can be tried again safely.
-- the kit's patch_fn, with several changes to one function applied together (old, new, old, new ...)
create function pg_temp.patch_fn(p_sig regprocedure, variadic p_pairs text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    if position(p_pairs[i] in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_pairs[i], 120); end if;
    d := replace(d, p_pairs[i], p_pairs[i + 1]);
  end loop;
  execute d;
end $$;

-- ---- every payment of one rental: the first one (or its share of a cart), the monthly ones, the paid extensions
create function app.rental_charges(q app.rent_request) returns table (payment_id uuid, kept_cents bigint, left_cents bigint, at timestamptz)
language sql stable security definer set search_path to 'app', 'pg_temp' as $$
  select y.id,
      greatest(case when cl.cart_id is null then y.captured_cents - y.refunded_cents else cl.total_cents - g.done end, 0)::bigint,
      greatest(least(app.refund_left(y.id), case when cl.cart_id is null then app.refund_left(y.id) else cl.total_cents - g.done - g.open end), 0)::bigint, y.created_at
    from (select q.payment_id as id union select i.payment_id from app.instalment i where i.rent_request_id = q.id and i.status = 'paid'
          union select e.payment_id from app.rental_extension e where e.request_id = q.id and e.status = 'paid') s
    join app.payment y on y.id = s.id and y.kind = 'charge' and y.status = 'succeeded'
    left join app.cart_checkout c on c.payment_id = y.id left join app.cart_line cl on cl.cart_id = c.id and cl.request_id = q.id
    cross join lateral (select coalesce(sum(a.amount_cents) filter (where a.status = 'done'), 0) as done, coalesce(sum(a.amount_cents) filter (where a.status in ('waiting', 'approved', 'sending')), 0) as open
      from app.refund_ask a where a.payment_id = y.id and a.request_id = q.id) g $$;
revoke all on function app.rental_charges(app.rent_request) from public, anon, authenticated;

create or replace function app.kept_cents(q app.rent_request) returns bigint
language sql stable security definer set search_path to 'app', 'pg_temp' as $$
  select (coalesce((select sum(c.kept_cents) from app.rental_charges(q) c), 0)
    + coalesce((select sum(x.captured_cents - x.refunded_cents) from app.payment x where x.reference = q.number and x.kind = 'manual' and x.status = 'succeeded'), 0))::bigint $$;

-- ---- what a cancellation gives back, one rule for the quote and the cancellation itself
alter table app.rent_request add column wallet_back_cents bigint check (wallet_back_cents >= 0);
comment on column app.rent_request.wallet_back_cents is 'Wallet credit given back by the cancellation (null: not cancelled after payment)';
create function app.cancel_money(q app.rent_request, p_by text, p_refund_cents bigint default null) returns jsonb
language plpgsql stable security definer set search_path to 'app', 'pg_temp' as $$
declare v_card bigint; v_hand bigint; v_wallet bigint := coalesce(q.wallet_cents, 0); v_paid bigint; v_refund bigint; v_sub bigint; v_kept bigint; v_full boolean; v_r bigint;
begin
  select coalesce(sum(c.left_cents), 0) into v_card from app.rental_charges(q) c;
  select coalesce(sum(x.captured_cents - x.refunded_cents), 0) into v_hand from app.payment x where x.reference = q.number and x.kind = 'manual' and x.status = 'succeeded';
  v_paid := v_card + v_wallet + v_hand;
  v_full := p_by <> 'renter' or extract(epoch from coalesce(q.start_at, q.start_date::timestamp at time zone 'America/Toronto') - now()) / 3600.0 >= coalesce(app.setting_int('cancel_full_refund_hours'), 48);
  -- late: the set percent of the rental price, and all of a tip or a delivery that did not happen
  v_sub := case when v_full then q.subtotal_cents else round(q.subtotal_cents * coalesce(app.setting_int('cancel_late_refund_percent'), 50) / 100.0)::bigint end;
  v_refund := case when p_by = 'staff' and p_refund_cents is not null then p_refund_cents when v_full then v_paid else least(v_sub + q.tip_cents + q.handoff_cents + q.handoff_tax_cents, v_paid) end;
  -- the lister earns what the renter keeps paying of the rental price, less the commission (a promo is on Ajar)
  v_kept := v_paid - v_refund - (q.renter_fee_cents + q.tax_cents - q.handoff_tax_cents) + q.discount_cents;
  v_kept := case when p_by = 'lister' or v_refund >= v_paid then 0 when p_by = 'renter' then greatest(least(q.subtotal_cents - v_sub, v_kept), 0) else greatest(least(q.subtotal_cents, v_kept), 0) end;
  v_r := greatest(v_refund, 0);
  return jsonb_build_object('paid_cents', v_paid, 'refund_cents', v_refund, 'full', v_full, 'card_cents', least(v_r, v_card), 'wallet_cents', least(v_r - least(v_r, v_card), v_wallet),
    'hand_cents', greatest(v_r - v_card - v_wallet, 0), 'kept_sub_cents', v_kept);
end $$;
revoke all on function app.cancel_money(app.rent_request, text, bigint) from public, anon, authenticated;

create or replace function app.api_cancel_quote(p jsonb) returns jsonb
language sql stable security definer set search_path to 'app', 'pg_temp' as $$
  select app.cancel_money(q, 'renter') - 'kept_sub_cents' || jsonb_build_object('hours', app.setting_int('cancel_full_refund_hours'), 'percent', app.setting_int('cancel_late_refund_percent'))
    from app.rent_request q where q.id = app.uuid_of(p, 'id') and q.renter_id = app.uuid_of(p, 'account_id') and q.status = 'confirmed' $$;

select pg_temp.patch_fn('app.rental_cancel(uuid, text, uuid, text, bigint)'::regprocedure,
  $o$v_paid bigint; v_refund bigint; v_hours numeric; v_kept_sub bigint;$o$,
  $n$v_m jsonb; v_refund bigint; v_hours numeric; v_kept_sub bigint;$n$,
  $o$  v_paid := case when q.payment_mode = 'card' then coalesce(app.refund_left(q.payment_id), 0) else app.kept_cents(q) end;
  v_refund := case when p_by = 'staff' and p_refund_cents is not null then p_refund_cents
                   when p_by = 'renter' and v_hours < coalesce(app.setting_int('cancel_full_refund_hours'), 48) then least(round(q.subtotal_cents * coalesce(app.setting_int('cancel_late_refund_percent'), 50) / 100.0)::bigint, v_paid)
                   else v_paid end;
  if v_refund < 0 or v_refund > v_paid then raise exception 'Refund up to $%.', trim(to_char(v_paid / 100.0, 'FM999999990.00')) using errcode = 'P0001'; end if;
$o$,
  $n$  v_m := app.cancel_money(q, p_by, p_refund_cents); v_refund := (v_m ->> 'refund_cents')::bigint;
  if v_refund < 0 or v_refund > (v_m ->> 'paid_cents')::bigint then raise exception 'Refund up to $%.', trim(to_char((v_m ->> 'paid_cents')::bigint / 100.0, 'FM999999990.00')) using errcode = 'P0001'; end if;
$n$,
  $o$  v_kept_sub := case when p_by = 'lister' then 0 else greatest(least(q.subtotal_cents::bigint, v_paid - v_refund - (q.renter_fee_cents + q.tax_cents)), 0) end;
  if p_by = 'renter' and v_refund < v_paid then v_kept_sub := greatest(q.subtotal_cents - v_refund, 0); end if;
$o$,
  $n$  v_kept_sub := (v_m ->> 'kept_sub_cents')::bigint;
$n$,
  $o$'refund_cents', v_refund, 'refund_waiting'$o$,
  $n$'refund_cents', v_refund, 'card_cents', v_m -> 'card_cents', 'wallet_cents', v_m -> 'wallet_cents', 'refund_waiting'$n$,
  $o$closed_at = case when v_kept_sub - v_com > 0 then now() end where id$o$,
  $n$closed_at = case when v_kept_sub - v_com > 0 then now() end, wallet_back_cents = (v_m ->> 'wallet_cents')::bigint where id$n$,
  $o$  if v_refund > 0 and q.payment_mode = 'card' then
    a := app.refund_add(q.id, v_refund, case$o$,
  $n$  if (v_m ->> 'card_cents')::bigint > 0 then
    a := app.refund_add(q.id, (v_m ->> 'card_cents')::bigint, case$n$,
  $o$  elsif v_refund > 0 then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Give $' || trim(to_char(v_refund / 100.0$o$,
  $n$  end if;
  if (v_m ->> 'hand_cents')::bigint > 0 then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Give $' || trim(to_char((v_m ->> 'hand_cents')::bigint / 100.0$n$,
  $o$  update app.todo set done_at = now() where subject in ('request:'$o$,
  $n$  if q.company_invoice_id is not null then
    insert into app.todo (title, priority, source, kind, role, url, subject) select 'Rental ' || q.number || ' was cancelled after invoice ' || i.number || ' was sent: agree the credit with the company', 1, 'payment', 'company_credit', 'finance', '/staff/requests/' || q.id, 'company_credit:' || q.id from app.company_invoice i where i.id = q.company_invoice_id
      on conflict (subject) where done_at is null do nothing;
  end if;
  update app.todo set done_at = now() where subject in ('request:'$n$);
select pg_temp.patch_fn('app.rental_money_cancelled()'::regprocedure,
  $o$    if new.wallet_cents > 0 and new.picked_up_at is null and not exists$o$,
  $n$    if coalesce(new.wallet_back_cents, case when new.picked_up_at is null then new.wallet_cents else 0 end) > 0 and not exists$n$,
  $o$new.renter_id, new.wallet_cents, 'returned'$o$,
  $n$new.renter_id, coalesce(new.wallet_back_cents, new.wallet_cents), 'returned'$n$);

-- a refund is spread over the payments of the rental, the newest first
create or replace function app.refund_add(p_request uuid, p_cents bigint, p_reason text, p_asker uuid) returns app.refund_ask
language plpgsql security definer set search_path to 'app', 'pg_temp' as $$
declare q app.rent_request; a app.refund_ask; v_first app.refund_ask; c record; v_left bigint; v_open bigint := p_cents; v_limit bigint := coalesce(app.setting_int('refund_admin_above_cents'), 0); v_ok boolean;
begin
  select * into q from app.rent_request where id = p_request for update;
  perform 1 from app.payment y where y.id in (select x.payment_id from app.rental_charges(q) x) order by y.id for update;
  select sum(x.left_cents) into v_left from app.rental_charges(q) x;
  if v_left is null then raise exception 'This rental has no card payment to refund. Give money paid another way back by hand.' using errcode = 'P0001'; end if;
  if p_cents is null or p_cents <= 0 then raise exception 'Enter the amount to refund.' using errcode = 'P0001'; end if;
  if p_cents > v_left then raise exception 'Refund up to $%.', trim(to_char(v_left / 100.0, 'FM999999990.00')) using errcode = 'P0001'; end if;
  v_ok := p_asker is null or p_cents <= v_limit;
  for c in select * from app.rental_charges(q) x where x.left_cents > 0 order by x.at desc, x.payment_id loop
    insert into app.refund_ask (request_id, payment_id, amount_cents, reason, asked_by, status, decided_by, decided_at)
      values (q.id, c.payment_id, least(v_open, c.left_cents), left(btrim(p_reason), 500), p_asker, case when v_ok then 'approved' else 'waiting' end, case when v_ok then p_asker end, case when v_ok then now() end)
      returning * into a;
    if not v_ok then
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('Approve or decline a refund of $' || trim(to_char(a.amount_cents / 100.0, 'FM999999990.00')) || ' on ' || q.number, 1, 'payment', 'refund_approval', 'admin', '/staff/approvals', 'refund:' || a.id)
        on conflict (subject) where done_at is null do nothing;
    end if;
    insert into app.audit_log (actor, action, subject, detail) values (coalesce(p_asker::text, 'rules'), 'refund.ask', a.id::text, jsonb_build_object('number', q.number, 'amount_cents', a.amount_cents, 'status', a.status));
    if v_first.id is null then v_first := a; end if;
    v_open := v_open - a.amount_cents;
    exit when v_open <= 0;
  end loop;
  if not v_ok then
    insert into app.alert (staff_id, code, tier, title, body, url, grp)
      select s.id, 'refund_approval', 'urgent', 'A refund of $' || trim(to_char(p_cents / 100.0, 'FM999999990.00')) || ' on ' || q.number || ' waits for approval', v_first.reason, '/staff/approvals', 'money'
        from app.staff s where s.active and (s.role = 'admin' or s.owner) and s.id is distinct from p_asker;
  end if;
  perform app.live_bump(array['requests', 'approvals']);
  v_first.amount_cents := p_cents;  -- the caller names the whole amount asked for
  return v_first;
end $$;
select pg_temp.patch_fn('app.d_request_more(jsonb)'::regprocedure,
  $o$(select app.refund_left(q.payment_id))$o$,
  $n$(select sum(x.left_cents) from app.rental_charges(q) x)$n$);
select pg_temp.patch_fn('app.history_earnings(app.rent_request)'::regprocedure,
  $o$case when q.status in ('cancelled', 'expired') then$o$,
  $n$case when q.cancelled_at is not null and q.lister_earnings_cents is not null then q.lister_earnings_cents::bigint when q.status in ('cancelled', 'expired') then$n$);

-- ---- one open card link per rental: starting one closes the others, and so does a change of status or price
create function app.pay_links_close(p_request uuid, p_number text) returns void
language sql security definer set search_path to 'app', 'pg_temp' as $$
  -- a link that is being paid this moment is left alone (skip locked): the paying side sees the change and gives the money back
  update app.payment_request set status = 'canceled' where id in (select f.id from app.payment_request f where f.status = 'open'
    and (f.reference = p_number or f.reference in (select k.number from app.cart_line l join app.cart_checkout k on k.id = l.cart_id where l.request_id = p_request and k.status = 'open')) for update skip locked) $$;
revoke all on function app.pay_links_close(uuid, text) from public, anon, authenticated;
create function app.rental_links_closed() returns trigger
language plpgsql security definer set search_path to 'app', 'pg_temp' as $$
begin
  perform app.pay_links_close(new.id, new.number);
  return null;
end $$;
revoke all on function app.rental_links_closed() from public, anon, authenticated;
create trigger rent_request_links after update of status, total_cents, currency on app.rent_request for each row
  when (old.status = 'accepted' and (new.status is distinct from old.status or new.total_cents is distinct from old.total_cents or new.currency is distinct from old.currency))
  execute function app.rental_links_closed();
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure,
  $o$  if v_plan = 'monthly' and not (app.setting_bool('instalments_on')$o$,
  $n$  -- the limit also holds for the rentals the company's people are booking at this moment (their links are open)
  if v_plan = 'invoice' then
    perform 1 from app.company c where c.id = (app.company_of(v.renter_id)).company_id for no key update;
    if app.company_terms_block(v.renter_id, v.total_cents + coalesce((select sum(q.total_cents) from app.payment_request f join app.rent_request q on q.number = f.reference and q.status = 'accepted' and q.id <> v.id
         join app.company_member m on m.account_id = f.party_id and m.company_id = (app.company_of(v.renter_id)).company_id where f.status = 'open' and f.plan = 'invoice' and f.expires_at > now()), 0)) is not null then
      raise exception 'Other rentals your company is booking right now would take it over its credit limit. Finish or cancel those first, or pay by card.' using errcode = 'P0001';
    end if;
  end if;
  if v_plan = 'monthly' and not (app.setting_bool('instalments_on')$n$,
  $o$  update app.payment_request set status = 'canceled' where reference = v.number and status = 'open';
  select * into r from app.account where id = v.renter_id;$o$,
  $n$  if v.end_date < (now() at time zone 'America/Toronto')::date then raise exception 'The days of this rental have passed. Send a new request for other days.' using errcode = 'P0001'; end if;
  -- one payer, one step at a time: the credit held by the renter's other open links is not offered twice
  select * into r from app.account where id = v.renter_id for no key update;
  perform app.pay_links_close(v.id, v.number);
  update app.payment_request set status = 'expired' where party_id = v.renter_id and status = 'open' and expires_at <= now();$n$,
  $o$least(app.wallet_balance(v.renter_id), v.total$o$,
  $n$least(app.wallet_balance(v.renter_id) - coalesce((select sum(f.wallet_cents) from app.payment_request f where f.party_id = v.renter_id and f.status = 'open'), 0), v.total$n$);
select pg_temp.patch_fn('app.api_cart_begin(jsonb)'::regprocedure,
  $o$select * into a from app.account where id = app.uuid_of(p, 'account_id');$o$,
  $n$select * into a from app.account where id = app.uuid_of(p, 'account_id') for no key update;$n$,
  $o$  insert into app.cart_checkout (renter_id$o$,
  $n$  perform app.pay_links_close(q.id, q.number) from app.rent_request q where q.id = any (v_ids);
  insert into app.cart_checkout (renter_id$n$);
select pg_temp.patch_fn('app.rental_paid()'::regprocedure,
  $o$      perform app.live_bump(array['requests']);
    end if;$o$,
  $n$      perform app.live_bump(array['requests']);
    elsif new.payment_id is not null then
      -- cancelled, or paid another way, in that very moment: the money goes back
      insert into app.refund_ask (request_id, payment_id, amount_cents, reason, status, decided_at)
        select q.id, y.id, y.captured_cents, 'Rental ' || q.number || ' was no longer waiting when its link was paid', 'approved', now()
          from app.rent_request q join app.payment y on y.id = new.payment_id and y.kind = 'charge' and y.status = 'succeeded' where q.number = new.reference and q.payment_id is distinct from y.id;
    end if;$n$);
select pg_temp.patch_fn('app.cart_paid()'::regprocedure,
  $o$      if q.status = 'accepted' and q.payment_id is null then$o$,
  $n$      if q.status = 'accepted' and q.payment_id is null and q.total_cents = (select cl.total_cents from app.cart_line cl where cl.cart_id = c.id and cl.request_id = q.id) then$n$);

-- ---- cash at pickup: the lister owes the fees less the promo, which is on Ajar
create function app.cash_fee_cents(q app.rent_request) returns bigint
language sql immutable set search_path to 'app', 'pg_temp' as $$
  select coalesce(q.renter_fee_cents, 0)::bigint + coalesce(q.tax_cents, 0) + coalesce(q.commission_cents, 0) - coalesce(q.discount_cents, 0) $$;
revoke all on function app.cash_fee_cents(app.rent_request) from public, anon, authenticated;
select pg_temp.patch_fn('app.api_cash_received(jsonb)'::regprocedure,
  $o$  v_fee := coalesce(v.renter_fee_cents, 0) + coalesce(v.tax_cents, 0) + coalesce(v.commission_cents, 0);$o$,
  $n$  v_fee := app.cash_fee_cents(v);$n$,
  $o$v.id, v_fee); end if;$o$,
  $n$v.id, v_fee); end if;
  if v_fee < 0 then  -- a promo larger than the fees: the lister is owed the rest
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Pay the lister $' || trim(to_char(-v_fee / 100.0, 'FM999999990.00')) || ' for the promo on cash rental ' || v.number, 1, 'payment', 'cash_promo_owed', 'finance', '/staff/requests/' || v.id, 'cash_promo:' || v.id)
      on conflict (subject) where done_at is null do nothing;
    v_fee := 0;
  end if;$n$);
select pg_temp.patch_fn('app.api_rental_money(jsonb)'::regprocedure,
  $o$coalesce(q.renter_fee_cents, 0) + coalesce(q.tax_cents, 0) + coalesce(q.commission_cents, 0) end$o$,
  $n$greatest(app.cash_fee_cents(q), 0) end$n$);
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure,
  $o$coalesce(r.renter_fee_cents, 0) + coalesce(r.tax_cents, 0) + coalesce(r.commission_cents, 0), 'currency'$o$,
  $n$greatest(coalesce(r.renter_fee_cents, 0) + coalesce(r.tax_cents, 0) + coalesce(r.commission_cents, 0) - coalesce(r.discount_cents, 0), 0), 'currency'$n$,
  $o$'seq', i.seq, 'party_id', q.renter_id, 'amount_cents'$o$,
  $n$'seq', i.seq, 'try', i.tries, 'party_id', q.renter_id, 'amount_cents'$n$,
  $o$app.deposit_hold_cents(q.deposit_cents, c.card_funding), 'customer_id'$o$,
  $n$app.deposit_hold_cents(q.deposit_cents, c.card_funding), 'currency', lower(q.currency), 'try', coalesce(extract(epoch from q.deposit_tried_at)::bigint, 0), 'customer_id'$n$,
  $o$    update app.rent_request set pay_failed_noticed_at = now() where id = r.id;
$o$,
  $n$    update app.rent_request set pay_failed_noticed_at = now() where id = r.id and (pay_failed_noticed_at is null or pay_failed_noticed_at < r.pay_at);
    continue when not found;  -- another run said it
$n$,
  $o$y.id as pay_id, y.error as pay_error$o$,
  $n$y.updated_at as pay_at, y.error as pay_error$n$);
select pg_temp.patch_fn('app.api_extension_ask(jsonb)'::regprocedure,
  $o$  if q.start_at is not null then$o$,
  $n$  if q.payment_plan = 'pickup' then raise exception 'This rental is paid in cash at pickup. Send a new request for the extra days.' using errcode = 'P0001'; end if;
  if q.start_at is not null then$n$);

-- ---- a company is invoiced for what its card did not pay already (extensions are charged to the card at once), and the delivery tax counts once
create function app.invoice_cents(q app.rent_request) returns bigint
language sql stable security definer set search_path to 'app', 'pg_temp' as $$
  select coalesce(q.total_cents, 0)::bigint - coalesce((select sum(e.total_cents) from app.rental_extension e where e.request_id = q.id and e.status = 'paid'), 0) $$;
revoke all on function app.invoice_cents(app.rent_request) from public, anon, authenticated;
select pg_temp.patch_fn('app.company_issue(uuid, timestamptz)'::regprocedure,
  $o$sum(q.total_cents) total, sum(coalesce(q.tax_cents, 0) + coalesce(q.handoff_tax_cents, 0)) tax$o$,
  $n$sum(app.invoice_cents(q)) total, sum(coalesce(q.tax_cents, 0) - coalesce((select sum((e.quote ->> 'tax_cents')::bigint) from app.rental_extension e where e.request_id = q.id and e.status = 'paid'), 0)) tax$n$);
select pg_temp.patch_fn('app.company_open_cents(uuid)'::regprocedure,
  $o$sum(q.total_cents)$o$,
  $n$sum(app.invoice_cents(q))$n$);
select pg_temp.patch_fn('app.ledger_rental_parts(app.rent_request)'::regprocedure,
  $o$coalesce(q.commission_cents, 0)$o$,
  $n$case when q.cancelled_at is null then coalesce(q.commission_cents, 0) else round(q.subtotal_cents * coalesce(q.commission_bps, 0) / 10000.0)::integer end$n$,
  $o$coalesce(q.tax_cents, 0) + coalesce(q.handoff_tax_cents, 0))$o$,
  $n$coalesce(q.tax_cents, 0))$n$,
  $o$ - coalesce(q.tax_cents, 0) - coalesce(q.handoff_tax_cents, 0) -$o$,
  $n$ - coalesce(q.tax_cents, 0) -$n$);

-- what a cancellation takes back from each account: the first split less what the lister, the fees and the tax keep
create function app.ledger_cancel_parts(q app.rent_request) returns jsonb
language sql stable security definer set search_path to 'app', 'pg_temp' as $$
  with m as (select round(q.subtotal_cents * coalesce(q.commission_bps, 0) / 10000.0)::bigint as com, coalesce(q.lister_earnings_cents, 0)::bigint as earn, coalesce(q.commission_cents, 0)::bigint as kept_com)
  select case when m.earn + m.kept_com = 0 then null else jsonb_build_array(
      jsonb_build_object('a', '2000', 'party', q.lister_id, 'cents', q.subtotal_cents - m.com + q.handoff_cents - m.earn),
      jsonb_build_object('a', '4900', 'cents', m.com - m.kept_com), jsonb_build_object('a', '2100', 'cents', q.handoff_tax_cents), jsonb_build_object('a', '2200', 'party', q.lister_id, 'cents', q.tip_cents)) end from m $$;
revoke all on function app.ledger_cancel_parts(app.rent_request) from public, anon, authenticated;
select pg_temp.patch_fn('app.ledger_refund(app.payment)'::regprocedure,
  $o$  v_amt := app.ledger_base($o$,
  $n$  v_parts := coalesce((select app.ledger_cancel_parts(q) from app.refund_ask a join app.rent_request q on q.id = a.request_id and q.cancelled_at is not null
    where (a.refund_id = x.refund_id or (a.payment_id = x.parent_id and a.status = 'sending' and a.amount_cents = x.amount_cents)) and a.created_at >= q.cancelled_at limit 1), v_parts);
  v_amt := app.ledger_base($n$);
select pg_temp.patch_fn('app.ledger_wallet(app.wallet_entry)'::regprocedure,
  $o$  if w.kind = 'spent' and$o$,
  $n$  if w.kind in ('returned', 'refund') and q.cancelled_at is not null then v_parts := coalesce(app.ledger_cancel_parts(q), v_parts); end if;
  if w.kind = 'spent' and$n$);

-- ---- fees owed come out of rentals and sales first, then tips, so a payout never leaves before them
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure,
  $o$v_used_sales uuid[] := '{}';$o$,
  $n$v_used_sales uuid[] := '{}'; v_used_tips uuid[] := '{}';$n$,
  $o$           order by closed_at loop$o$,
  $n$           order by tip, closed_at loop$n$,
  $o$closed_at, 'rental' kind from$o$,
  $n$closed_at, 'rental' kind, false tip from$n$,
  $o$closed_at, 'sale' from$o$,
  $n$closed_at, 'sale', false from$n$,
  $o$paid_at, 'tip' from$o$,
  $n$paid_at, 'tip', true from$n$,
  $o$case when r.kind = 'tip' then 0 else least(v_owed, r.lister_earnings_cents) end$o$,
  $n$least(v_owed, r.lister_earnings_cents)$n$,
  $o$v_used_sales := v_used_sales || r.id; else$o$,
  $n$v_used_sales := v_used_sales || r.id; elsif r.kind = 'tip' then v_used_tips := v_used_tips || r.id; else$n$,
  $o$  update app.lister_fee_due set$o$,
  $n$  update app.tip set payout_id = v_first where id = any (v_used_tips);
  update app.lister_fee_due set$n$);

-- ---- a collection or a refund that stopped half way is picked up again, and nothing is taken twice
select pg_temp.patch_fn('app.d_claim_capture(jsonb)'::regprocedure,
  $o$v_hold integer := 0; v_extra integer;$o$,
  $n$v_hold integer := 0; v_extra integer; v_done boolean := false;$n$,
  $o$  if y.id is not null then v_hold$o$,
  $n$  if y.id is null then
    -- the hold was collected for this charge but its answer was not recorded (no other charge used it): it counts, it is not taken again
    select x.* into y from app.payment x where x.id = q.deposit_payment_id and x.kind = 'hold' and x.status = 'succeeded'
      and not exists (select 1 from app.claim o where o.request_id = q.id and o.id <> c.id and o.status = 'charged' and o.collected_cents > coalesce((select z.captured_cents from app.payment z where z.id = o.extra_payment_id), 0));
    v_done := y.id is not null;
    if v_done then y.amount_cents := y.captured_cents; end if;
  end if;
  if y.id is not null then v_hold$n$,
  $o$case when v_hold > 0 then y.intent_id end$o$,
  $n$case when v_hold > 0 and not v_done then y.intent_id end$n$,
  $o$'amount_cents', v_hold, 'extra_cents'$o$,
  $n$'amount_cents', v_hold, 'try', (select count(*) from app.payment z where z.reference = c.number and z.status = 'failed'), 'extra_cents'$n$);
alter table app.refund_ask add column sending_at timestamptz;
alter table app.text_outbox add column sending_at timestamptz;
select pg_temp.patch_fn('app.api_refunds_due(jsonb)'::regprocedure,
  $o$set status = 'sending' where a.id in (select id from app.refund_ask where status = 'approved' order by$o$,
  $n$set status = 'sending', sending_at = now() where a.id in (select id from app.refund_ask where status = 'approved' or (status = 'sending' and coalesce(sending_at, created_at) < now() - interval '15 minutes') order by$n$);
select pg_temp.patch_fn('app.api_text_due(jsonb)'::regprocedure,
  $o$set status = 'sending', attempts = attempts + 1 where t.id in (select id from app.text_outbox where status = 'queued' and$o$,
  $n$set status = 'sending', sending_at = now(), attempts = attempts + 1 where t.id in (select id from app.text_outbox where (status = 'queued' or (status = 'sending' and coalesce(sending_at, created_at) < now() - interval '15 minutes')) and$n$,
  $o$where status = 'queued' and created_at < now()$o$,
  $n$where status in ('queued', 'sending') and created_at < now()$n$);
select pg_temp.patch_fn('app.api_plans_due(jsonb)'::regprocedure,
  $o$'amount_cents', s.price_cents, 'customer_id'$o$,
  $n$'amount_cents', s.price_cents, 'period_end', to_char(s.period_end at time zone 'UTC', 'YYYY-MM-DD'), 'try', s.attempts, 'customer_id'$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure,
  $o$  if v_promo is not null then
$o$,
  $n$  if v_promo is not null then
    -- the code is locked, then checked again: two requests at once cannot both take its last use
    perform 1 from app.promo_code where code = v_promo ->> 'code' for update;
    perform app.promo_discount(v_promo ->> 'code', r.id, l, q, v.id);
$n$);

-- ---- contact details: spelled out numbers, "name at site dot com", links, other alphabets and invisible characters are hidden too;
-- links to Ajar stay. A parcel's tracking number is long, so it is not taken for a phone number.
create or replace function app.mask_contact(p text) returns text language plpgsql immutable set search_path to 'app', 'pg_temp' as $$
declare t text := translate(regexp_replace(coalesce(p, ''), '[\u00AD\u200B-\u200F\u2060\uFEFF]', '', 'g'), '０１２３４５６７８９＠．٠١٢٣٤٥٦٧٨٩', '0123456789@.0123456789');
  d constant text := '(\d|zero|one|two|three|four|five|six|seven|eight|nine|oh)';
begin
  t := regexp_replace(t, '[a-z0-9._%+-]+\s*(@|[(\[]\s*at\s*[)\]])\s*[a-z0-9-]+(\s*(\.|[(\[]\s*dot\s*[)\]]|\s+dot\s+)\s*[a-z0-9-]+)*(\s*(\.|[(\[]\s*dot\s*[)\]]|\s+dot\s+)\s*[a-z]{2,})', '[hidden]', 'gi');
  t := regexp_replace(t, '[a-z0-9._%+-]+\s+at\s+[a-z0-9-]+(\s+dot\s+[a-z0-9-]+)+', '[hidden]', 'gi');
  t := regexp_replace(t, '(https?://|\mwww\.)(?!(www\.)?ajar\.rent\M)[^\s<>"]+', '[hidden]', 'gi');
  t := regexp_replace(t, '\m[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|ca|net|org|io|me|biz|info|app|shop|store|link|xyz)\M(/[^\s<>"]*)?', '[hidden]', 'gi');
  t := regexp_replace(t, '(^|[\s:(])@[a-z0-9_.]{3,}', '\1[hidden]', 'gi');
  return regexp_replace(t, '(\+?' || d || '[\s().-]{0,2}){9,}' || d, '[hidden]', 'gi');
end $$;
create function app.tracking_text(p text) returns text language sql immutable set search_path to 'app', 'pg_temp' as $$
  select case when btrim(p) ~ '^([0-9][ -]?){12,40}$' or btrim(p) ~ '^[A-Za-z0-9]{10,40}$' and p ~ '[A-Za-z]' then btrim(p) else app.mask_contact(btrim(p)) end $$;
revoke all on function app.tracking_text(text) from public, anon, authenticated;
-- the team's own pages may link to other sites; only a phone number or an email is kept out
create function app.has_phone_email(p text) returns boolean language sql immutable set search_path to 'app', 'pg_temp' as $$
  select coalesce(p, '') ~* '[a-z0-9._%+-]+\s*(@|\(at\)|\[at\])\s*[a-z0-9.-]+\.[a-z]{2,}|(\+?\d[\s().-]{0,2}){9,}\d' $$;
revoke all on function app.has_phone_email(text) from public, anon, authenticated;
select pg_temp.patch_fn('app.d_content_save(jsonb)'::regprocedure,
  $o$app.has_contact($o$,
  $n$app.has_phone_email($n$);
select pg_temp.patch_fn('app.api_sale_act(jsonb)'::regprocedure,
  $o$nullif(left(app.mask_contact(v_text), 200), '') where id$o$,
  $n$nullif(left(app.tracking_text(v_text), 200), '') where id$n$);

-- ---- a day is a Toronto day everywhere: the database runs in UTC, where the evening is already tomorrow
do $$ declare f record; begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'app'::regnamespace and p.prokind = 'f' and p.prosrc ~* '\mcurrent_date\M' loop
    execute regexp_replace(pg_get_functiondef(f.oid), '\mcurrent_date\M', '((now() at time zone ''America/Toronto'')::date)', 'gi');
  end loop;
end $$;

-- ---- search reads the few columns it sorts and counts, not every whole listing: 3.4 s to under 0.1 s with 20,000 listings
select pg_temp.patch_fn('app.api_listing_search(jsonb)'::regprocedure,
  $o$  with m as (
    select l, app.to_base(case when v_buy then l.sale_price_cents else l.price_day_cents end, app.listing_currency(l)) as base_cents from app.listing l
    where l.status = 'published' and (v_cat is null or l.category_id = v_cat) and (v_place is null or l.place_id = v_place)
      and (case when v_buy then l.sale_mode <> 'rent' and l.sale_qty > 0 and (not v_clear or l.clearance) else l.sale_mode <> 'sell' or l.sale_qty > 0 end)
      and (v_q is null or (length(app.norm_key(v_q)) >= 3 and app.norm_key(l.title) like '%' || app.norm_key(v_q) || '%') or l.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or l.description ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
      and (v_attrs is null or not exists (select 1 from jsonb_each_text(v_attrs) f where not exists (select 1 from app.listing_attribute la join app.category_attribute ca on ca.id = la.attribute_id
        where la.listing_id = l.id and ca.key = f.key and ca.category_id = l.category_id and la.value = f.value)))
  ), f as (
    select * from m where (v_min is null or m.base_cents >= v_min) and (v_max is null or m.base_cents <= v_max)
  ), o as (
    select f.l, row_number() over (order by case when v_sort = 'newest' and app.featured_at((f.l).id, 'category') then 0 else 1 end, case when v_sort = 'price_asc' then f.base_cents end asc nulls last, case when v_sort = 'price_desc' then f.base_cents end desc nulls last, (f.l).published_at desc, (f.l).id) rn from f
  )
  select (select coalesce(jsonb_agg(app.listing_card(o.l) order by o.rn), '[]'::jsonb) from o where o.rn > (v_page - 1) * v_per and o.rn <= v_page * v_per),
         (select jsonb_build_object('count', count(*), 'min_cents', min(f.base_cents), 'max_cents', max(f.base_cents),
            'median_cents', (percentile_cont(0.5) within group (order by f.base_cents))::integer, 'newest_at', max((f.l).published_at), 'weekly_count', count(*) filter (where (f.l).price_week_cents is not null),
            'listers', count(distinct (f.l).account_id), 'lastmod', max((f.l).updated_at), 'currency', app.base_currency(), 'for_sale', v_buy) from f)
$o$,
  $n$  with cur as materialized (
    select c.code, coalesce(app.fx(c.code), 1) as rate from (select distinct coalesce(a.currency, v_base) as code from app.account a) c
  ), feat as materialized (
    select distinct lf.listing_id from app.listing_feature lf where v_sort = 'newest' and app.featured_at(lf.listing_id, 'category')
  ), m as (
    select l.id, l.account_id, l.published_at, l.updated_at, l.price_week_cents, round((case when v_buy then l.sale_price_cents else l.price_day_cents end) / cur.rate)::bigint as base_cents
    from app.listing l join app.account a on a.id = l.account_id join cur on cur.code = coalesce(a.currency, v_base)
    where l.status = 'published' and (v_cat is null or l.category_id = v_cat) and (v_place is null or l.place_id = v_place)
      and (case when v_buy then l.sale_mode <> 'rent' and l.sale_qty > 0 and (not v_clear or l.clearance) else l.sale_mode <> 'sell' or l.sale_qty > 0 end)
      and (v_q is null or (length(app.norm_key(v_q)) >= 3 and app.norm_key(l.title) like '%' || app.norm_key(v_q) || '%') or l.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or l.description ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
      and (v_attrs is null or not exists (select 1 from jsonb_each_text(v_attrs) f where not exists (select 1 from app.listing_attribute la join app.category_attribute ca on ca.id = la.attribute_id
        where la.listing_id = l.id and ca.key = f.key and ca.category_id = l.category_id and la.value = f.value)))
  ), f as (
    select * from m where (v_min is null or m.base_cents >= v_min) and (v_max is null or m.base_cents <= v_max)
  ), o as (
    select f.id, row_number() over (order by case when feat.listing_id is not null then 0 else 1 end, case when v_sort = 'price_asc' then f.base_cents end asc nulls last, case when v_sort = 'price_desc' then f.base_cents end desc nulls last, f.published_at desc, f.id) rn from f left join feat on feat.listing_id = f.id
  )
  select (select coalesce(jsonb_agg(app.listing_card(l) order by o.rn), '[]'::jsonb) from o join app.listing l on l.id = o.id where o.rn > (v_page - 1) * v_per and o.rn <= v_page * v_per),
         (select jsonb_build_object('count', count(*), 'min_cents', min(f.base_cents), 'max_cents', max(f.base_cents),
            'median_cents', (percentile_cont(0.5) within group (order by f.base_cents))::integer, 'newest_at', max(f.published_at), 'weekly_count', count(*) filter (where f.price_week_cents is not null),
            'listers', count(distinct f.account_id), 'lastmod', max(f.updated_at), 'currency', app.base_currency(), 'for_sale', v_buy) from f)
$n$,
  $o$  v_buy boolean := $o$, $n$  v_base text := app.base_currency(); v_buy boolean := $n$);


-- ---- the minute sweep of lister steps looks at what changed, what is stalled and one sixtieth of the rest, not at every
-- listing each minute (5 minutes of work with 20,000 listings); a listing that is live is done until its status changes
select pg_temp.patch_fn('app.step_subjects(text)'::regprocedure,
  $o$ from app.listing l join app.account a on a.id = l.account_id
$o$, $n$ from app.listing l join app.account a on a.id = l.account_id left join app.step_pipeline p on p.flow = p_flow and p.subject_id = l.id
$n$, $o$ and a.lister_status <> 'rejected'$o$, $n$ and a.lister_status <> 'rejected'
     and (p.flow is null or not (l.status = 'published' and p.told_stage = '__listed'))
     and (p.flow is null or greatest(l.updated_at, a.updated_at) > now() - interval '1 hour' or (p.stage is not null and p.told_stage is distinct from p.stage)
       or exists (select 1 from app.listing_photo ph where ph.listing_id = l.id and ph.created_at > now() - interval '1 hour')
       or exists (select 1 from app.step_override o where o.flow = p_flow and o.subject_id = l.id and o.at > now() - interval '1 hour')
       or (p.stage is not null and p.stalled_stage is distinct from p.stage and p.since < now() - make_interval(days => (select f.stall_days from app.step_flow f where f.flow = p_flow)))
       or abs(hashtext(l.id::text)::bigint) % 60 = extract(minute from now())::integer)
   order by (p.flow is null) desc, l.updated_at desc limit 1000$n$);


-- ---- staff pages that read every account: the risk queue took 144 s and the data checks 128 s with 25,000 accounts
create index listing_same_text on app.listing (lower(btrim(title)), price_day_cents) where status in ('published', 'paused', 'pending');
select pg_temp.patch_fn('app.d_risk_queue(jsonb)'::regprocedure,
  $o$    from app.account a, lateral (select app.account_risk(a.id) as k) z
    where a.fraud_at is null and (a.created_at > now() - make_interval(days => app.setting_int('risk_queue_days'))
      or exists (select 1 from app.rent_request q where a.id in (q.renter_id, q.lister_id) and q.updated_at > now() - make_interval(days => app.setting_int('risk_queue_days'))))
      and (k ->> 'score')::integer > 0$o$,
  $n$    from (select x.* from app.account x cross join lateral (select greatest(x.created_at, (select max(q.updated_at) from app.rent_request q where q.renter_id = x.id), (select max(q.updated_at) from app.rent_request q where q.lister_id = x.id)) as at) s
      where x.fraud_at is null and s.at > now() - make_interval(days => app.setting_int('risk_queue_days'))
        and not exists (select 1 from app.source_business b where b.account_id = x.id and b.claimed_at is null)   -- an imported business nobody claimed is not a member yet
      order by s.at desc limit 1000) a, lateral (select app.account_risk(a.id) as k) z
    where (k ->> 'score')::integer > 0$n$);
select pg_temp.patch_fn('app.d_data_checks(jsonb)'::regprocedure,
  $o$    from app.account a cross join lateral$o$, $n$    from (select c.* from (select a.* from app.account a$n$,
  $o$ (select app.data_issues_of('account', a.id) i) x
   where a.suspended_at$o$, $n$
   where a.suspended_at$n$,
  $o$
     and jsonb_array_length(x.i) > 0));$o$, $n$
     order by a.created_at desc offset 0) c where jsonb_array_length(app.api_data_checks(jsonb_build_object('account_id', c.id)) -> 'checks') > 0 limit 50) a cross join lateral (select app.data_issues_of('account', a.id) i) x
   where jsonb_array_length(x.i) > 0));$n$);


-- ---- the map: the nearest or newest 100, chosen before the cut (it took any 200 and sorted those), and only what is for rent
select pg_temp.patch_fn('app.api_map_search(jsonb)'::regprocedure,
  $o$     limit 200) x));$o$, $n$       and l.sale_mode <> 'sell'
     order by case when p ->> 'sort' = 'distance' and v_lat is not null then app.km_between(v_lat, v_lng, pl.lat, pl.lng) end nulls last, l.published_at desc, l.id limit 100) x));$n$);


-- two ticks at once: one sweeps the lister steps, the other leaves them (both tried to write the same row and one failed)
select pg_temp.patch_fn('app.api_lister_steps_due(jsonb)'::regprocedure, $o$begin
  for n in$o$, $n$begin
  if not pg_try_advisory_xact_lock(hashtext('lister_steps_due')) then return jsonb_build_object('notices', v_out); end if;
  for n in$n$);

-- the same for the ledger: a payment another tick was posting left a false "could not post" to-do for Finance
select pg_temp.patch_fn('app.api_ledger_sweep(jsonb)'::regprocedure, $o$'failed', 0, 'notices', v_notices); end if;
$o$, $n$'failed', 0, 'notices', v_notices); end if;
  if not pg_try_advisory_xact_lock(hashtext('ledger_sweep')) then return jsonb_build_object('posted', 0, 'failed', 0, 'notices', v_notices); end if;
$n$);

update app.schema_marker set version = 137, applied_at = now();
