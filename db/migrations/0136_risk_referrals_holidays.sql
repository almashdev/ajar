-- 0136 Three things.
-- 1. REQ-017: money is not paid out to an account removed as fraud, suspended, or with strong risk flags. The payout is put
--    on hold, Trust and Safety gets a to-do, and only an Admin lifts it (never while the account is suspended).
--    Finance could press Hold but was refused by the function behind it: fixed.
-- 2. Refer a friend: a member's link; the friend gets money off a first rental, the member gets wallet credit when that
--    rental has finished. Off until the owner switches it on (referral_on): it gives money away.
-- 3. Holiday promo codes planned ahead: a code can be shown on the home page while it runs.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. payouts and risk
insert into app.setting (key, value, label, grp, is_public) values
  ('payout_hold_risk_score', '6', 'Payouts: hold them when the risk score of the lister reaches this (0: never)', 'payments', false);
alter table app.payout add column risk_cleared_at timestamptz, add column risk_cleared_by uuid references app.staff (id);
create index payout_risk_cleared on app.payout (risk_cleared_by);

create function app.payout_block_reason(p_account uuid, p_cleared boolean default false) returns text language plpgsql stable security definer set search_path = app, pg_temp as $$
declare a app.account; k jsonb; v_max integer := coalesce(app.setting_int('payout_hold_risk_score'), 0);
begin
  select * into a from app.account where id = p_account;
  if a.fraud_at is not null then return 'The account was removed as fraud'; end if;
  if a.suspended_at is not null then return 'The account is suspended'; end if;
  if p_cleared or v_max <= 0 or a.id is null then return null; end if;
  k := app.account_risk(p_account);
  if (k ->> 'score')::integer >= v_max or exists (select 1 from jsonb_array_elements(k -> 'flags') f where (f ->> 'level')::integer >= 3) then
    return left('Risk check: ' || (select string_agg(f ->> 'text', ', ') from jsonb_array_elements(k -> 'flags') f where (f ->> 'level')::integer >= 2), 300);
  end if;
  return null;
end $$;
create function app.payout_risk_todo(p_payout uuid, p_reference text, p_party uuid, p_reason text) returns void language sql security definer set search_path = app, pg_temp as $$
  insert into app.todo (title, priority, source, kind, role, url, subject, detail) values ('Payout ' || p_reference || ' is on hold: check the account', 1, 'risk', 'payout_risk', 'trust_safety', '/staff/accounts/' || p_party, 'payout-risk:' || p_payout, p_reason)
    on conflict (subject) where done_at is null do nothing $$;

-- queued while there is a reason: it starts on hold
create function app.payout_risk_insert() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v text := app.payout_block_reason(new.party_id);
begin
  if new.status = 'pending' and v is not null then new.status := 'held'; new.hold_reason := v; perform app.payout_risk_todo(new.id, new.reference, new.party_id, v); end if;
  return new;
end $$;
create trigger payout_risk_insert before insert on app.payout for each row execute function app.payout_risk_insert();
-- waiting when the reason appears: every run looks first
create function app.payouts_risk_hold(p_account uuid default null) returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; n integer := 0;
begin
  for r in select o.id, o.reference, o.party_id, app.payout_block_reason(o.party_id, o.risk_cleared_at is not null) why from app.payout o where o.status in ('pending', 'failed') and (p_account is null or o.party_id = p_account) loop
    continue when r.why is null;
    update app.payout set status = 'held', hold_reason = r.why, held_by = null, updated_at = now() where id = r.id and status in ('pending', 'failed');
    if found then n := n + 1; perform app.payout_risk_todo(r.id, r.reference, r.party_id, r.why); end if;
  end loop;
  return n;
end $$;
create function app.payout_risk_account() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin perform app.payouts_risk_hold(new.id); return null; end $$;
create trigger payout_risk_account after update of suspended_at, fraud_at on app.account for each row when (new.suspended_at is not null or new.fraud_at is not null) execute function app.payout_risk_account();
-- the last gate: nothing starts to send, and nothing is approved, while there is a reason
create function app.payout_risk_gate() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v text := app.payout_block_reason(new.party_id, new.risk_cleared_at is not null);
begin
  if v is not null then raise exception 'This payout is on hold. %.', v using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger payout_risk_gate_send before update of status on app.payout for each row when (new.status = 'sending' and old.status is distinct from 'sending') execute function app.payout_risk_gate();
create trigger payout_risk_gate_approve before update of approved_at on app.payout for each row when (new.approved_at is not null and old.approved_at is null) execute function app.payout_risk_gate();

