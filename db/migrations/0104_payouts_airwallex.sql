-- 0104 Lister payouts through Airwallex (REQ-088, ported from carmacars 6060 via @almash/kit 0.16.1). The kit's
-- sql/airwallex-payout.sql.tmpl as it is, then Ajar's own parts: the lister gives a bank account (encrypted by the server),
-- an Admin verifies it and approves each payout, the job sends it. A lister with no verified account keeps the manual
-- e-Transfer To do (0080).

-- Put at the top of any migration that changes a function in place. Migrations are history (spec section 4): an applied
-- migration is never edited, so a change to a function is a new migration that wraps or patches it. patch_fn stops the
-- migration when the old text is not found, so a change another migration made to the same function is noticed instead
-- of overwritten.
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

-- A new function that must be callable by the same roles as the one it replaces.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- Use:
--   select pg_temp.patch_fn('app.price_lines(jsonb)'::regprocedure, 'old text', 'new text');
-- Payouts through Airwallex (kit 0.15.0, REQ-793 of CarmaCars ported). After payments.sql.tmpl, alerts.sql.tmpl and
-- manual-payout.sql.tmpl. A payout is sent to the payee's verified Canadian bank account only after an Admin approves it:
--   1. app.payout_bank: the payee's bank account (account number encrypted by the app). An Admin verifies it.
--   2. app.payout_approve: an Admin approves one payout, tied to the bank account that was current and verified then.
--   3. The server job (kit payments runAirwallexPayouts) asks app.payout_awx_due for approved payouts whose hold has passed,
--      claims each under a row lock (app.payout_awx_claim checks everything again and sets the request id once), makes the
--      beneficiary once per account, makes the transfer and records the answer (app.payout_awx_result). A retry reuses the
--      payout's request id, so Airwallex never makes a second transfer.
--   4. A payee with no verified bank account, or the switch off, keeps the manual path (an Admin To do to send an e-Transfer).
-- Money moves only on an approval: nothing here sends a payout nobody approved.

create table app.payout_switch (
  one boolean primary key default true check (one),
  on_ boolean not null default true
);
insert into app.payout_switch default values;

create table app.payout_bank (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  party_id       uuid not null,
  account_holder text not null check (length(btrim(account_holder)) between 2 and 120),
  institution_no text not null check (institution_no ~ '^\d{3}$'),
  transit_no     text not null check (transit_no ~ '^\d{5}$'),
  account_no     text not null,            -- encrypted by the app before it is stored
  account_last4  text not null check (account_last4 ~ '^\d{4}$'),
  beneficiary_id text,
  is_current     boolean not null default true,
  verified_at    timestamptz,
  verified_by    uuid references app.staff (id)
);
create unique index payout_bank_current on app.payout_bank (party_id) where is_current;

alter table app.payout
  add column approved_by uuid references app.staff (id),
  add column approved_at timestamptz,
  add column bank_id uuid references app.payout_bank (id),
  add column request_id text unique,
  add column awx_status text,
  add column checked_at timestamptz;
create index payout_bank_ref on app.payout (bank_id);
create index payout_approved_by on app.payout (approved_by);
create index payout_bank_party on app.payout_bank (party_id);
create index payout_bank_verified_by on app.payout_bank (verified_by);

-- The payee gives a bank account: it becomes the current one, unverified; the one before stops being current.
create function app.payout_bank_submit(p_party uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid;
begin
  update app.payout_bank set is_current = false where party_id = p_party and is_current;
  insert into app.payout_bank (party_id, account_holder, institution_no, transit_no, account_no, account_last4)
  values (p_party, p ->> 'account_holder', p ->> 'institution_no', p ->> 'transit_no', p ->> 'account_no', p ->> 'account_last4') returning id into v_id;
  return v_id;
end $$;

create function app.payout_bank_verify(p_staff uuid, p_id uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff where id = p_staff and active and (owner or role = 'admin')) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  update app.payout_bank set verified_at = now(), verified_by = p_staff where id = p_id and is_current and verified_at is null;
  if not found then raise exception 'This bank account is not the current one, or is already verified.' using errcode = '22023'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'payout.bank_verify', p_id::text, '{}'::jsonb);
