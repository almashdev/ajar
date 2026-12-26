-- 0204 (almash REQ-112): what the customer owes. Everything open has a way to pay it (a monthly payment the card refused, an
-- extension, a charge after the rental, a dearer price), and the amount is always the one worked out here at that moment.
-- An offer can be changed while it is out, a rental after it is accepted or paid. A dearer change is a balance; a cheaper one
-- is one refund that waits for a person. Days of an extension are billed once, at the price a day the rental was booked at.
-- Nothing here sends, charges or refunds money. db/tests/99_zzzzzz_still_to_pay.sql holds a test for every rule.

create function pg_temp.patch_fn(p_sig regprocedure, variadic p_pairs text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  for i in 1 .. array_length(p_pairs, 1) by 2 loop
    if position(p_pairs[i] in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_pairs[i], 120); end if;
    d := replace(d, p_pairs[i], p_pairs[i + 1]);
  end loop;
  execute d;
end $$;

-- ------------------------------------------------------------------ 1. tables
create sequence app.instalment_number start 1001;
alter table app.instalment add column number text not null unique default 'AJM-' || nextval('app.instalment_number');
alter table app.rent_offer drop constraint rent_offer_status_check, add constraint rent_offer_status_check check (status in ('open', 'accepted', 'declined', 'expired', 'replaced'));
-- the agreed price, day by day: [{a: first day, b: last day, c: cents}]. Empty: worked out from the rental and its paid extensions.
alter table app.rent_request add column price_map jsonb;
-- the changes since the last settled one, by part: {s: rental, h: delivery, f: fee, t: tax, x: the tax on the delivery, c: commission}
alter table app.rent_request add column change_open jsonb;
-- a refund that belongs to a changed price (a cancellation or a goodwill refund is not one)
-- `parts`: which part of the change it gives back (see change_open)
alter table app.refund_ask add column change boolean not null default false, add column parts jsonb;
-- emails a paid balance left for the next tick to send
alter table app.payment_request add column notices jsonb, add column parts jsonb;
-- true: asked while cards were off, so it is paid by e-Transfer and never charged to a card by itself. Null: asked before today. Nobody
-- could record a payment by hand for it, and after a refused card the renter was told that the rental ends as agreed: it is not shown as owed.
alter table app.rental_extension add column no_card boolean;
alter table app.rental_extension alter column no_card set default false;
-- the same for a month that was due before today: it may have been settled by hand (shown again while Finance has a To do for it)
alter table app.instalment add column shown boolean;
alter table app.instalment alter column shown set default true;
update app.instalment set shown = true where status in ('due', 'failed') and due_on >= (now() at time zone 'America/Toronto')::date;
create index payment_request_notices on app.payment_request (settled_at) where notices is not null;

create sequence app.rental_change_number start 1001;
create table app.rental_change (
  id            uuid primary key default gen_random_uuid(),
  number        text not null unique default 'AJD-' || nextval('app.rental_change_number'),
  request_id    uuid not null references app.rent_request(id) on delete cascade,
  by_staff      uuid references app.staff(id) on delete set null,
  note          text check (length(note) <= 2000),
  before        jsonb not null,
  after         jsonb not null,
  delta_cents   integer not null,             -- the renter's total, up or down
  fee_cents     integer not null,
  commission_cents integer not null,
  tax_cents     integer not null,
  earnings_cents   integer not null,          -- the lister's part of it
  settles       boolean not null,             -- the rental was already paid: the difference is a balance or a credit
  plan_cents    integer not null default 0 check (plan_cents >= 0),   -- taken off monthly payments that are not due yet
  hand_cents    integer not null default 0 check (hand_cents >= 0),   -- no card to refund: Finance gives it back by hand
  hand_parts    jsonb,
  told_at       timestamptz,
  created_at    timestamptz not null default clock_timestamp()
);
create index rental_change_request on app.rental_change (request_id, created_at desc);
create index rental_change_by_staff on app.rental_change (by_staff);
alter table app.rental_change enable row level security;
revoke all on app.rental_change from public, anon, authenticated, service_role;
revoke all on sequence app.instalment_number, app.rental_change_number from public, anon, authenticated, service_role;

create function app.dollars(p_cents bigint) returns text language sql immutable set search_path = app, pg_temp as $$ select trim(to_char(p_cents / 100.0, 'FM999999990.00')) $$;

-- ------------------------------------------------------------------ 2. the agreed price, day by day
-- the days that are billed between two days (closed days only when the site skips them)
create function app.billed_days(l app.listing, a date, b date) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select case when b < a then 0 when app.setting_bool('skip_closed_days') then (select count(*) from generate_series(a, b, interval '1 day') d where not app.is_closed(l, d::date))::integer else b - a + 1 end $$;
create function app.rental_price_map(q app.rent_request) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(q.price_map, (
    with x as (select old_end, new_end, (quote ->> 'subtotal_cents')::integer c from app.rental_extension where request_id = q.id and status = 'paid')
    select jsonb_build_array(jsonb_build_object('a', q.start_date, 'b', coalesce((select min(old_end) from x), q.end_date), 'c', q.subtotal_cents - q.addons_cents - coalesce((select sum(c) from x), 0)))
      || coalesce((select jsonb_agg(jsonb_build_object('a', old_end + 1, 'b', new_end, 'c', c) order by old_end) from x), '[]'))) $$;
-- each part of the map up to a day; a part that is cut keeps its share
create function app.price_map_cut(l app.listing, m jsonb, p_end date) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(case when b <= p_end then e else jsonb_build_object('a', a, 'b', p_end, 'c', round(c::numeric * app.billed_days(l, a, p_end) / greatest(app.billed_days(l, a, b), 1))::integer) end order by a), '[]')
    from (select e, (e ->> 'a')::date a, (e ->> 'b')::date b, (e ->> 'c')::integer c from jsonb_array_elements(m) e) x where a <= p_end $$;
create function app.price_map_day(l app.listing, m jsonb) returns numeric language sql stable security definer set search_path = app, pg_temp as $$
  select (m -> 0 ->> 'c')::numeric / greatest(app.billed_days(l, (m -> 0 ->> 'a')::date, (m -> 0 ->> 'b')::date), 1) $$;
create function app.price_map_cents(l app.listing, m jsonb, p_end date) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(sum((e ->> 'c')::integer), 0)::integer from jsonb_array_elements(app.price_map_cut(l, m, p_end)) e $$;
-- an extension: the booked price a day, or today's price when that is lower
create function app.extension_quote(q app.rent_request, l app.listing, p_end date) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v jsonb := app.quote(l, q.end_date + 1, p_end, q.units); v_sub integer := round(app.price_map_day(l, app.rental_price_map(q)) * greatest(app.billed_days(l, q.end_date + 1, p_end), 1))::integer;
begin
  if v_sub > 0 and v_sub < (v ->> 'subtotal_cents')::integer then v := app.quote(l, q.end_date + 1, p_end, q.units, null, v_sub); end if;
  return v;
end $$;
-- the fee, the tax and the commission of a rental at its own rates, so a change moves only what it changed
create function app.price_parts(q app.rent_request, p_sub integer, p_ship integer) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_fee integer := 0; v_tax integer := 0; v_com integer; v_cat text; r record;
begin
  select category_id into v_cat from app.listing where id = q.listing_id;
  if p_sub > 0 then v_fee := greatest(round(p_sub * coalesce(q.renter_fee_bps, app.renter_fee_bps_for(q.lister_id, v_cat)) / 10000.0)::integer, app.from_base(coalesce(app.setting_int('renter_fee_min_cents'), 0), q.currency)::integer); end if;
  for r in select * from app.tax_rule where active loop
    v_tax := v_tax + round((case r.applies_to when 'fee' then v_fee when 'rental' then p_sub else p_sub + v_fee end) * r.bps / 10000.0)::integer;
    if r.applies_to = 'both' then v_tax := v_tax + round(p_ship * r.bps / 10000.0)::integer; end if;
  end loop;
  v_com := least(p_sub, greatest(round(p_sub * coalesce(q.commission_bps, 0) / 10000.0)::integer, app.from_base(coalesce(app.setting_int('commission_min_cents'), 0), q.currency)::integer));
  return jsonb_build_object('fee', v_fee, 'tax', v_tax, 'commission', v_com);
end $$;

-- ------------------------------------------------------------------ 3. the balance of a changed rental
-- What the renter's total moved by, in parts. A payment, a refund or money given by hand takes its part out of change_open and
-- keeps it, so the books split it by the changes since the last settled one.
create function app.parts_total(v jsonb) returns bigint language sql immutable set search_path = app, pg_temp as $$
  select (coalesce((v ->> 's')::bigint, 0) + coalesce((v ->> 'h')::bigint, 0) + coalesce((v ->> 'f')::bigint, 0) + coalesce((v ->> 't')::bigint, 0)) $$;
-- the part of v that adds up to p_cents; null when v has nothing in that direction
create function app.parts_share(v jsonb, p_cents bigint) returns jsonb language sql immutable set search_path = app, pg_temp as $$
  select case when sign(app.parts_total(v)) is distinct from sign(p_cents) or p_cents = 0 then null when abs(p_cents) >= abs(app.parts_total(v)) then v
    else o || jsonb_build_object('s', (o ->> 's')::bigint + p_cents - app.parts_total(o)) end
    from (select coalesce(jsonb_object_agg(key, round(value::numeric * p_cents / nullif(app.parts_total(v), 0))), '{}') o from jsonb_each_text(v)) x $$;
create function app.change_put(p_request uuid, v jsonb, p_sign integer default 1) returns void language sql security definer set search_path = app, pg_temp as $$
  update app.rent_request q set change_open = (select jsonb_object_agg(k, coalesce((q.change_open ->> k)::bigint, 0) + p_sign * coalesce((v ->> k)::bigint, 0)) from unnest(array['s', 'h', 'f', 't', 'x', 'c']) k)
    where q.id = p_request and v is not null $$;
