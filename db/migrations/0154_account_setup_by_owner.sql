-- 0154 REQ-114, REQ-031: account set-up is finished by the owner of the address. One function, app.account_owner_setup, starts
-- the account's settings afresh when its owner confirms it, and every way in uses it: the sign-in link, the reset link, the
-- confirm link pressed while signed out, the Almash login and a business claim. A confirmed account is never touched.
-- Payout bank details are taken once the email is confirmed. The Almash button on the sign-in page has an Admin switch, off to
-- start. Decisions per table: docs/changes/0154_account_setup_by_owner.md. Test: db/tests/99_z154_account_setup.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- when the owner finished the set-up of an account that had settings already: a card kept by an older payment is not kept again
alter table app.account add column owner_set_at timestamptz;

-- 1. the owner of the address finishes the set-up. True when the account was waiting for that, false (and nothing changes)
-- when it was confirmed before.
create function app.account_owner_setup(p_account uuid) returns boolean language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account;
begin
  select * into a from app.account where id = p_account for update;
  if a.id is null or a.email_verified_at is not null then return false; end if;
  if a.suspended_at is not null then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  delete from app.account_session where account_id = a.id;
  delete from app.account_token where account_id = a.id and used_at is null;
  -- nobody ever had a password or a session here (a business Ajar prepared): its settings are Ajar's own and stay
  if a.password_hash is null and a.last_sign_in_at is null then
    update app.account set email_verified_at = now() where id = a.id;
    return true;
  end if;
  -- phones and what waits for them
  delete from app.push_device where account_id = a.id;  -- its queued alerts go with it
  delete from app.push_pref where who = 'a:' || a.id;
  update app.text_outbox set status = 'dropped' where account_id = a.id and status = 'queued';
  -- where money goes and comes from
  update app.payout set approved_by = null, approved_at = null, bank_id = null, updated_at = now()
   where bank_id in (select id from app.payout_bank where party_id = a.id and is_current) and status in ('pending', 'failed') and transfer_id is null;
  update app.payout_bank set is_current = false where party_id = a.id and is_current;
  delete from app.connect_account where party_id = a.id;
  delete from app.payment_customer where party_id = a.id;
  update app.subscription set cancel_at_period_end = true where account_id = a.id and status <> 'ended' and granted_by is null;
  -- who the person is: ID checks (the pictures follow the normal keeping period), the shop's own words and pictures
  update app.todo set done_at = now() where done_at is null and (subject = 'lister:' || a.id
    or subject in (select 'id:' || id from app.id_check where account_id = a.id) or subject in (select 'privacy:' || id from app.privacy_request where account_id = a.id and status = 'open'));
  update app.id_check set status = 'rejected', reason = 'Add your own ID to finish your account.', valid_until = null,
    purge_after = coalesce(purge_after, now() + make_interval(days => coalesce(app.setting_int('id_retention_days'), 90))) where account_id = a.id and status <> 'rejected';
  update app.shop set bio = '', tagline = null, logo_key = null, banner_key = null, place_id = null, store_on = false, custom_domain = null, domain_status = 'none', domain_token = null,
    domain_checked_at = null, domain_verified_at = null where account_id = a.id;
  -- choices, links to outside programs and requests about the account itself
  delete from app.notify_pref where account_id = a.id;
  delete from app.notify_setting where account_id = a.id;
  delete from app.saved_listing where account_id = a.id;
  delete from app.listing_ical where listing_id in (select id from app.listing where account_id = a.id);
  update app.privacy_request set status = 'withdrawn', done_at = now() where account_id = a.id and status = 'open';
  update app.privacy_request set link_until = now() where account_id = a.id and link_until > now();
  update app.account_deletion_request set status = 'withdrawn', decided_at = now() where account_id = a.id and status = 'requested';
  update app.account set password_hash = null, email_verified_at = now(), owner_set_at = now(), phone = null, phone_verified_at = null, place_id = null, bio = null,
    lister_status = 'none', lister_type = null, lister_answers = '{}'::jsonb, lister_decided_at = null, rental_terms = '', marketing_email = false, saved_alerts = false, refund_to = 'card',
    birth_month = null, birth_day = null, birthday_set_at = null where id = a.id;
  -- a rental under way keeps going: a person looks whether it needs a card, a phone number or a bank account again
  if exists (select 1 from app.rent_request q where (q.renter_id = a.id or q.lister_id = a.id) and q.status in ('accepted', 'confirmed', 'active', 'returned', 'disputed')) then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Check the open rentals of an account whose owner just finished its set-up', 1, 'account', 'account_setup', 'support', '/staff/accounts/' || a.id, 'setup:' || a.id)
    on conflict (subject) where done_at is null do nothing;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values ('account:' || a.id, 'account.setup', a.id::text, '{}'::jsonb);
  perform app.live_bump(array['listers', 'stores']);
  return true;