end $$;

-- The bank account a payout would use: the party's current, verified one.
create function app.payout_bank_of(p_party uuid) returns uuid
language sql stable security definer set search_path = app, pg_temp as $$
  select id from app.payout_bank where party_id = p_party and is_current and verified_at is not null
$$;

-- An Admin approves one payout (another Admin than none: any Admin). The account is fixed at approval.
create function app.payout_approve(p_staff uuid, p_id uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.payout; v_bank uuid;
begin
  if not exists (select 1 from app.staff where id = p_staff and active and (owner or role = 'admin')) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  select * into r from app.payout where id = p_id for update;
  if r.id is null or r.status <> 'pending' or r.transfer_id is not null then raise exception 'Only a payout that is waiting can be approved.' using errcode = '22023'; end if;
  v_bank := app.payout_bank_of(r.party_id);
  if v_bank is null then raise exception 'The payee has no verified Canadian bank account.' using errcode = '22023'; end if;
  update app.payout set approved_by = p_staff, approved_at = now(), bank_id = v_bank, updated_at = now() where id = p_id;
  update app.todo set done_at = now() where source = 'payout_approve:' || p_id::text and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'payout.approve', p_id::text, jsonb_build_object('amount_cents', r.amount_cents));
end $$;

-- A payout that stops waiting (held, canceled) loses its approval, so a later release needs a new one.
create function app.payout_approval_clear() returns trigger language plpgsql set search_path = app, pg_temp as $$
begin
  new.approved_by := null; new.approved_at := null; new.bank_id := null;
  return new;
end $$;
create trigger payout_approval_clear before update of status on app.payout for each row
  when (new.status in ('held', 'canceled', 'failed', 'reversed') and old.status is distinct from new.status and old.approved_at is not null) execute function app.payout_approval_clear();

-- The payouts waiting for an approval (the hub approval queue reads this).
create function app.payouts_awaiting_approval() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'party_id', o.party_id, 'reference', o.reference, 'amount_cents', o.amount_cents, 'currency', o.currency,
      'eligible_at', o.eligible_at, 'bank_verified', app.payout_bank_of(o.party_id) is not null) order by o.eligible_at), '[]'::jsonb)
    from app.payout o where o.status = 'pending' and o.approved_at is null and o.transfer_id is null
$$;

-- The manual path (manual-payout.sql.tmpl) stays for a payee with no verified bank account or with the switch off. A payout
-- that Airwallex will send waits for an Admin to approve it: that is its one To do.
create or replace function app.payouts_manual_todos(p_limit integer default 50) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_n integer := 0; r record; v_awx boolean := (select on_ from app.payout_switch);
begin
  for r in
    select o.id, o.reference, o.amount_cents, o.currency, app.payout_bank_of(o.party_id) is not null and v_awx as awx from app.payout o
     where o.status in ('pending', 'failed') and o.eligible_at <= now() and o.transfer_id is null
       and not exists (select 1 from app.todo t where t.source in ('payout:' || o.id::text, 'payout_approve:' || o.id::text))
       and not (o.approved_at is not null and v_awx)
       and not exists (select 1 from app.payment s where s.id = o.source_payment and (s.disputed or s.status <> 'succeeded' or s.refunded_cents >= s.captured_cents))
     order by o.eligible_at limit greatest(1, least(coalesce(p_limit, 50), 500))
  loop
    if r.awx then
      insert into app.todo (title, due, priority, source)
      values (format('Approve the payout of $%s %s for %s', to_char(r.amount_cents / 100.0, 'FM999999990.00'), upper(r.currency), r.reference), current_date, 1, 'payout_approve:' || r.id::text);
    else
      insert into app.todo (title, due, priority, source)
      values (format('Pay out $%s %s by e-Transfer for %s, then mark this done', to_char(r.amount_cents / 100.0, 'FM999999990.00'), upper(r.currency), r.reference), current_date, 1, 'payout:' || r.id::text);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- What the job must do now: approved payouts to send, and sent ones whose Airwallex status to read.