create function app.change_take(p_request uuid, p_cents bigint) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  select app.parts_share(change_open, p_cents) into v from app.rent_request where id = p_request;
  perform app.change_put(p_request, v, -1);
  return v;
end $$;
-- the rental at the price that was paid: a dearer change nobody paid is left out
create function app.paid_price(q app.rent_request) returns app.rent_request language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if app.parts_total(q.change_open) > 0 then
    q.subtotal_cents := q.subtotal_cents - (q.change_open ->> 's')::integer; q.handoff_cents := q.handoff_cents - (q.change_open ->> 'h')::integer; q.renter_fee_cents := q.renter_fee_cents - (q.change_open ->> 'f')::integer;
    q.tax_cents := q.tax_cents - (q.change_open ->> 't')::integer; q.handoff_tax_cents := q.handoff_tax_cents - (q.change_open ->> 'x')::integer;
  end if;
  return q;
end $$;
-- above zero: the renter still owes it. Below zero: a credit. A refund given for the change counts; a goodwill refund does not.
create function app.change_due_cents(q app.rent_request) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select case when q.status = 'cancelled' then 0 else
    coalesce((select sum(c.delta_cents + c.plan_cents + c.hand_cents) from app.rental_change c where c.request_id = q.id and c.settles), 0)
    - coalesce((select sum(y.captured_cents) from app.rental_change c join app.payment y on y.reference = c.number and y.kind in ('charge', 'manual') and y.status = 'succeeded' where c.request_id = q.id), 0)
    + coalesce((select sum(a.amount_cents) from app.refund_ask a where a.request_id = q.id and a.change and a.status in ('approved', 'sending', 'done', 'failed')), 0) end::bigint $$;
-- money paid another way for this rental (a cart by its own line), less what was given back by hand for a change. Below zero: that much
-- of the renter's credit was given back too.
create function app.rental_hand_cents(q app.rent_request) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select (coalesce((select sum(x.captured_cents - x.refunded_cents) from app.payment x where x.kind = 'manual' and x.status = 'succeeded'
      and x.reference in (select q.number union all select number from app.rental_extension where request_id = q.id and status = 'paid' union all select number from app.instalment where rent_request_id = q.id and status = 'paid'
        union all select number from app.rental_change where request_id = q.id)), 0)
    + app.cart_hand_cents(q) - coalesce((select sum(hand_cents) from app.rental_change where request_id = q.id), 0))::bigint $$;
create or replace function app.cart_hand_cents(q app.rent_request) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select greatest(least(cl.total_cents::bigint, y.captured_cents - y.refunded_cents), 0) from app.payment y join app.cart_checkout c on c.payment_id = y.id join app.cart_line cl on cl.cart_id = c.id and cl.request_id = q.id
    where y.id = q.payment_id and y.kind = 'manual' and y.status = 'succeeded'), 0)::bigint $$;
select pg_temp.patch_fn('app.rental_charges(app.rent_request)', $o$where e.request_id = q.id and e.status = 'paid') s$o$, $n$where e.request_id = q.id and e.status = 'paid'
          union select y2.id from app.rental_change x join app.payment y2 on y2.reference = x.number where x.request_id = q.id) s$n$);
select pg_temp.patch_fn('app.kept_cents(app.rent_request)', $o$coalesce((select sum(x.captured_cents - x.refunded_cents) from app.payment x where x.reference = q.number and x.kind = 'manual' and x.status = 'succeeded'), 0) + app.cart_hand_cents(q)$o$, $n$greatest(app.rental_hand_cents(q), 0)$n$);
select pg_temp.patch_fn('app.cancel_money(app.rent_request,text,bigint)', $o$select coalesce(sum(x.captured_cents - x.refunded_cents), 0) into v_hand from app.payment x where x.reference = q.number and x.kind = 'manual' and x.status = 'succeeded';$o$, $n$q := app.paid_price(q);
  v_hand := app.rental_hand_cents(q);$n$,
  $o$  v_hand := v_hand + app.cart_hand_cents(q);$o$, $n$  if v_hand < 0 then v_wallet := greatest(v_wallet + v_hand, 0); v_hand := 0; end if;$n$);

-- a refund of a changed price always waits for a person; a goodwill refund keeps its rule
do $$
declare d text := pg_get_functiondef('app.refund_add(uuid,bigint,text,uuid)'::regprocedure);
begin
  d := replace(d, 'p_reason text, p_asker uuid)', 'p_reason text, p_asker uuid, p_change boolean DEFAULT false)');
  d := replace(d, 'v_ok := p_asker is null or p_cents <= v_limit;', 'v_ok := not p_change and (p_asker is null or p_cents <= v_limit);');
  d := replace(d, 'asked_by, status, decided_by, decided_at)', 'asked_by, status, decided_by, decided_at, change)');
  d := replace(d, 'case when v_ok then now() end)' || chr(10), 'case when v_ok then now() end, p_change)' || chr(10));
  if d not like '%p_change boolean%' or d not like '%not p_change and%' or d not like '%decided_at, change)%' or d not like '%end, p_change)%' then raise exception 'refund_add: the text to change was not found'; end if;
  drop function app.refund_add(uuid, bigint, text, uuid);
  execute d;
end $$;
revoke all on function app.refund_add(uuid, bigint, text, uuid, boolean) from public, anon, authenticated;
grant execute on function app.refund_add(uuid, bigint, text, uuid, boolean) to service_role;
-- who may not approve it: the one who asked, and for a changed price everyone who ever lowered the price of this paid rental
create function app.refund_mine(a app.refund_ask) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select a.asked_by is not distinct from app.me() or (a.change and exists (select 1 from app.rental_change where request_id = a.request_id and settles and delta_cents < 0 and by_staff = app.me())) $$;
-- a cancellation leaves out money that already waits here: declining it would keep that money, so the reason says so
select pg_temp.patch_fn('app.d_approvals(jsonb)', $o$'mine', a.asked_by = app.me()$o$, $n$'mine', app.refund_mine(a)$n$,
  $o$'reason', a.reason,$o$, $n$'reason', a.reason || case when q.cancelled_at > a.created_at then '. The rental was cancelled after this was asked, and the cancellation refund does not include this money.' else '' end,$n$);
select pg_temp.patch_fn('app.d_refund_decide(jsonb)', $o$if a.asked_by = app.me() then raise exception 'You asked for this refund, so$o$, $n$if app.refund_mine(a) then raise exception 'You asked for this refund or lowered the price, so$n$,
  $o$  select * into a from app.refund_ask where id = app.uuid_of(p, 'id') for update;$o$, $n$  -- the rental first, as everywhere: a change of the price at this moment waits
  perform 1 from app.rent_request where id = (select request_id from app.refund_ask where id = app.uuid_of(p, 'id')) for update;
  select * into a from app.refund_ask where id = app.uuid_of(p, 'id') for update;$n$,
  $o$  update app.todo set done_at = now() where subject = 'refund:' || a.id and done_at is null;$o$, $n$  if not v_approve then perform app.change_put(a.request_id, a.parts); end if;
  update app.todo set done_at = now() where subject = 'refund:' || a.id and done_at is null;$n$);