select pg_temp.patch_fn('app.payout_claim(integer)'::regprocedure, $o$begin
  with due as ($o$, $n$begin
  perform app.payouts_risk_hold();
  with due as ($n$);
select pg_temp.patch_fn('app.payouts_manual_todos(integer)'::regprocedure, $o$begin
  for r in$o$, $n$begin
  perform app.payouts_risk_hold();
  for r in$n$);
select pg_temp.patch_fn('app.payout_awx_claim(uuid)'::regprocedure, $o$  if r.attempts >= 5 then$o$, $n$  if r.status = 'pending' and app.payout_block_reason(r.party_id, r.risk_cleared_at is not null) is not null then
    perform app.payouts_risk_hold(r.party_id);
    return jsonb_build_object('ok', false, 'reason', 'On hold: ' || app.payout_block_reason(r.party_id, r.risk_cleared_at is not null));
  end if;
  if r.attempts >= 5 then$n$);
select pg_temp.patch_fn('app.payout_hold(uuid,uuid,boolean,text)'::regprocedure, $o$role in ('admin', 'ops')$o$, $n$role in ('admin', 'ops', 'finance')$n$);
select pg_temp.patch_fn('app.payout_hold(uuid,uuid,boolean,text)'::regprocedure, $o$  else
    update app.payout set status = 'pending',$o$, $n$  else
    -- lifting a hold: never while the account is suspended or removed; a risk hold is lifted by an Admin, who is named on it
    if (select app.payout_block_reason(party_id, true) from app.payout where id = p_id) is not null then
      raise exception '%. Lift the suspension first.', (select app.payout_block_reason(party_id, true) from app.payout where id = p_id) using errcode = 'P0001'; end if;
    if exists (select 1 from app.payout where id = p_id and status = 'held' and held_by is null) and not exists (select 1 from app.staff where id = p_staff and (owner or role = 'admin')) then
      raise exception 'An automatic check put this on hold. An Admin lifts it.' using errcode = 'P0001'; end if;
    update app.payout set risk_cleared_at = now(), risk_cleared_by = p_staff where id = p_id and status = 'held';
    update app.todo set done_at = now() where subject = 'payout-risk:' || p_id and done_at is null;
    update app.payout set status = 'pending',$n$);

-- ---------------------------------------------------------------- 2. refer a friend
insert into app.setting (key, value, label, grp, is_public) values
  ('referral_on', 'false', 'Refer a friend: on', 'rentals', false),
  ('referral_friend_cents', '1000', 'Refer a friend: money off the friend''s first rental (cents)', 'rentals', false),
  ('referral_member_cents', '1000', 'Refer a friend: wallet credit for the member (cents)', 'rentals', false),
  ('referral_min_rental_cents', '4000', 'Refer a friend: smallest rental that counts (cents)', 'rentals', false),
  ('referral_max_year', '10', 'Refer a friend: most credits one member can earn in a year', 'rentals', false);
alter table app.account add column referral_code text unique check (referral_code ~ '^[A-HJ-NP-Z2-9]{8}$');
create table app.referral (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references app.account (id) on delete cascade,
  friend_id    uuid not null unique references app.account (id) on delete cascade,
  promo_code   text references app.promo_code (code),
  status       text not null default 'joined' check (status in ('joined', 'credited', 'blocked', 'capped')),
  reason       text check (length(reason) <= 200),
  wallet_entry_id uuid unique references app.wallet_entry (id),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  check (member_id <> friend_id),
  check ((status = 'credited') = (wallet_entry_id is not null))
);
create index referral_member on app.referral (member_id, status);
create index referral_promo on app.referral (promo_code);
comment on table app.referral is 'Refer a friend: who brought whom, and whether the credit was given, once per friend';

create function app.referral_start(p_code text, p_friend uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare m app.account; f app.account; v_promo text;
begin
  if not app.setting_bool('referral_on') or coalesce(p_code, '') = '' then return; end if;
  select * into m from app.account where referral_code = upper(btrim(p_code)) and suspended_at is null and deleted_at is null;
  select * into f from app.account where id = p_friend;
  if m.id is null or m.id = f.id then return; end if;
  v_promo := 'HI-' || substr(replace(app.gift_code(), '-', ''), 5, 10);
  insert into app.promo_code (code, kind, value, email, label, min_subtotal_cents, first_rental) values (v_promo, 'flat', app.setting_int('referral_friend_cents'), f.email,
    'A welcome from ' || app.first_name(m.name) || ': money off your first rental', app.setting_int('referral_min_rental_cents'), true);
  insert into app.referral (member_id, friend_id, promo_code) values (m.id, f.id, v_promo) on conflict (friend_id) do nothing;
end $$;
-- a link that is wrong or switched off never stops someone from joining
create or replace function app.api_account_register(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid := app.account_register(p ->> 'email', p ->> 'password_hash', p ->> 'name');
begin
  begin perform app.referral_start(left(p ->> 'ref', 20), v); exception when others then null; end;
  return jsonb_build_object('id', v);
end $$;
-- the friend's first finished rental earns the member the credit, once. Signs that both are one person go to Trust and Safety.
create function app.api_referrals_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; v_why text; v_n integer := 0;
begin
  if not app.setting_bool('referral_on') then return jsonb_build_object('credited', 0); end if;
  for r in select x.*, m.phone m_phone, m.suspended_at m_susp, f.phone f_phone, f.suspended_at f_susp, f.name f_name, q.id rental from app.referral x join app.account m on m.id = x.member_id join app.account f on f.id = x.friend_id
             join lateral (select id from app.rent_request q where q.renter_id = x.friend_id and q.lister_id <> x.member_id and q.status = 'closed' and q.payment_id is not null and app.kept_cents(q) > 0
               and app.to_base(q.subtotal_cents, q.currency) >= app.setting_int('referral_min_rental_cents') order by q.closed_at limit 1) q on true
            where x.status = 'joined' order by x.created_at limit 100 for update of x skip locked loop
    v_why := case when r.m_susp is not null or r.f_susp is not null then 'One of the accounts is suspended'
      when r.m_phone is not null and r.m_phone = r.f_phone then 'Both accounts have the same phone number'
      when exists (select 1 from app.payment_customer a join app.payment_customer b on b.card_brand = a.card_brand and b.card_last4 = a.card_last4 and b.card_exp_month = a.card_exp_month and b.card_exp_year = a.card_exp_year where a.party_id = r.member_id and b.party_id = r.friend_id) then 'Both accounts pay with the same card' end;
    if v_why is not null then
      update app.referral set status = 'blocked', reason = v_why, decided_at = now() where id = r.id;
      insert into app.todo (title, priority, source, kind, role, url, subject, detail) values ('A referral credit was not given: check the two accounts', 2, 'risk', 'referral', 'trust_safety', '/staff/accounts/' || r.member_id, 'referral:' || r.id, v_why) on conflict (subject) where done_at is null do nothing;
    elsif (select count(*) from app.referral where member_id = r.member_id and status = 'credited' and decided_at > now() - interval '1 year') >= app.setting_int('referral_max_year') then
      update app.referral set status = 'capped', decided_at = now() where id = r.id;
    else
      update app.referral set status = 'credited', decided_at = now(), wallet_entry_id = app.wallet_add(r.member_id, app.setting_int('referral_member_cents'), 'gift', 'Thank you: ' || app.first_name(r.f_name) || ' finished a first rental') where id = r.id;
      v_n := v_n + 1;
    end if;
  end loop;
  return jsonb_build_object('credited', v_n);
end $$;
select pg_temp.patch_fn('app.api_my_discounts(jsonb)'::regprocedure, $o$  return jsonb_build_object('points',$o$, $n$  if app.setting_bool('referral_on') and a.referral_code is null then
    update app.account set referral_code = substr(replace(app.gift_code(), '-', ''), 5, 8) where id = a.id returning * into a;
  end if;
  return jsonb_build_object('referral', case when app.setting_bool('referral_on') then jsonb_build_object('code', a.referral_code, 'friend_cents', app.setting_int('referral_friend_cents'), 'member_cents', app.setting_int('referral_member_cents'), 'min_cents', app.setting_int('referral_min_rental_cents'),
      'joined', (select count(*) from app.referral where member_id = a.id), 'credited', (select count(*) from app.referral where member_id = a.id and status = 'credited')) end, 'points',$n$);

-- ---------------------------------------------------------------- 3. codes planned ahead and shown on the home page
alter table app.promo_code add column announce boolean not null default false;
select pg_temp.patch_fn('app.d_promo_save(jsonb)'::regprocedure, $o$first_rental, created_by)$o$, $n$first_rental, created_by, announce)$n$);
select pg_temp.patch_fn('app.d_promo_save(jsonb)'::regprocedure, $o$coalesce((p ->> 'first_rental')::boolean, false), app.me());$o$, $n$coalesce((p ->> 'first_rental')::boolean, false), app.me(), coalesce((p ->> 'announce')::boolean, false));$n$);
select pg_temp.patch_fn('app.d_promo_save(jsonb)'::regprocedure, $o$  v_val := case$o$, $n$  if nullif(p ->> 'expires', '')::date < nullif(p ->> 'starts', '')::date then raise exception 'The last day is before the first day.' using errcode = 'P0001'; end if;
  if coalesce((p ->> 'announce')::boolean, false) and nullif(p ->> 'expires', '') is null then raise exception 'A code shown on the home page needs a last day.' using errcode = 'P0001'; end if;
  v_val := case$n$);
select pg_temp.patch_fn('app.d_promos(jsonb)'::regprocedure, $o$'personal', c.email is not null,$o$, $n$'personal', c.email is not null, 'announce', c.announce,$n$);
-- the code running now, for the home page: never a personal, stopped, ended or used-up one
create function app.api_promo_live(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('code', c.code, 'label', c.label, 'kind', c.kind, 'value', c.value, 'expires_at', c.expires_at) from app.promo_code c
   where c.announce and c.active and c.email is null and app.setting_bool('promo_on') and coalesce(c.starts_at, now()) <= now() and c.expires_at > now() and (c.max_uses is null or c.uses < c.max_uses) order by c.expires_at limit 1 $$;

insert into app.api_allow (name) values ('referrals_due'), ('promo_live');
alter table app.referral enable row level security;
revoke all on app.referral from public, anon, authenticated, service_role;
-- new functions are reached only through app.api and app.door
do $$ declare r record; begin
  for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and (p.proacl is null or has_function_privilege('anon', p.oid, 'execute')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', r.f);
  end loop;
end $$;
update app.schema_marker set version = 136, applied_at = now();