create function app.payout_awx_due() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'on', (select on_ from app.payout_switch),
    'send', coalesce((select jsonb_agg(o.id order by o.approved_at) from app.payout o
       where (select on_ from app.payout_switch) and o.approved_at is not null and o.transfer_id is null and o.eligible_at <= now() and o.attempts < 5
         and (o.status = 'pending' or (o.status = 'sending' and o.claimed_at < now() - interval '10 minutes'))), '[]'::jsonb),
    'check', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'transfer_id', o.transfer_id)) from app.payout o
       where o.request_id is not null and o.status = 'sent' and o.transfer_id not like 'manual:%' and o.sent_at > now() - interval '10 days'
         and (o.checked_at is null or o.checked_at < now() - interval '15 minutes')), '[]'::jsonb))
$$;

-- Everything checked again under the row lock; then claimed: the request id is set once and the try is counted.
create function app.payout_awx_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.payout; b app.payout_bank;
begin
  select * into r from app.payout where id = p_id for update;
  if r.id is null then return jsonb_build_object('ok', false, 'reason', 'Payout not found'); end if;
  if not (select on_ from app.payout_switch) then return jsonb_build_object('ok', false, 'reason', 'Airwallex payouts are switched off'); end if;
  if r.approved_at is null then return jsonb_build_object('ok', false, 'reason', 'Not approved'); end if;
  if r.transfer_id is not null then return jsonb_build_object('ok', false, 'reason', 'Already sent'); end if;
  if r.status not in ('pending', 'sending') then return jsonb_build_object('ok', false, 'reason', 'The payout is ' || r.status); end if;
  if r.status = 'sending' and r.claimed_at > now() - interval '10 minutes' then return jsonb_build_object('ok', false, 'reason', 'Another run is sending it'); end if;
  if r.attempts >= 5 then return jsonb_build_object('ok', false, 'reason', 'Five tries failed'); end if;
  if r.eligible_at > now() then return jsonb_build_object('ok', false, 'reason', 'Not due yet'); end if;
  if exists (select 1 from app.payment s where s.id = r.source_payment and (s.disputed or s.status <> 'succeeded' or s.refunded_cents >= s.captured_cents)) then
    return jsonb_build_object('ok', false, 'reason', 'The payment behind it was refunded or is disputed');
  end if;
  select * into b from app.payout_bank where id = r.bank_id;
  if b.id is null or not b.is_current or b.verified_at is null then
    -- the account changed after the approval: never sent to an account nobody approved
    return jsonb_build_object('ok', false, 'reason', 'The bank account changed after approval: cancel this payout and queue it again');
  end if;
  update app.payout set status = 'sending', claimed_at = now(), attempts = attempts + 1, request_id = coalesce(request_id, 'payout_' || replace(id::text, '-', '')), updated_at = now()
   where id = r.id returning * into r;
  return jsonb_build_object('ok', true, 'payout_id', r.id, 'request_id', r.request_id, 'recover', r.attempts > 1, 'amount_cents', r.amount_cents, 'currency', r.currency,
    'reference', 'PAYOUT ' || upper(left(replace(r.id::text, '-', ''), 8)), 'party_id', r.party_id,
    'bank', jsonb_build_object('id', b.id, 'account_holder', b.account_holder, 'institution_no', b.institution_no, 'transit_no', b.transit_no, 'account_no', b.account_no,
      'account_last4', b.account_last4, 'beneficiary_id', b.beneficiary_id));
end $$;