-- One refund stands for the credit of a changed price: made again after each change, so it follows the price up and down.
create function app.change_credit_sync(p_request uuid, p_actor uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; a app.refund_ask; c app.rental_change; v_due bigint; v_need bigint; v_card bigint; v_hand bigint; v_paid_hand bigint; v_back text;
begin
  select * into q from app.rent_request where id = p_request for update;
  for a in delete from app.refund_ask where request_id = q.id and change and status = 'waiting' returning * loop
    perform app.change_put(q.id, a.parts);
    update app.todo set done_at = now() where subject = 'refund:' || a.id and done_at is null;
    insert into app.audit_log (actor, action, subject, detail) values (coalesce(p_actor::text, 'rules'), 'refund.replaced', a.id::text, jsonb_build_object('number', q.number, 'amount_cents', a.amount_cents));
  end loop;
  update app.alert set read_at = now() where code = 'refund_approval' and read_at is null and url = '/staff/approvals' and not exists (select 1 from app.refund_ask where status = 'waiting');
  for c in select x.* from app.rental_change x join app.todo t on t.subject = 'change_credit:' || x.id and t.done_at is null where x.request_id = q.id and x.hand_cents > 0 loop
    perform app.change_put(q.id, c.hand_parts);
    update app.rental_change set hand_cents = 0, hand_parts = null where id = c.id;
    update app.todo set done_at = now() where subject = 'change_credit:' || c.id and done_at is null;
  end loop;
  v_due := app.change_due_cents(q);
  if v_due > 0 then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('The price of ' || q.number || ' changed after it was paid: the renter still owes $' || app.dollars(v_due), 2, 'payment', 'change_due', 'finance', '/staff/requests/' || q.id, 'change_due:' || q.id)
      on conflict (subject) where done_at is null do update set title = excluded.title;
    return;
  end if;
  update app.todo set done_at = now() where subject = 'change_due:' || q.id and done_at is null;
  v_need := -v_due - coalesce((select sum(amount_cents) from app.refund_ask where request_id = q.id and change and status = 'declined'), 0);
  if v_need <= 0 then return; end if;
  select least(coalesce(sum(left_cents), 0), v_need) into v_card from app.rental_charges(q);
  if v_card > 0 then
    -- the person who lowered the price asked for it, whoever changed the rental last
    perform app.refund_add(q.id, v_card, 'The price of ' || q.number || ' went down after it was paid', coalesce((select by_staff from app.rental_change where request_id = q.id and settles and delta_cents < 0 order by created_at desc limit 1), p_actor), true);
    for a in select * from app.refund_ask where request_id = q.id and change and status = 'waiting' order by created_at, id loop
      update app.refund_ask set parts = app.change_take(q.id, -a.amount_cents) where id = a.id;
    end loop;
  end if;
  -- the rest was not paid by card: never more than what was paid another way or with credit
  v_paid_hand := greatest(app.rental_hand_cents(q), 0);
  v_hand := least(v_need - v_card, greatest(app.rental_hand_cents(q) + coalesce(q.wallet_cents, 0), 0));
  if v_hand > 0 then
    update app.rental_change set hand_cents = v_hand, hand_parts = app.change_take(q.id, -v_hand) where id = (select id from app.rental_change where request_id = q.id and settles order by created_at desc limit 1) returning * into c;
    v_back := concat_ws(' and ', case when v_paid_hand > 0 then '$' || app.dollars(least(v_hand, v_paid_hand)) || ' back by hand' end, case when v_hand > v_paid_hand then '$' || app.dollars(v_hand - v_paid_hand) || ' back as credit on Wallets' end);
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Give ' || v_back || ': the price of ' || q.number || ' went down', 1, 'payment', 'change_credit', 'finance', '/staff/requests/' || q.id, 'change_credit:' || c.id)
      on conflict (subject) where done_at is null do nothing;
  end if;
end $$;

select pg_temp.patch_fn('app.rental_cancel(uuid,text,uuid,text,bigint)', $o$where subject in ('request:' || q.id, 'terms:' || q.id)$o$, $n$where subject in ('request:' || q.id, 'terms:' || q.id, 'change_due:' || q.id)$n$);
-- a rental with an open balance is not paid out yet
select pg_temp.patch_fn('app.lister_withdraw(uuid)',
  $o$into v_sum from app.rent_request where lister_id = p_lister and status in ('closed', 'cancelled') and payment_id is not null and payout_id is null;$o$,
  $n$into v_sum from app.rent_request where lister_id = p_lister and status in ('closed', 'cancelled') and payment_id is not null and payout_id is null and app.change_due_cents(rent_request) <= 0;$n$,
  $o$and payment_id is not null and payout_id is null and coalesce(lister_earnings_cents, 0) > 0$o$, $n$and payment_id is not null and payout_id is null and coalesce(lister_earnings_cents, 0) > 0 and app.change_due_cents(rent_request) <= 0$n$);
select pg_temp.patch_fn('app.lister_balance(uuid)', $o$when q.status in ('closed', 'cancelled') and q.payout_id is null then 'available'$o$, $n$when q.status in ('closed', 'cancelled') and q.payout_id is null then case when app.change_due_cents(q) > 0 then 'pending' else 'available' end$n$);

-- the books: a balance, or its refund, is split like the changes it settles (fee, commission, tax, the lister's part)
create function app.change_ledger(v jsonb, p_lister uuid) returns jsonb language sql immutable set search_path = app, pg_temp as $$
  select case when app.parts_total(v) <> 0 then jsonb_build_array(jsonb_build_object('a', '4000', 'cents', g * (v ->> 'f')::bigint), jsonb_build_object('a', '4010', 'cents', g * (v ->> 'c')::bigint), jsonb_build_object('a', '2100', 'cents', g * (v ->> 't')::bigint),
      jsonb_build_object('a', '2000', 'party', p_lister, 'cents', g * ((v ->> 's')::bigint - (v ->> 'c')::bigint + (v ->> 'h')::bigint))) end from (select sign(app.parts_total(v))::integer g) x $$;
select pg_temp.patch_fn('app.ledger_parts(text,text)', $o$  elsif p_ref like 'AJT-%' then$o$, $n$  elsif p_ref like 'AJM-%' then
    return (select app.ledger_rental_parts(q2) from app.instalment i join app.rent_request q2 on q2.id = i.rent_request_id where i.number = p_ref);
  elsif p_ref like 'AJD-%' then
    return (select coalesce(app.change_ledger((select f.parts from app.payment_request f where f.reference = p_ref and f.status = 'paid' order by f.settled_at desc limit 1), q2.lister_id), app.ledger_rental_parts(q2))
      from app.rental_change c join app.rent_request q2 on q2.id = c.request_id where c.number = p_ref);
  elsif p_ref like 'AJT-%' then$n$);
-- After a cancellation of a changed rental the books go back to what is kept: the lister's part, the fees and the tax that were not
-- given back, and a price cut whose refund was declined (unallocated). Each refund takes its share of what is still too much. Null: not such a rental (a cart is booked as a whole).
create function app.ledger_left(q app.rent_request, p_cents bigint) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v jsonb; v_sum bigint; v_day date := (q.cancelled_at at time zone 'America/Toronto')::date; v_keep boolean := coalesce(q.lister_earnings_cents, 0) + coalesce(q.commission_cents, 0) > 0;
begin
  if q.cancelled_at is null or not exists (select 1 from app.rental_change where request_id = q.id and settles) or exists (select 1 from app.cart_checkout where payment_id = q.payment_id) then return null; end if;
  q := app.paid_price(q);
  select jsonb_agg(jsonb_build_object('a', a, 'party', case when a in ('2000', '2200') then q.lister_id end, 'cents', c)), sum(c) into v, v_sum from (
    select a, sum(c)::bigint c from (
      select case when l.account_code like '40%' then '4900' else l.account_code end a, l.credit_cents - l.debit_cents c from app.journal j join app.journal_line l on l.journal_id = j.id
        where j.ref in (select q.number union all select number from app.rental_extension where request_id = q.id union all select number from app.instalment where rent_request_id = q.id union all select number from app.rental_change where request_id = q.id)
          and j.memo !~ '^(Deposit hold|Wallet (gift|reimbursement|adjust))' and j.kind in ('payment', 'refund', 'wallet') and l.account_code not in ('1000', '1010', '2300', '5000')
      union all select k.a, -app.ledger_base(k.c, q.currency, v_day) from (values ('2000', q.lister_earnings_cents), ('4900', q.renter_fee_cents + q.commission_cents), ('2100', q.tax_cents - q.handoff_tax_cents), ('5020', -q.discount_cents), ('2400', greatest(-app.parts_total(q.change_open), 0))) k (a, c) where v_keep) x group by a) y where c <> 0;
  -- never more than what is too much: a rest is a fee that was given back
  if coalesce(v_sum, 0) < p_cents then v := coalesce(v, '[]') || jsonb_build_array(jsonb_build_object('a', '4900', 'cents', p_cents - coalesce(v_sum, 0))); end if;
  return v;
end $$;
-- credit that went back for a changed price is split like the change, as money to a card is
select pg_temp.patch_fn('app.ledger_wallet(app.wallet_entry)', $o$  if w.kind = 'spent' and v_parts$o$, $n$  if w.kind in ('returned', 'refund') and q.id is not null then
    v_parts := coalesce(app.ledger_left(q, v_amt), app.change_ledger((select parts from app.refund_ask where id = w.refund_ask_id and change), q.lister_id), v_parts); end if;
  if w.kind = 'spent' and v_parts$n$);
select pg_temp.patch_fn('app.ledger_refund(app.payment)', $o$  return app.ledger_post('refund:'$o$, $n$  v_parts := coalesce((select app.ledger_left(q, v_amt) from app.refund_ask a join app.rent_request q on q.id = a.request_id
    where a.refund_id = x.refund_id or (a.payment_id = x.parent_id and a.status = 'sending' and a.amount_cents = x.amount_cents) limit 1), v_parts);
  return app.ledger_post('refund:'$n$,
  $o$  v_amt := app.ledger_base(x.amount_cents$o$, $n$  v_parts := coalesce((select (select jsonb_agg(case when e ->> 'a' like '40%' then e || '{"a": "4900"}' else e end) from jsonb_array_elements(app.change_ledger(a.parts, q.lister_id)) e)
    from app.refund_ask a join app.rent_request q on q.id = a.request_id where a.change and (a.refund_id = x.refund_id or (a.payment_id = x.parent_id and a.status = 'sending' and a.amount_cents = x.amount_cents)) limit 1), v_parts);
  v_amt := app.ledger_base(x.amount_cents$n$,
  $o$app.ledger_cancel_parts(q)$o$, $n$app.ledger_cancel_parts(app.paid_price(q))$n$);

-- ------------------------------------------------------------------ 4. staff change an offer or a rental
create function app.transfer_reported(p_refs text[]) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.payment_request where reference = any (p_refs) and status = 'open' and sent_at is not null and expires_at > now()) $$;
-- what changed since the people were last told, as one email to each side
create function app.change_notices(p_request uuid) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare q app.rent_request; l app.listing; r app.account; o app.account; f app.rent_offer; b jsonb; v_note text; d jsonb;
begin
  select * into q from app.rent_request where id = p_request; select * into l from app.listing where id = q.listing_id;
  select * into r from app.account where id = q.renter_id; select * into o from app.account where id = q.lister_id;
  select before into b from app.rental_change where request_id = q.id and told_at is null order by created_at limit 1;
  if b is null then select before into b from app.rental_change where request_id = q.id order by created_at desc limit 1; end if;
  select note into v_note from app.rental_change where request_id = q.id order by created_at desc limit 1;
  d := jsonb_build_object('title', l.title, 'slug', l.slug, 'number', q.number, 'id', q.id, 'old_start', b ->> 'start', 'old_end', b ->> 'end', 'start_date', q.start_date, 'end_date', q.end_date, 'currency', q.currency, 'note', v_note, 'changed', true);
  if q.status = 'offered' then
    select * into f from app.rent_offer where request_id = q.id and status = 'open';
    d := d || jsonb_build_object('expires_at', f.expires_at);
  end if;
  return jsonb_build_array(
    jsonb_build_object('code', case when q.status = 'offered' then 'rent_offer_ready' else 'renter_price_changed' end, 'to', jsonb_build_array(r.email), 'data', d || jsonb_build_object('first', app.first_name(r.name), 'renter_first', app.first_name(r.name),
      'days', q.days, 'billable_days', q.billable_days, 'units', q.units, 'subtotal_cents', q.subtotal_cents, 'renter_fee_cents', q.renter_fee_cents, 'tax_cents', q.tax_cents, 'old_total_cents', (b ->> 'total')::integer, 'total_cents', q.total_cents, 'paid', q.status <> 'accepted',
      'due_cents', case when q.status = 'accepted' then q.total_cents else greatest(app.change_due_cents(q), 0) end,
      'credit_cents', coalesce((select sum(amount_cents) from app.refund_ask where request_id = q.id and change and status = 'waiting'), 0) + coalesce((select sum(c.hand_cents) from app.rental_change c join app.todo t on t.subject = 'change_credit:' || c.id and t.done_at is null where c.request_id = q.id), 0),
      'plan', q.payment_plan, 'by_hand', q.status not in ('offered', 'accepted') and q.payment_plan in ('full', 'monthly') and q.payment_id is null)),
    jsonb_build_object('code', 'lister_price_changed', 'to', jsonb_build_array(o.email), 'data', (d - 'note') || jsonb_build_object('first', app.first_name(o.name), 'old_earnings_cents', (b ->> 'earnings')::integer, 'lister_earnings_cents', q.lister_earnings_cents)));
end $$;

create function app.d_request_change(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; n app.rent_request; l app.listing; c app.rental_change; i app.instalment; m jsonb; v_today date := (now() at time zone 'America/Toronto')::date; v_start date; v_end date; v_price integer := app.cents_of(p ->> 'price');
  v_ship integer; v_old integer; v_new integer; v_tell boolean := coalesce((p ->> 'tell')::boolean, true); v_note text := nullif(btrim(left(coalesce(p ->> 'note', ''), 2000)), ''); v_paid boolean; v_days boolean; p0 jsonb; p1 jsonb; v_left integer; v_take integer; v_notices jsonb; v_parts jsonb;
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') for update;
  if q.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if q.status not in ('offered', 'accepted', 'confirmed', 'active', 'returned', 'closed') then
    raise exception '%', case when q.status in ('new', 'needs_info') then 'The lister has not answered yet. They can accept, or send an offer with other days or another price.' else 'This request has ended, so its price does not change.' end using errcode = 'P0001'; end if;
  begin v_start := coalesce(nullif(p ->> 'start', '')::date, q.start_date); v_end := coalesce(nullif(p ->> 'end', '')::date, q.end_date);
  exception when others then raise exception 'Check the days.' using errcode = 'P0001'; end;
  v_ship := coalesce(app.cents_of(p ->> 'delivery'), q.handoff_cents);
  if v_ship > 0 and q.handoff = 'pickup' then raise exception 'This rental is picked up, so it has no delivery price.' using errcode = 'P0001'; end if;
  v_days := v_start <> q.start_date or v_end <> q.end_date;
  if v_days then
    if q.start_at is not null then raise exception 'The hours of an hourly rental cannot be moved here. Change its price, or cancel it and ask for a new request.' using errcode = 'P0001'; end if;
    if v_end < v_start then raise exception 'The last day must be on or after the first day.' using errcode = 'P0001'; end if;
    if q.status = 'closed' then raise exception 'This rental is closed, so its days stay as they are. Change the price instead.' using errcode = 'P0001'; end if;
    if v_start <> q.start_date and q.status in ('active', 'returned') then raise exception 'The item is already picked up, so the first day stays %.', to_char(q.start_date, 'FMMonth FMDD') using errcode = 'P0001'; end if;
    if q.status in ('offered', 'accepted', 'confirmed') and (v_end < v_today or (v_start <> q.start_date and v_start < v_today)) then raise exception 'Choose days from today on.' using errcode = 'P0001'; end if;
    if v_end - v_start > q.end_date - q.start_date and v_end - v_start + 1 > app.setting_int('request_max_days') + 60 then raise exception 'A rental can cover up to % days.', app.setting_int('request_max_days') + 60 using errcode = 'P0001'; end if;
  end if;
  if v_price is not null and (v_price < 100 or v_price > 50000000) then raise exception 'Enter a price for the whole rental of at least 1 dollar.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = q.listing_id for update;
  if v_days and (v_start < q.start_date or v_end > q.end_date) and app.units_free(l, v_start, v_end, null, null, q.id) < q.units then raise exception '%', app.not_free_words(l.id, 'Those days are not free. Choose other days.') using errcode = 'P0001'; end if;
  if q.status = 'closed' and q.payout_id is not null then raise exception 'This rental was already paid out to the lister. Use a refund instead.' using errcode = 'P0001'; end if;
  if q.company_invoice_id is not null then raise exception 'This rental is on a company invoice that was sent. Agree the difference with the company.' using errcode = 'P0001'; end if;
  if q.cash_received_at is not null then raise exception 'The cash for this rental was already taken. Settle the difference in cash between the renter and the lister.' using errcode = 'P0001'; end if;
  v_paid := q.status not in ('offered', 'accepted') and q.payment_plan in ('full', 'monthly') and q.payment_id is not null;  -- confirmed without a payment: what was paid is not known here
  if app.transfer_reported(array[q.number] || coalesce((select array_agg(number) from app.rental_change where request_id = q.id), '{}') || coalesce((select array_agg(k.number) from app.cart_line cl join app.cart_checkout k on k.id = cl.cart_id where cl.request_id = q.id), '{}')) then
    raise exception 'The renter says an e-Transfer for this rental is on its way. Record it on Money first, then change the price.' using errcode = 'P0001'; end if;
  if v_end <> q.end_date and exists (select 1 from app.rental_extension e join app.payment_customer k on k.party_id = q.renter_id and k.method_id is not null where e.request_id = q.id and e.status = 'accepted' and e.no_card is not true) then
    raise exception 'An extension of this rental is being charged. Wait a few minutes, then change the days.' using errcode = 'P0001'; end if;

  -- the rental price: what staff typed, or the agreed price of each day. Add-ons, the tip and the promo stay as agreed.
  v_old := q.subtotal_cents - q.addons_cents;
  if q.start_at is null then
    m := app.rental_price_map(q);
    if v_start <> q.start_date then m := (select jsonb_agg(jsonb_build_object('a', (e ->> 'a')::date + (v_start - q.start_date), 'b', (e ->> 'b')::date + (v_start - q.start_date), 'c', e -> 'c') order by e ->> 'a') from jsonb_array_elements(m) e); end if;
    if v_price is not null then m := jsonb_build_array(jsonb_build_object('a', v_start, 'b', v_end, 'c', v_price));
    elsif v_days and v_end > (m -> -1 ->> 'b')::date then
      m := m || jsonb_build_array(jsonb_build_object('a', (m -> -1 ->> 'b')::date + 1, 'b', v_end, 'c', round(app.price_map_day(l, m) * app.billed_days(l, (m -> -1 ->> 'b')::date + 1, v_end))::integer));
    end if;
  end if;
  v_new := coalesce(v_price, case when v_days then app.price_map_cents(l, m, v_end) else v_old end);
  if v_new = v_old and v_ship = q.handoff_cents and not v_days then raise exception 'Change the days, the price or the delivery first.' using errcode = 'P0001'; end if;

  p0 := app.price_parts(q, q.subtotal_cents, q.handoff_cents); p1 := app.price_parts(q, v_new + q.addons_cents, v_ship);
  n := q;
  n.start_date := v_start; n.end_date := v_end; n.subtotal_cents := v_new + q.addons_cents; n.handoff_cents := v_ship;
  n.renter_fee_cents := q.renter_fee_cents + (p1 ->> 'fee')::integer - (p0 ->> 'fee')::integer;
  n.tax_cents := q.tax_cents + (p1 ->> 'tax')::integer - (p0 ->> 'tax')::integer;
  n.handoff_tax_cents := coalesce((select sum(round(v_ship * t.bps / 10000.0)) from app.tax_rule t where t.active and t.applies_to = 'both'), 0)::integer;
  n.commission_cents := coalesce(q.commission_cents, 0) + (p1 ->> 'commission')::integer - (p0 ->> 'commission')::integer;
  n.lister_earnings_cents := coalesce(q.lister_earnings_cents, 0) + (n.subtotal_cents - q.subtotal_cents) - (n.commission_cents - coalesce(q.commission_cents, 0)) + (v_ship - q.handoff_cents);
  n.total_cents := coalesce(q.total_cents, 0) + (n.subtotal_cents - q.subtotal_cents) + (n.renter_fee_cents - q.renter_fee_cents) + (n.tax_cents - q.tax_cents) + (v_ship - q.handoff_cents);
  if n.total_cents <= 0 or n.lister_earnings_cents < 0 then raise exception 'That leaves nothing to pay. Cancel the rental instead, or enter a higher price.' using errcode = 'P0001'; end if;

  update app.rental_extension set status = 'cancelled', answered_at = now() where request_id = q.id and status in ('asked', 'accepted') and v_end <> q.end_date;
  update app.rent_request set start_date = v_start, end_date = v_end, subtotal_cents = n.subtotal_cents, handoff_cents = v_ship, renter_fee_cents = n.renter_fee_cents, tax_cents = n.tax_cents, handoff_tax_cents = n.handoff_tax_cents,
      commission_cents = n.commission_cents, lister_earnings_cents = n.lister_earnings_cents, total_cents = n.total_cents, price_map = m, billable_days = case when q.start_at is null then greatest(app.billed_days(l, v_start, v_end), 1) else billable_days end,
      signed_at = case when q.status = 'accepted' then null else signed_at end, sign_request_id = case when q.status = 'accepted' then null else sign_request_id end,
      answered_at = case when q.status = 'accepted' then now() else answered_at end, renter_chased_at = case when q.status = 'accepted' then null else renter_chased_at end,
      reminded_pickup_at = case when v_start <> q.start_date then null else reminded_pickup_at end, reminded_return_at = case when v_end <> q.end_date then null else reminded_return_at end,
      late_first_at = case when v_end <> q.end_date then null else late_first_at end, late_final_at = case when v_end <> q.end_date then null else late_final_at end
    where id = q.id;
  perform app.pay_links_close(q.id, q.number);
  if q.status = 'offered' then
    update app.rent_offer set status = 'replaced', decided_at = now() where request_id = q.id and status = 'open';
    insert into app.rent_offer (request_id, start_date, end_date, subtotal_cents, note, expires_at) values (q.id, v_start, v_end, n.subtotal_cents, v_note, now() + make_interval(hours => coalesce(app.setting_int('offer_expiry_hours'), 24)));
  end if;
  insert into app.rental_change (request_id, by_staff, note, before, after, delta_cents, fee_cents, commission_cents, tax_cents, earnings_cents, settles)
    values (q.id, app.me(), v_note, jsonb_build_object('start', q.start_date, 'end', q.end_date, 'rental', v_old, 'delivery', q.handoff_cents, 'total', q.total_cents, 'earnings', q.lister_earnings_cents),
      jsonb_build_object('start', v_start, 'end', v_end, 'rental', v_new, 'delivery', v_ship, 'total', n.total_cents, 'earnings', n.lister_earnings_cents), n.total_cents - coalesce(q.total_cents, 0), n.renter_fee_cents - q.renter_fee_cents,
      n.commission_cents - coalesce(q.commission_cents, 0), n.tax_cents - q.tax_cents, n.lister_earnings_cents - coalesce(q.lister_earnings_cents, 0), v_paid) returning * into c;
  if v_paid then
    -- a paid rental's links for the old balance close; a monthly plan first drops what is not due yet, last payment first
    update app.payment_request set status = 'canceled' where status = 'open' and reference in (select number from app.rental_change where request_id = q.id);
    v_left := -c.delta_cents;
    for i in select * from app.instalment where rent_request_id = q.id and status = 'due' and due_on > v_today order by seq desc for update loop
      exit when v_left <= 0;
      v_take := least(v_left, i.amount_cents);
      if v_take = i.amount_cents then update app.instalment set status = 'cancelled' where id = i.id; else update app.instalment set amount_cents = amount_cents - v_take where id = i.id; end if;
      update app.rental_change set plan_cents = plan_cents + v_take where id = c.id; v_left := v_left - v_take;
    end loop;
    -- what the plan took is settled at once; the rest is open
    v_parts := jsonb_build_object('s', n.subtotal_cents - q.subtotal_cents, 'h', v_ship - q.handoff_cents, 'f', c.fee_cents, 't', c.tax_cents, 'x', n.handoff_tax_cents - q.handoff_tax_cents, 'c', c.commission_cents);
    perform app.change_put(q.id, v_parts);
    perform app.change_put(q.id, app.parts_share(v_parts, -(select plan_cents from app.rental_change where id = c.id)), -1);
    perform app.change_credit_sync(q.id, app.me());
  end if;
  insert into app.rent_request_message (request_id, from_role, body, staff_only, author) values (q.id, 'staff', left('Changed: ' || case when v_days then to_char(q.start_date, 'FMMon FMDD') || ' to ' || to_char(q.end_date, 'FMMon FMDD') || ' is now ' || to_char(v_start, 'FMMon FMDD') || ' to ' || to_char(v_end, 'FMMon FMDD') || '. ' else '' end
    || 'Total $' || app.dollars(coalesce(q.total_cents, 0)) || ' is now $' || app.dollars(n.total_cents) || '. ' || case when v_tell then 'The renter and the lister were emailed.' else 'Nobody was emailed.' end || coalesce(' Message: ' || v_note, ''), 2000), true, app.me());
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'rental.changed', q.id::text, jsonb_build_object('number', c.number, 'before', c.before, 'after', c.after, 'told', v_tell));
  if v_tell then
    v_notices := app.change_notices(q.id);
    update app.rental_change set told_at = now() where request_id = q.id and told_at is null;
    if q.status = 'offered' then perform app.push_notify(q.renter_id, null, 'offers', 'Your offer changed', l.title || ': open it to see the new days and price.', '/account/requests/' || q.id, 'request-' || q.number); end if;
  end if;
  perform app.live_bump(array['requests', 'approvals']);
  return jsonb_build_object('ok', true, 'number', c.number, 'told', v_tell, 'currency', q.currency, 'total_cents', n.total_cents, 'due_cents', app.change_due_cents((select x from app.rent_request x where x.id = q.id)), 'notices', coalesce(v_notices, '[]'));
end $$;
-- a change that was saved quietly, emailed later
create function app.d_request_change_send(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; v jsonb;
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') for update;
  if not exists (select 1 from app.rental_change where request_id = q.id and told_at is null) then raise exception 'The renter and the lister already know about every change.' using errcode = 'P0001'; end if;
  if q.status not in ('offered', 'accepted', 'confirmed', 'active', 'returned', 'closed') then raise exception 'This request has ended.' using errcode = 'P0001'; end if;
  v := app.change_notices(q.id);
  update app.rental_change set told_at = now() where request_id = q.id and told_at is null;
  insert into app.rent_request_message (request_id, from_role, body, staff_only, author) values (q.id, 'staff', 'The last change was emailed to the renter and the lister.', true, app.me());
  return jsonb_build_object('ok', true, 'notices', v);
end $$;

-- ------------------------------------------------------------------ 5. offers: the lister changes an open one, the renter answers the one on the screen
select pg_temp.patch_fn('app.rental_offer(uuid,uuid,date,date,integer,text)',
  $o$if v.status not in ('new', 'needs_info') then raise exception 'This request was already answered.'$o$, $n$if v.status not in ('new', 'needs_info', 'offered') then raise exception '%', case when v.status in ('accepted', 'confirmed', 'active', 'returned') then 'The renter already said yes. Ask our team to change the days or the price.' else 'This request was already answered.' end$n$,
  $o$  insert into app.rent_offer (request_id$o$, $n$  if v.status = 'offered' then
    v_again := true;
    update app.rent_offer set status = 'replaced', decided_at = now() where request_id = v.id and status = 'open';
  end if;
  insert into app.rent_offer (request_id$n$,
  $o$  q := app.quote(l, v_start, v_end, v.units, null, p_subtotal_cents);$o$, $n$  -- an open offer keeps its price a day when only the days change
  v_sub := p_subtotal_cents;
  if v.status = 'offered' and v_sub is null then v_sub := greatest(round(app.price_map_day(l, app.rental_price_map(v)) * greatest(app.billed_days(l, v_start, v_end), 1))::integer, 100); end if;
  q := app.quote(l, v_start, v_end, v.units, null, v_sub);$n$,
  $o$answer_token_hash = null where id = v.id returning * into v;$o$, $n$answer_token_hash = null, price_map = null where id = v.id returning * into v;$n$,
  $o$v_offer uuid;$o$, $n$v_offer uuid; v_sub integer; v_again boolean := false;$n$,
  $o$  perform app.live_bump(array['requests']);$o$, $n$  if v_again then perform app.push_notify(v.renter_id, null, 'offers', 'Your offer changed', l.title || ': open it to see the new days and price.', '/account/requests/' || v.id, 'request-' || v.number); end if;
  perform app.live_bump(array['requests']);$n$,
  $o$'expires_at', v_expires, 'note', p_note)$o$, $n$'expires_at', v_expires, 'note', nullif(app.mask_contact(btrim(coalesce(p_note, ''))), ''), 'changed', v_again, 'total_cents', (select total_cents from app.rent_request where id = v.id))$n$);
select pg_temp.patch_fn('app.rental_offer_answer(uuid,uuid,boolean)', $o$'This offer has expired. Send a new request.'$o$, $n$'This offer has expired. Ask again to see if the days are still free.'$n$);
create or replace function app.api_request_offer_answer(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if p ? 'offer_id' then
    perform 1 from app.rent_request where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') for update;
    if exists (select 1 from app.rent_offer where request_id = app.uuid_of(p, 'id') and status = 'open' and id::text is distinct from p ->> 'offer_id') then
      raise exception 'The offer changed while this page was open. Read the new days and price, then answer.' using errcode = 'P0001'; end if;
  end if;
  return app.rental_offer_answer(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), coalesce((p ->> 'accept')::boolean, false));
end $$;
select pg_temp.patch_fn('app.api_request_view(jsonb)', $o$and a.status <> 'declined')$o$, $n$and (a.status <> 'declined' or a.change))$n$,
  $o$'offer', (select jsonb_build_object('start_date'$o$, $n$'offer', (select jsonb_build_object('id', f.id, 'start_date'$n$);
-- the same request again: an offer that ended, a request that was declined or cancelled
create function app.api_request_again(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; l app.listing;
begin
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') for update;
  if q.id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  -- an offer past its time is ended here, not only by the next tick
  if q.status = 'offered' and exists (select 1 from app.rent_offer where request_id = q.id and status = 'open' and expires_at < now()) then
    update app.rent_offer set status = 'expired', decided_at = now() where request_id = q.id and status = 'open';
    update app.rent_request set status = 'expired' where id = q.id returning * into q;
    update app.todo set done_at = now() where subject = 'request:' || q.id and done_at is null;
  end if;
  if q.status not in ('declined', 'expired', 'cancelled') then raise exception 'This request is still open.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = q.listing_id;
  return app.api_request_create(jsonb_strip_nulls(jsonb_build_object('slug', l.slug, 'account_id', q.renter_id, 'start', q.start_date, 'end', q.end_date, 'units', q.units, 'how', q.book_choice,
    'hours', trim(trailing '.' from trim(trailing '0' from q.hours::text)), 'start_time', to_char(q.start_at at time zone 'America/Toronto', 'HH24:MI'), 'handoff', q.handoff, 'handoff_address', q.handoff_address, 'handoff_postal', q.handoff_postal,
    'tip_percent', q.tip_percent::text, 'tip', case when q.tip_percent is null and q.tip_cents > 0 then app.dollars(q.tip_cents) end,
    'addons', (select jsonb_object_agg(a ->> 'id', a -> 'qty') from jsonb_array_elements(q.addons) a),
    'answers', (select jsonb_object_agg(s ->> 'id', case when s ->> 'kind' = 'agree' then 'yes' else a ->> 'value' end) from jsonb_array_elements(app.checkout_steps_for(l.category_id)) s join jsonb_array_elements(q.checkout_answers) a on a ->> 'label' = s ->> 'label'))));
end $$;

-- ------------------------------------------------------------------ 6. extensions: the booked price, and each day once
select pg_temp.patch_fn('app.api_extension_ask(jsonb)', $o$v_quote := app.quote(l, q.end_date + 1, v_end, q.units);$o$, $n$v_quote := app.extension_quote(q, l, v_end);$n$,
  $o$  if not exists (select 1 from app.payment_customer k$o$, $n$  -- days that were taken off and whose money is not back yet: a person puts them back, so they are not billed twice
  if exists (select 1 from app.refund_ask a where a.request_id = q.id and a.change and a.status in ('waiting', 'declined')) or exists (select 1 from app.rental_change c join app.todo t on t.subject = 'change_credit:' || c.id and t.done_at is null where c.request_id = q.id) then
    raise exception 'Money for days taken off this rental has not gone back to you. Send our team a message to add days, so you do not pay for them twice.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'cards', 'true') <> 'false' and not exists (select 1 from app.payment_customer k$n$,
  $o$total_cents, currency, status, answered_at)$o$, $n$total_cents, currency, status, no_card, answered_at)$n$,
  $o$then 'accepted' else 'asked' end, case$o$, $n$then 'accepted' else 'asked' end, coalesce(p ->> 'cards', 'true') = 'false', case$n$);
-- extra days agreed while cards are off wait for the renter's e-Transfer: until it is on its way the renter can take them back, or ask for other days
select pg_temp.patch_fn('app.extension_json(app.rental_extension)', $o$'error', x.error,$o$, $n$'error', x.error, 'can_withdraw', x.status = 'asked' or (x.status = 'accepted' and coalesce(x.no_card, false)),$n$);
select pg_temp.patch_fn('app.api_extension_answer(jsonb)', $o$  select e.* into x$o$, $n$  perform 1 from app.rent_request where id = (select request_id from app.rental_extension where id = app.uuid_of(p, 'extension_id')) for update;  -- the rental first (payreq_lock)
  select e.* into x$n$,
  $o$and e.status = 'asked' and$o$, $n$and (e.status = 'asked' or (e.status = 'accepted' and e.no_card and q2.renter_id = app.uuid_of(p, 'account_id'))) and$n$,
  $o$  if v_who = 'renter' then$o$, $n$  if v_who = 'renter' then
    if app.transfer_reported(array[x.number]) then raise exception 'You told us your e-Transfer for these days is on its way. Send our team a message to change them.' using errcode = 'P0001'; end if;
    update app.payment_request set status = 'canceled' where reference = x.number and status = 'open';
    if x.status = 'accepted' then perform app.push_notify(q.lister_id, null, 'bookings', 'Extra days withdrawn', l.title || ': the renter took back the extra days. The rental ends as agreed.', '/account/requests/' || q.id, 'request-' || q.number); end if;$n$);
select pg_temp.patch_fn('app.api_extension_view(jsonb)', $o$(app.quote(l, q.end_date + 1, o.d, q.units) ->> 'total_cents')$o$, $n$(app.extension_quote(q, l, o.d) ->> 'total_cents')$n$);
-- a payment that arrived for something already paid or no longer due is matched by a person, never sent back by itself
create function app.paid_for_nothing(p_ref text, p_payment uuid) returns void language sql security definer set search_path = app, pg_temp as $$
  insert into app.todo (title, priority, source, kind, role, url, subject)
    select p_ref || ' was paid but nothing was open on it. Match the $' || app.dollars(y.captured_cents) || ' or give it back', 1, 'payment', 'paid_for_nothing', 'finance', '/staff/money', 'paid_for_nothing:' || y.id from app.payment y where y.id = p_payment
    on conflict (subject) where done_at is null do nothing $$;
select pg_temp.patch_fn('app.api_extension_result(jsonb)', $o$  select * into x from$o$, $n$  perform 1 from app.rent_request where id = (select request_id from app.rental_extension where id = app.uuid_of(p, 'id')) for update;  -- the rental first (payreq_lock)
  select * into x from$n$,
  $o$  if x.id is null then return$o$, $n$  if x.id is null and p ->> 'payment_id' is not null and not exists (select 1 from app.rental_extension where payment_id = app.uuid_of(p, 'payment_id')) then
    perform app.paid_for_nothing((select number from app.rental_extension where id = app.uuid_of(p, 'id')), app.uuid_of(p, 'payment_id')); end if;
  if x.id is null then return$n$,
  $o$  update app.rent_request set end_date = x.new_end,$o$, $n$  update app.rent_request set price_map = app.price_map_cut(l, app.rental_price_map(q), x.old_end) || jsonb_build_array(jsonb_build_object('a', x.old_end + 1, 'b', x.new_end, 'c', (v ->> 'subtotal_cents')::integer)), end_date = x.new_end,$n$,
  $o$  update app.rental_extension set status = 'paid', payment_id = y.id, tried_at = now(), error = null where id = x.id returning * into x;$o$, $n$  q.price_map := app.rental_price_map(q);  -- before this one counts as paid
  update app.rental_extension set status = 'paid', payment_id = y.id, tried_at = now(), error = null where id = x.id returning * into x;$n$,
  $o$app.price_map_cut(l, app.rental_price_map(q), x.old_end)$o$, $n$app.price_map_cut(l, q.price_map, x.old_end)$n$,
  $o$status = 'failed', tried_at = now(),$o$, $n$status = 'failed', no_card = coalesce(no_card, false), tried_at = now(),$n$,
  $o$'card', y.card_brand || ' ending ' || y.card_last4$o$, $n$'card', coalesce(y.card_brand || ' ending ' || y.card_last4, 'e-Transfer')$n$);

-- ------------------------------------------------------------------ 7. what is still to pay
-- the rental a reference belongs to (AJM monthly payment, AJE extension, AJX charge, AJD changed price)
create function app.owed_request(p_ref text) returns uuid language sql stable security definer set search_path = app, pg_temp as $$
  select case split_part(p_ref, '-', 1) when 'AJM' then (select rent_request_id from app.instalment where number = p_ref) when 'AJE' then (select request_id from app.rental_extension where number = p_ref)
    when 'AJX' then (select request_id from app.claim where number = p_ref) when 'AJD' then (select request_id from app.rental_change where number = p_ref) end $$;
-- the amount that can be paid on it right now; 0 when nothing is. A month the card refused for good and the rest of a charge stay open
-- only while Finance's To do is: closing it says that it was settled another way.
create function app.todo_open(p_subject text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$ select exists (select 1 from app.todo where subject = p_subject and done_at is null) $$;
create function app.owed_cents(p_ref text) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(case split_part(p_ref, '-', 1)
    when 'AJM' then (select i.amount_cents from app.instalment i join app.rent_request q on q.id = i.rent_request_id where i.number = p_ref and i.status in ('due', 'failed') and (i.tries < coalesce(app.setting_int('instalment_max_tries'), 3) or app.todo_open('instalment:' || i.id)) and i.due_on <= (now() at time zone 'America/Toronto')::date and q.status in ('confirmed', 'active', 'returned', 'closed'))
    -- an extension the card did not pay, or one with no card to charge: while its days can still be added
    when 'AJE' then (select e.total_cents from app.rental_extension e join app.rent_request q on q.id = e.request_id join app.listing l on l.id = q.listing_id where e.number = p_ref and e.no_card is not null and q.status in ('confirmed', 'active') and e.old_end = q.end_date and e.new_end >= (now() at time zone 'America/Toronto')::date
        and (e.status = 'failed' or (e.status = 'accepted' and (e.no_card or e.answered_at < now() - interval '15 minutes' or not exists (select 1 from app.payment_customer k where k.party_id = q.renter_id and k.method_id is not null))))
        and not exists (select 1 from app.rental_extension o where o.request_id = q.id and o.created_at > e.created_at) and app.units_free(l, e.old_end + 1, e.new_end, null, null, q.id) >= q.units)
    -- a charge: the part that could not be collected, or all of it when there is no hold and no card
    when 'AJX' then (select case when c.status = 'charged' and app.todo_open('claim-balance:' || c.id) then greatest(c.approved_cents - c.collected_cents, 0) when c.status = 'approved' and app.todo_open('claim-capture:' || c.id) and (c.extra_error is not null
          or (not exists (select 1 from app.payment y where y.id = q.deposit_payment_id and y.status in ('authorized', 'succeeded')) and not exists (select 1 from app.payment_customer k where k.party_id = q.renter_id and k.method_id is not null))) then c.approved_cents end
        from app.claim c join app.rent_request q on q.id = c.request_id where c.number = p_ref)
    when 'AJD' then (select greatest(app.change_due_cents(q), 0) from app.rental_change c join app.rent_request q on q.id = c.request_id where c.number = p_ref and c.settles)
  end, 0)::bigint $$;
create function app.owed_rows(p_account uuid, p_request uuid default null) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with q as (select * from app.rent_request where renter_id = p_account and (p_request is null or id = p_request) and status in ('accepted', 'confirmed', 'active', 'returned', 'closed')),
  x as (
    select q.id request_id, q.listing_id, 'rental' kind, q.number ref, q.total_cents::bigint cents, q.currency, null::date due_on, null::text words from q where q.status = 'accepted' and q.end_date >= (now() at time zone 'America/Toronto')::date
    -- after the pickup the site cannot know: the lister may not have pressed Cash received
    union all select q.id, q.listing_id, 'cash', q.number, q.total_cents, q.currency, q.start_date, null from q where q.payment_plan = 'pickup' and q.cash_received_at is null and q.status = 'confirmed' and q.start_date >= (now() at time zone 'America/Toronto')::date
    union all select q.id, q.listing_id, 'instalment', i.number, app.owed_cents(i.number), q.currency, i.due_on, i.seq::text from q join app.instalment i on i.rent_request_id = q.id and i.status in ('due', 'failed') and (i.shown or app.todo_open('instalment:' || i.id))
    union all select q.id, q.listing_id, 'extension', e.number, app.owed_cents(e.number), q.currency, null, to_char(e.new_end, 'YYYY-MM-DD') from q join app.rental_extension e on e.request_id = q.id and e.status in ('accepted', 'failed')
    union all select q.id, q.listing_id, 'charge', c.number, app.owed_cents(c.number), q.currency, null, t.label from q join app.claim c on c.request_id = q.id and c.status in ('approved', 'charged') join app.charge_type t on t.code = c.kind
    union all select q.id, q.listing_id, 'change', d.number, app.owed_cents(d.number), q.currency, null, null from q cross join lateral (select number from app.rental_change where request_id = q.id and settles order by created_at desc limit 1) d
    union all select i.id, null, 'invoice', i.number, i.total_cents, i.currency, i.due_on, null from app.company_invoice i join app.company_member m on m.company_id = i.company_id and m.account_id = p_account and m.role = 'owner' where p_request is null and i.status = 'open' and i.total_cents > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'reference', x.ref, 'id', x.request_id, 'title', (select title from app.listing where id = x.listing_id), 'words', x.words, 'cents', x.cents, 'currency', x.currency, 'due_on', x.due_on,
      'overdue', coalesce(x.due_on < (now() at time zone 'America/Toronto')::date, false), 'sent', app.transfer_reported(array[x.ref])) order by x.due_on nulls first, x.ref), '[]') from x where x.cents > 0 $$;
create function app.api_owed(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.owed_rows(app.uuid_of(p, 'account_id'), app.uuid_of(p, 'id')) $$;
-- Pay was pressed: the amount is worked out now, and the renter's own earlier link for it closes
create function app.api_owed_begin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; v_ref text := p ->> 'reference'; v_cents bigint; v_id uuid; r app.account; v_title text;
begin
  select * into q from app.rent_request where id = app.owed_request(v_ref) and renter_id = app.uuid_of(p, 'account_id') for update;
  if q.id is null then raise exception 'That payment was not found.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  v_cents := app.owed_cents(v_ref);
  if v_cents <= 0 or app.transfer_reported(array[v_ref]) then return jsonb_build_object('request_id', q.id, 'nothing', true); end if;
  update app.payment_request set status = 'canceled' where status = 'open' and (reference = v_ref or (v_ref like 'AJD-%' and reference in (select number from app.rental_change where request_id = q.id)));
  select * into r from app.account where id = q.renter_id; select title into v_title from app.listing where id = q.listing_id;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (p ->> 'token_sha256', v_ref, q.renter_id, 'charge', v_cents, left(v_title, 300), now() + interval '2 hours') returning id into v_id;
  return jsonb_build_object('payreq_id', v_id, 'request_id', q.id, 'reference', v_ref, 'amount_cents', v_cents, 'kind', 'charge', 'plan', 'full', 'currency', lower(q.currency), 'title', v_title,
    'party', jsonb_build_object('id', r.id, 'email', r.email, 'name', r.name), 'customer_id', (select customer_id from app.payment_customer where party_id = r.id));
end $$;
-- the pay page of such a link
create function app.api_owed_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('number', f.reference, 'kind', 'owed', 'title', case split_part(f.reference, '-', 1) when 'AJM' then 'Monthly payment, ' when 'AJE' then 'Extra days, ' when 'AJX' then 'Charge after the rental, ' else 'Balance after a change, ' end || l.title,
      'amount_cents', f.amount_cents, 'currency', q.currency, 'status', f.status, 'request_id', q.id, 'still_cents', app.owed_cents(f.reference), 'sent', f.sent_at is not null)
    from app.payment_request f join app.rent_request q on q.id = app.owed_request(f.reference) join app.listing l on l.id = q.listing_id where f.token_sha256 = p ->> 'token_sha256' $$;

select pg_temp.patch_fn('app.api_pay_view(jsonb)', $o$'today_cents', f.amount_cents,$o$, $n$'today_cents', f.amount_cents, 'sent', f.sent_at is not null,$n$);

-- One order for every step that moves money on a rental: the rental first, then its link, then what the link pays for. A price change and
-- a payment at the same moment wait for each other, and neither can end the other (a deadlock would leave a charged card unrecorded).
create function app.payreq_lock(p_ref text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform 1 from app.rent_request where id in (select id from app.rent_request where number = p_ref union select app.owed_request(p_ref)
    union select l.request_id from app.cart_line l join app.cart_checkout k on k.id = l.cart_id where k.number = p_ref) order by id for update;
end $$;
select pg_temp.patch_fn('app.payment_intent_event(jsonb)', $o$  if found then
    perform app.payment_record($o$, $n$  if found then
    perform app.payreq_lock(v_row.reference);
    perform app.payment_record($n$);
-- asked again just before the money is taken: a link never takes more than is still owed
select pg_temp.patch_fn('app.payreq_settle(uuid,jsonb)', $o$  select * into r from app.payment_request where id = p_id for update;$o$, $n$  perform app.payreq_lock((select reference from app.payment_request where id = p_id));
  select * into r from app.payment_request where id = p_id for update;$n$,
  $o$  v_done := case r.kind when 'hold'$o$, $n$  if r.reference ~ '^AJ[MEXD]-' and v_status = 'requires_capture' and app.owed_cents(r.reference) < r.amount_cents then
    update app.payment_request set status = 'canceled' where id = p_id;
    return jsonb_build_object('ok', false, 'reason', 'canceled');
  end if;
  v_done := case r.kind when 'hold'$n$);
-- the payment arrived: the thing it was for is paid, and the emails wait for the next tick
create function app.owed_paid() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.claim; q app.rent_request; i app.instalment; e app.rental_extension; y app.payment; v jsonb;
begin
  select * into q from app.rent_request where id = app.owed_request(new.reference) for update;
  select * into y from app.payment where id = new.payment_id;
  if new.reference like 'AJM-%' then
    select * into i from app.instalment where number = new.reference for update;
    if i.status in ('due', 'failed') then
      v := app.api_instalment_result(jsonb_build_object('id', i.id, 'payment_id', y.id));
      update app.todo set done_at = now() where subject = 'instalment:' || i.id and done_at is null;
    else perform app.paid_for_nothing(new.reference, y.id); end if;
  elsif new.reference like 'AJE-%' then
    select * into e from app.rental_extension where number = new.reference for update;
    if e.status in ('failed', 'accepted') and e.old_end = q.end_date and q.status in ('confirmed', 'active') and not exists (select 1 from app.rental_extension o where o.request_id = q.id and o.id <> e.id and o.status in ('asked', 'accepted')) then
      update app.rental_extension set status = 'accepted' where id = e.id;
      v := app.api_extension_result(jsonb_build_object('id', e.id, 'payment_id', y.id));
    else perform app.paid_for_nothing(new.reference, y.id); end if;
  elsif new.reference like 'AJX-%' then
    select * into c from app.claim where number = new.reference for update;
    if c.status = 'approved' then
      v := app.api_claim_captured(jsonb_build_object('claim_id', c.id, 'hold_cents', 0, 'extra_payment_id', y.id));
    elsif c.status = 'charged' and c.approved_cents - c.collected_cents >= y.captured_cents then
      update app.claim set collected_cents = collected_cents + y.captured_cents, extra_error = null where id = c.id;
      update app.rent_request set lister_earnings_cents = coalesce(lister_earnings_cents, 0) + y.captured_cents where id = q.id;
      update app.todo set done_at = now() where subject = 'claim-balance:' || c.id and done_at is null;
      if q.payout_id is not null then
        insert into app.todo (title, priority, source, kind, role, url, subject) values ('Charge ' || c.number || ' was paid after the rental was paid out: pay the lister ' || app.dollars(y.captured_cents), 1, 'claim', 'claim_payout', 'finance', '/staff/claims/' || c.id, 'claim-payout:' || c.id)
          on conflict (subject) where done_at is null do update set title = app.todo.title || ' and ' || app.dollars(y.captured_cents);
      end if;
      v := jsonb_build_object('notices', app.owed_receipt(q, c.number, y.captured_cents));
    else perform app.paid_for_nothing(new.reference, y.id); end if;
  elsif q.status = 'cancelled' then perform app.paid_for_nothing(new.reference, y.id);
  else
    update app.payment_request set parts = app.change_take(q.id, y.captured_cents) where id = new.id;
    -- more than was owed becomes a refund that waits for a person
    perform app.change_credit_sync(q.id, null);
    v := jsonb_build_object('notices', app.owed_receipt(q, new.reference, y.captured_cents));
  end if;
  perform app.act('request', 'A balance on rental ' || q.number || ' was paid', '/staff/requests/' || q.id, 'paid', 'rent_request', q.id::text);
  perform app.live_bump(array['requests']);
  if jsonb_array_length(coalesce(v -> 'notices', '[]')) > 0 then update app.payment_request set notices = v -> 'notices' where id = new.id; end if;
  return null;
end $$;
create function app.owed_receipt(q app.rent_request, p_ref text, p_cents bigint) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_array(jsonb_build_object('code', 'renter_balance_paid', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', q.id, 'number', q.number, 'reference', p_ref, 'amount_cents', p_cents, 'currency', q.currency)))
    from app.account a, app.listing l where a.id = q.renter_id and l.id = q.listing_id $$;
create trigger payment_request_owed_paid after update of status on app.payment_request for each row when (new.status = 'paid' and old.status is distinct from 'paid' and new.reference ~ '^AJ[MEXD]-') execute function app.owed_paid();

-- the card on file is not charged while the renter pays the same thing on a page, and those emails go out with the tick
select pg_temp.patch_fn('app.api_tick_money(jsonb)', $o$  return jsonb_build_object('notices', v_notices,$o$, $n$  for r in select f.id, f.notices from app.payment_request f where f.notices is not null for update skip locked loop
    v_notices := v_notices || r.notices; update app.payment_request set notices = null where id = r.id;
  end loop;
  return jsonb_build_object('notices', v_notices,$n$,
  $o$where i.status in ('due', 'failed') and i.due_on <= v_now::date$o$, $n$where i.status in ('due', 'failed') and i.due_on <= v_now::date and not exists (select 1 from app.payment_request f where f.reference = i.number and f.status = 'open' and f.expires_at > now())$n$);
select pg_temp.patch_fn('app.api_extensions_due(jsonb)', $o$where e.status = 'accepted' and e.payment_id is null$o$, $n$where e.status = 'accepted' and e.payment_id is null and e.no_card is not true and not exists (select 1 from app.payment_request f where f.reference = e.number and f.status = 'open' and f.expires_at > now())$n$);
-- a card that was declined today shows the month at once, also one that was due before this came
select pg_temp.patch_fn('app.api_instalment_result(jsonb)', $o$tried_at = now(), status =$o$, $n$tried_at = now(), shown = case when v_ok then shown else true end, status =$n$,
  $o$  if i.id is null then return$o$, $n$  if i.id is null and v_ok and not exists (select 1 from app.instalment where payment_id = app.uuid_of(p, 'payment_id')) then
    perform app.paid_for_nothing((select number from app.instalment where id = app.uuid_of(p, 'id')), app.uuid_of(p, 'payment_id')); end if;
  if i.id is null then return$n$,
  $o$'Contact the renter and agree how they pay the balance.'$o$, $n$'The renter can pay it from their rental page. Contact them if they do not.'$n$);
-- a charge: collecting it closes the renter's own link, and what is left can be paid from the rental page
select pg_temp.patch_fn('app.d_claim_capture(jsonb)', $o$  select * into c from app.claim$o$, $n$  perform 1 from app.rent_request where id = (select request_id from app.claim where id = app.uuid_of(p, 'id')) for update;
  select * into c from app.claim$n$,
  $o$  select * into q from app.rent_request where id = c.request_id;$o$, $n$  if app.transfer_reported(array[c.number]) then raise exception 'The renter says an e-Transfer for this charge is on its way. Record it on Money instead.' using errcode = 'P0001'; end if;
  update app.payment_request set status = 'canceled' where reference = c.number and status = 'open';
  select * into q from app.rent_request where id = c.request_id;$n$,
  $o$'There is no deposit hold and no card on file. Ask the renter to pay from their rental page.'$o$, $n$'There is no deposit hold and no card on file. The renter can pay this from their rental page.'$n$);
create function app.claim_due_notice(c app.claim) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('code', 'renter_balance_due', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', q.id, 'number', q.number, 'claim_number', c.number, 'kind_label', t.label, 'approved_cents', c.approved_cents,
      'amount_cents', c.approved_cents - c.collected_cents, 'currency', q.currency, 'reason', c.decision_note))
    from app.rent_request q join app.account a on a.id = q.renter_id join app.listing l on l.id = q.listing_id join app.charge_type t on t.code = c.kind where q.id = c.request_id $$;
select pg_temp.patch_fn('app.api_claim_captured(jsonb)', $o$  select * into c from app.claim$o$, $n$  perform 1 from app.rent_request where id = (select request_id from app.claim where id = app.uuid_of(p, 'claim_id')) for update;
  select * into c from app.claim$n$,
  $o$    return jsonb_build_object('notices', '[]'::jsonb, 'collected_cents', 0);$o$, $n$    -- told once, however often it is tried
    return jsonb_build_object('notices', case when c.extra_error is null then jsonb_build_array(app.claim_due_notice(c)) else '[]'::jsonb end, 'collected_cents', 0);$n$,
  $o$' could not be collected. Send the renter a pay link'$o$, $n$' could not be collected. The renter can pay it from their rental page'$n$,
  $o$'approved_cents', c.approved_cents, 'currency', q.currency))));$o$, $n$'approved_cents', c.approved_cents, 'currency', q.currency)))
    || case when v_got < c.approved_cents then jsonb_build_array(app.claim_due_notice(c)) else '[]'::jsonb end);$n$);

-- an e-Transfer that names one of these references is recorded for what is owed on it now, link or no link
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)',
  $o$  if v_ref like 'AJ-%' then select$o$, $n$  perform app.payreq_lock(v_ref);
  if v_ref like 'AJ-%' then select$n$,
  $o$  if f.status = 'paid' or exists (select 1 from app.payment where reference = v_ref$o$, $n$  if v_ref ~ '^AJ[MEXD]-' then
    select * into q from app.rent_request where id = app.owed_request(v_ref) for update;
    v_owed := app.owed_cents(v_ref);
    if v_owed <= 0 then raise exception 'Nothing is open on %. Check the reference, or give the money back.', v_ref using errcode = 'P0001'; end if;
    if f.id is null or f.status not in ('open', 'expired') or f.amount_cents <> v_owed then
      update app.payment_request set status = 'canceled' where reference = v_ref and status = 'open';
      insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (encode(sha256(gen_random_uuid()::text::bytea), 'hex'), v_ref, q.renter_id, 'charge', v_owed, 'e-Transfer', now() + interval '1 hour') returning * into f;
    end if;
    v_cur := q.currency; q := null;
  elsif f.status = 'paid' or exists (select 1 from app.payment where reference = v_ref$n$,
  $o$v_cur := coalesce(case when$o$, $n$v_cur := coalesce(v_cur, case when$n$,
  $o$v_pay uuid; v_cur text;$o$, $n$v_pay uuid; v_cur text; v_owed bigint;$n$,
  $o$  if not (exists (select 1 from app.rent_request where payment_id = v_pay)$o$, $n$  if v_ref !~ '^AJ[MEXD]-' and not (exists (select 1 from app.rent_request where payment_id = v_pay)$n$);

-- ------------------------------------------------------------------ 8. the pages that show it
select pg_temp.patch_fn('app.api_rental_money(jsonb)', $o$'instalments', (select$o$, $n$'deposit_state', case when q.deposit_released_at is not null then 'released' else (select y.status from app.payment y where y.id = q.deposit_payment_id) end,
    'charges', case when q.renter_id = app.uuid_of(p, 'account_id') then (select coalesce(jsonb_agg(jsonb_build_object('number', c.number, 'label', t.label, 'status', c.status, 'approved_cents', c.approved_cents, 'collected_cents', c.collected_cents) order by c.created_at), '[]'::jsonb)
      from app.claim c join app.charge_type t on t.code = c.kind where c.request_id = q.id and c.status in ('approved', 'charged')) end,
    'changes', case when q.renter_id = app.uuid_of(p, 'account_id') then (select coalesce(jsonb_agg(jsonb_build_object('at', d.created_at, 'before', d.before - 'earnings', 'after', d.after - 'earnings', 'note', d.note) order by d.created_at), '[]'::jsonb) from app.rental_change d where d.request_id = q.id) end,
    'instalments', (select$n$);
select pg_temp.patch_fn('app.d_request_more(jsonb)', $o$'refund_left_cents',$o$, $n$'owed', app.owed_rows(q.renter_id, q.id), 'rental_cents', q.subtotal_cents - q.addons_cents, 'handoff', q.handoff, 'handoff_cents', q.handoff_cents,
    'offer_expires_at', (select expires_at from app.rent_offer where request_id = q.id and status = 'open'), 'untold', exists (select 1 from app.rental_change d where d.request_id = q.id and d.told_at is null),
    'refund_left_cents',$n$);

-- the deposit does not go back, and nobody reads Good to go, while the rest after a price change is open (monthly payments: 0201)
select pg_temp.patch_fn('app.deposit_blockers(uuid)', $o$    union all select 3, 'cash',$o$, $n$    union all select 2, 'owed', 'The rest after a price change is not paid', null, (select max(d.created_at) from app.rental_change d where d.request_id = q.id and d.settles), null from app.rent_request q where q.id = p_request and app.change_due_cents(q) > 0
    union all select 3, 'cash',$n$);
select pg_temp.patch_fn('app.rental_ready(app.rent_request,text)', $o$i.due_on <= app.toronto_today()) as owed)$o$, $n$i.due_on <= app.toronto_today()) as owed, app.change_due_cents(q) > 0 as rest)$n$,
  $o$q.status <> 'accepted' and f.owed = 0,$o$, $n$q.status <> 'accepted' and f.owed = 0 and not f.rest,$n$,
  $o$'the rental is not paid' else 'a monthly$o$, $n$'the rental is not paid' when f.rest then 'the rental is not paid in full' else 'a monthly$n$,
  $o$else 'A monthly payment was refused or is due today.' end, case when not f.staff and q.status = 'accepted' then '#pay' end, 'Sign and pay',$o$,
  $n$when f.rest then 'The price changed after it was paid, and the rest is still open.' else 'A monthly payment was refused or is due today.' end,
        case when f.staff then null when q.status = 'accepted' then '#pay' when jsonb_array_length(app.owed_rows(q.renter_id, q.id)) > 0 then '#owed' end, case when q.status = 'accepted' then 'Sign and pay' else 'See what to pay' end,$n$);

insert into app.push_code (code, topic, urgent, why) values
  ('renter_price_changed', 'bookings', false, null), ('lister_price_changed', 'bookings', false, null), ('renter_balance_due', 'money', false, null), ('renter_balance_paid', 'money', false, null);
insert into app.api_allow (name) values ('owed'), ('owed_begin'), ('owed_view'), ('request_again');
insert into app.door_allow (call, name) values ('ops_do', 'request_change'), ('ops_do', 'request_change_send');
insert into app.door_area (name, area) values ('request_change', 'rentals'), ('request_change_send', 'rentals');
select pg_temp.patch_fn('app.act_as_guard(text,jsonb)', $o$array['pay_begin',$o$, $n$array['pay_begin', 'owed_begin', 'request_again',$n$);

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('dollars', 'billed_days', 'rental_price_map', 'price_map_cut', 'price_map_day', 'price_map_cents', 'extension_quote', 'price_parts', 'change_due_cents', 'rental_hand_cents', 'parts_total', 'parts_share', 'change_put', 'change_take', 'paid_price', 'payreq_lock', 'todo_open',
      'change_credit_sync', 'change_ledger', 'ledger_left', 'refund_mine', 'transfer_reported', 'change_notices', 'd_request_change', 'd_request_change_send', 'api_request_again', 'paid_for_nothing', 'owed_request', 'owed_cents', 'owed_rows', 'api_owed', 'api_owed_begin', 'api_owed_view', 'owed_paid', 'owed_receipt', 'claim_due_notice') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 204, applied_at = now();