end $$;
revoke all on function app.account_owner_setup(uuid) from public, anon, authenticated, service_role;

-- 2. the one-time links. A sign-in link and a reset link finish the set-up. The confirm link does too, except for the person
-- who is signed in to that same account: it confirms the address and keeps everything. p_says_who is false for a site that
-- does not say who is signed in (the version before this one).
drop function app.account_token_use(text, text);
create function app.account_token_use(p_hash text, p_kind text, p_signed_in uuid default null, p_says_who boolean default false) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid; v_setup boolean := false;
begin
  update app.account_token set used_at = now() where token_hash = p_hash and kind = p_kind and used_at is null and expires_at > now() returning account_id into v;
  if v is null then raise exception 'This link has expired or was already used. Ask for a new one.' using errcode = 'P0001'; end if;
  if p_kind in ('link', 'reset') or (p_says_who and p_signed_in is distinct from v) then v_setup := app.account_owner_setup(v); end if;
  -- any link that reached the inbox proves the address
  update app.account set email_verified_at = now() where id = v and email_verified_at is null;
  return jsonb_build_object('account_id', v, 'setup', v_setup);
end $$;
revoke all on function app.account_token_use(text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function app.account_token_use(text, text, uuid, boolean) to service_role;
create or replace function app.api_token_use(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.account_token_use(p ->> 'token_hash', p ->> 'kind', app.uuid_of(p, 'signed_in'), p ? 'signed_in') $$;

-- 3. the Almash login and a business claim: the same function
select pg_temp.patch_fn('app.api_almash_signin(jsonb)'::regprocedure, $o$  if a.email_verified_at is null then
    delete from app.account_session where account_id = a.id;
    delete from app.account_token where account_id = a.id and used_at is null;
    update app.account set password_hash = null, email_verified_at = now() where id = a.id;
  end if;$o$, $n$  perform app.account_owner_setup(a.id);$n$);
select pg_temp.patch_fn('app.source_claim(jsonb)'::regprocedure, $o$  if v_member is not null then
$o$, $n$  if v_member is not null then
    perform app.account_owner_setup(v_member);
$n$);

-- 4. a card is kept for the next payment only from a payment made since the owner finished the set-up
select pg_temp.patch_fn('app.payment_record(jsonb)'::regprocedure, $o$and i ->> 'method_id' is not null then$o$,
  $n$and i ->> 'method_id' is not null
     and not exists (select 1 from app.account a where a.id = v_row.party_id and a.owner_set_at >= v_row.created_at) then$n$);

-- 5. payout bank details once the email is confirmed
select pg_temp.patch_fn('app.api_bank_save(jsonb)'::regprocedure, $o$using errcode = '42501'; end if;$o$, $n$using errcode = '42501'; end if;
  if not exists (select 1 from app.account where id = v_id and email_verified_at is not null) then raise exception 'Confirm your email first, then add your bank account. The button is in the email we sent you.' using errcode = 'P0001'; end if;$n$);

-- 6. the Almash button on the sign-in page: an Admin switch
insert into app.setting (key, value, label, grp, is_public) values
  ('almash_login_button', 'false', 'Almash login: show the button on the sign-in page (switch the login on in the Almash hub first)', 'approval', true);

update app.schema_marker set version = 154, applied_at = now();