create function app.payout_awx_beneficiary(p_id uuid, p_beneficiary text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if nullif(btrim(coalesce(p_beneficiary, '')), '') is null then raise exception 'No beneficiary' using errcode = '23514'; end if;
  update app.payout_bank set beneficiary_id = btrim(p_beneficiary) where id = (select bank_id from app.payout where id = p_id) and beneficiary_id is null;
end $$;

-- What Airwallex answered. p: {transfer_id, status, error, final}.
--   transfer_id: the transfer exists, the payout is sent. status FAILED or CANCELLED after that: back to failed, approval cleared,
--     a new request id for the next try, an Admin To do. PAID and the other statuses are only recorded.
--   error with final (first try only): the payout fails. Without final: tried again later, five tries at most.
create function app.payout_awx_result(p_id uuid, p jsonb) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.payout; v_st text := upper(nullif(p ->> 'status', '')); v_err text := left(nullif(btrim(coalesce(p ->> 'error', '')), ''), 300);
begin
  select * into r from app.payout where id = p_id for update;
  if r.id is null then raise exception 'Payout not found' using errcode = 'P0002'; end if;
  if nullif(p ->> 'transfer_id', '') is not null and r.transfer_id is null then
    if r.status <> 'sending' then raise exception 'The payout is %: a transfer is not recorded on it', r.status using errcode = '23514'; end if;
    update app.payout set status = 'sent', transfer_id = p ->> 'transfer_id', sent_at = now(), error = null, updated_at = now() where id = r.id returning * into r;
  end if;
  if v_err is not null and r.transfer_id is null then
    if coalesce((p ->> 'final')::boolean, false) and r.attempts <= 1 then
      update app.payout set status = 'failed', error = v_err, claimed_at = null, updated_at = now() where id = r.id returning * into r;
      insert into app.todo (title, due, priority, source) values (format('Payout not sent for %s: Airwallex refused it (%s). Check the bank details, then release it.', r.reference, v_err), current_date, 1, 'payout_failed:' || r.id::text || ':' || r.attempts::text);
    else
      perform app.payout_failed(r.id, v_err);
      select * into r from app.payout where id = p_id;
      if r.status = 'failed' then
        insert into app.todo (title, due, priority, source) values (format('Payout stuck for %s: five tries through Airwallex failed (%s). Nothing was sent twice.', r.reference, v_err), current_date, 1, 'payout_failed:' || r.id::text || ':' || r.attempts::text);
      end if;
    end if;
    return r.status;
  end if;
  if v_st is null or r.transfer_id is null then return r.status; end if;
  update app.payout set awx_status = v_st, checked_at = now(), updated_at = now() where id = r.id;
  if v_st in ('FAILED', 'CANCELLED') and r.status = 'sent' then
    update app.payout set status = 'failed', transfer_id = null, request_id = null, attempts = 0, sent_at = null,
        error = left(format('Airwallex %s transfer %s%s', lower(v_st), r.transfer_id, coalesce(': ' || v_err, '')), 300), updated_at = now() where id = r.id;
    insert into app.todo (title, due, priority, source) values (format('Payout failed at Airwallex for %s (%s). Release it to send again after approval.', r.reference, lower(v_st)), current_date, 1, 'payout_failed:' || r.id::text || ':' || r.transfer_id);
  end if;
  return (select status from app.payout where id = p_id);
end $$;

-- A switch the Admins turn off (nothing is sent) or on again.
create function app.payout_switch_set(p_staff uuid, p_on boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff where id = p_staff and active and (owner or role = 'admin')) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  update app.payout_switch set on_ = p_on where one;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'payout.switch', 'airwallex', jsonb_build_object('on', p_on));
end $$;

