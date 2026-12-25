-- 0144 REQ-031: faults a second review found before the December work went live.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. a rental paid in a cart by e-Transfer is paid: its share counts when it is cancelled, in the history and in the totals
create function app.cart_hand_cents(q app.rent_request) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select greatest(least(q.total_cents::bigint, y.captured_cents::bigint - y.refunded_cents), 0) from app.payment y where y.id = q.payment_id and y.kind = 'manual' and y.status = 'succeeded' and y.reference <> q.number), 0)::bigint $$;
revoke all on function app.cart_hand_cents(app.rent_request) from public, anon, authenticated, service_role;
select pg_temp.patch_fn('app.kept_cents(app.rent_request)'::regprocedure, $o$x.kind = 'manual' and x.status = 'succeeded'), 0))::bigint$o$, $n$x.kind = 'manual' and x.status = 'succeeded'), 0) + app.cart_hand_cents(q))::bigint$n$);
select pg_temp.patch_fn('app.cancel_money(app.rent_request,text,bigint)'::regprocedure, $o$v_paid := v_card + v_wallet + v_hand;$o$, $n$v_hand := v_hand + app.cart_hand_cents(q);
  v_paid := v_card + v_wallet + v_hand;$n$);

-- 2. a late e-Transfer on an old link: the credit it counted on must still be there, and the price must still be the same
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$  v_pay := app.manual_payment_record($o$, $n$  if q.id is not null and f.plan = 'full' and f.amount_cents + f.wallet_cents <> q.total_cents then
    raise exception 'The price of % changed after this transfer was asked for. It is now $%. Ask for the rest, or give the money back.', v_ref, trim(to_char(q.total_cents / 100.0, 'FM999999990.00')) using errcode = 'P0001';
  end if;
  if f.wallet_cents > 0 then
    perform 1 from app.account where id = f.party_id for no key update;
    if f.wallet_cents > app.wallet_balance(f.party_id) - coalesce((select sum(o.wallet_cents) from app.payment_request o where o.party_id = f.party_id and o.status = 'open' and o.id <> f.id), 0) then
      raise exception 'The renter spent the credit this payment counted on. $% is still to pay for %. Ask for it, or give the money back.', trim(to_char(f.wallet_cents / 100.0, 'FM999999990.00')), v_ref using errcode = 'P0001';
    end if;
  end if;
  v_pay := app.manual_payment_record($n$);

-- 3. the owner of an inbox takes an unconfirmed account over: what somebody else set on it before (password, open sessions) ends
create or replace function app.account_token_use(p_hash text, p_kind text) returns uuid language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid;
begin
  update app.account_token set used_at = now() where token_hash = p_hash and kind = p_kind and used_at is null and expires_at > now() returning account_id into v;
  if v is null then raise exception 'This link has expired or was already used. Ask for a new one.' using errcode = 'P0001'; end if;
  if p_kind in ('link', 'reset') and exists (select 1 from app.account where id = v and email_verified_at is null) then
    update app.account set password_hash = null where id = v;
    delete from app.account_session where account_id = v;
  end if;
  -- any link that reached the inbox proves the address
  update app.account set email_verified_at = coalesce(email_verified_at, now()) where id = v;
  return v;
end $$;

update app.schema_marker set version = 144, applied_at = now();