do $$
declare t text; f regprocedure;
begin
  foreach t in array array['payout_switch', 'payout_bank'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on app.%I to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname = any (array['payout_bank_submit', 'payout_bank_verify', 'payout_bank_of', 'payout_approve', 'payouts_awaiting_approval', 'payouts_manual_todos',
              'payout_awx_due', 'payout_awx_claim', 'payout_awx_beneficiary', 'payout_awx_result', 'payout_switch_set']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  revoke all on function app.payout_approval_clear() from public, anon, authenticated;
end $$;

-- ================================================================ Ajar parts
-- The lister's bank account as the lister sees it: the last four digits only.
insert into app.api_allow (name) values ('bank'), ('bank_save');
create function app.api_bank(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select jsonb_build_object('holder', b.account_holder, 'last4', b.account_last4, 'verified', b.verified_at is not null)
                     from app.payout_bank b where b.party_id = app.uuid_of(p, 'account_id') and b.is_current), 'null'::jsonb) $$;
-- The lister gives a bank account: the number arrives already encrypted by the server (kit field-crypto).
create function app.api_bank_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := app.uuid_of(p, 'account_id');
begin
  if not exists (select 1 from app.account where id = v_id) then raise exception 'Sign in to add a bank account.' using errcode = '42501'; end if;
  if length(btrim(coalesce(p ->> 'account_holder', ''))) < 2 then raise exception 'Type the name on the bank account.' using errcode = '22023'; end if;
  if coalesce(p ->> 'institution_no', '') !~ '^\d{3}$' then raise exception 'The institution number is 3 digits.' using errcode = '22023'; end if;
  if coalesce(p ->> 'transit_no', '') !~ '^\d{5}$' then raise exception 'The transit number is 5 digits.' using errcode = '22023'; end if;
  if coalesce(p ->> 'account_last4', '') !~ '^\d{4}$' or coalesce(p ->> 'account_no', '') = '' then raise exception 'Type the account number (7 to 12 digits).' using errcode = '22023'; end if;
  perform app.payout_bank_submit(v_id, p);
  insert into app.audit_log (actor, action, subject, detail) values ('account:' || v_id::text, 'lister.bank_save', v_id::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- Admin: the banks waiting to be verified and the payouts waiting for an approval, with the lister's name.
create function app.d_payout_approvals(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'banks', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'holder', b.account_holder, 'institution_no', b.institution_no, 'transit_no', b.transit_no, 'last4', b.account_last4,
        'lister', a.name) order by b.created_at desc), '[]'::jsonb) from app.payout_bank b left join app.account a on a.id = b.party_id
        where b.is_current and b.verified_at is null),
    'waiting', (select coalesce(jsonb_agg(w.j order by w.j ->> 'eligible_at'), '[]'::jsonb) from (select x || jsonb_build_object('lister', (select a.name from app.account a where a.id = (x ->> 'party_id')::uuid)) j
        from jsonb_array_elements(app.payouts_awaiting_approval()) x) w),
    'on', (select on_ from app.payout_switch),
    'failed', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'reference', y.reference, 'amount_cents', y.amount_cents, 'error', y.error) order by y.updated_at desc), '[]'::jsonb)
        from app.payout y where y.status = 'failed')) $$;
create function app.d_payout_bank_verify(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin perform app.payout_bank_verify(app.me(), app.uuid_of(p, 'id')); return jsonb_build_object('ok', true); end $$;
create function app.d_payout_approve(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin perform app.payout_approve(app.me(), app.uuid_of(p, 'id')); return jsonb_build_object('ok', true); end $$;
create function app.d_payout_switch(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin perform app.payout_switch_set(app.me(), coalesce((p ->> 'on')::boolean, false)); return jsonb_build_object('ok', true); end $$;
insert into app.door_allow (call, name) values ('admin_read', 'payout_approvals'), ('admin_do', 'payout_bank_verify'), ('admin_do', 'payout_approve'), ('admin_do', 'payout_switch');

insert into app.door_area (name, area) values ('payout_approvals', 'payments'), ('payout_bank_verify', 'payments'), ('payout_approve', 'payments'), ('payout_switch', 'payments');

revoke all on function app.api_bank(jsonb), app.api_bank_save(jsonb), app.d_payout_approvals(jsonb), app.d_payout_bank_verify(jsonb), app.d_payout_approve(jsonb), app.d_payout_switch(jsonb) from public, anon, authenticated;
grant execute on function app.api_bank(jsonb), app.api_bank_save(jsonb), app.d_payout_approvals(jsonb), app.d_payout_bank_verify(jsonb), app.d_payout_approve(jsonb), app.d_payout_switch(jsonb) to service_role;

update app.schema_marker set version = 104, applied_at = now();
