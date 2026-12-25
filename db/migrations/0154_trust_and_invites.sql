-- 0154 REQ-031, REQ-105, REQ-114: tidier account hand-over, sign-in options as a setting, invitations to shops with everything
-- the law asks for (still off), prices of a dollar or less from a website left out, and Prince Edward Island shops read again.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- 1. the account hand-over
-- One function for every path that proves an address (a link from the inbox, the Almash login, a shop's claim). An account whose
-- address was never confirmed starts clean for its owner; a confirmed account is left as it is. True when it was handed over.
alter table app.account add column owner_set_at timestamptz; -- when it was handed over: a card of an older payment is not kept again
create function app.account_hand_over(p_id uuid) returns boolean language plpgsql security definer set search_path = app, pg_temp as $$
declare v_busy boolean := exists (select 1 from app.rent_request q where p_id in (q.renter_id, q.lister_id) and q.status in ('accepted', 'confirmed', 'active', 'returned', 'disputed'));
begin
  perform 1 from app.account where id = p_id and email_verified_at is null for update;
  if not found then return false; end if;
  delete from app.account_session where account_id = p_id;
  delete from app.account_token where account_id = p_id and used_at is null;
  -- nobody ever signed in here (a shop Ajar prepared): its settings are Ajar's own and stay
  if exists (select 1 from app.account where id = p_id and password_hash is null and last_sign_in_at is null) then return true; end if;
  delete from app.push_device where account_id = p_id;
  delete from app.push_pref where who = 'a:' || p_id;
  update app.text_outbox set status = 'dropped' where account_id = p_id and status = 'queued';
  -- where money goes and what pays: added again by the owner
  update app.payout set approved_by = null, approved_at = null, bank_id = null, updated_at = now()
   where bank_id in (select id from app.payout_bank where party_id = p_id and is_current) and status in ('pending', 'failed') and transfer_id is null;
  update app.payout_bank set is_current = false where party_id = p_id and is_current;
  delete from app.connect_account where party_id = p_id;
  -- a rental under way keeps its card and its payment link, and a person looks at it
  if v_busy then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Check the open rentals of an account whose owner just confirmed it', 1, 'account', 'account_setup', 'support', '/staff/accounts/' || p_id, 'setup:' || p_id)
      on conflict (subject) where done_at is null do nothing;
  else
    delete from app.payment_customer where party_id = p_id;
    update app.payment_request set status = 'canceled' where party_id = p_id and status = 'open';
  end if;
  update app.subscription set cancel_at_period_end = true where account_id = p_id and status <> 'ended' and granted_by is null;
  delete from app.referral where friend_id = p_id and status = 'joined';
  -- teams, invitations, calendar links, the store's own domain, standing price rules
  delete from app.company_member where account_id = p_id;
  update app.company_invite set expires_at = now() where invited_by = p_id and used_at is null and expires_at > now();
  delete from app.listing_ical where listing_id in (select id from app.listing where account_id = p_id);
  update app.ical_import set active = false where listing_id in (select id from app.listing where account_id = p_id);
  update app.listing set pickup_address = null, pickup_postal = null, pickup_lat = null, pickup_lng = null where account_id = p_id;
  update app.price_rule set active = false where account_id = p_id and active;
  update app.shop set store_on = false, bio = '', tagline = null, logo_key = null, banner_key = null, custom_domain = null, domain_status = 'none', domain_token = null, domain_verified_at = null, domain_checked_at = null where account_id = p_id;
  -- choices about notices, open privacy requests, identity pictures (removed by the daily clean-up)
  delete from app.saved_listing where account_id = p_id;
  delete from app.notify_pref where account_id = p_id;
  delete from app.notify_setting where account_id = p_id;
  delete from app.notify_digest_item where account_id = p_id;
  update app.todo set done_at = now() where done_at is null and (subject = 'lister:' || p_id or subject in (select 'id:' || id from app.id_check where account_id = p_id) or subject in (select 'privacy:' || id from app.privacy_request where account_id = p_id and status = 'open'));
  update app.privacy_request set status = case when status = 'open' then 'withdrawn' else status end, token_sha256 = null, link_until = null where account_id = p_id;
  update app.account_deletion_request set status = 'withdrawn', decided_at = now() where account_id = p_id and status = 'requested';
  update app.id_check set status = 'rejected', reason = 'The account has a new owner.', reviewed_at = now(), valid_until = null, purge_after = now() where account_id = p_id and purged_at is null;
  update app.account set password_hash = null, phone = null, phone_verified_at = null, bio = null, lister_status = 'none', lister_type = null, lister_decided_at = null, lister_answers = '{}'::jsonb, marketing_email = false, saved_alerts = false, owner_set_at = now(), rental_terms = '', place_id = null, refund_to = 'card', currency = null,
      birth_month = null, birth_day = null, birthday_set_at = null, last_sign_in_at = null where id = p_id;
  insert into app.audit_log (actor, action, subject, detail) values ('system', 'account.hand_over', p_id::text, '{}'::jsonb);
  return true;
end $$;
revoke all on function app.account_hand_over(uuid) from public, anon, authenticated, service_role;

-- a link from an email: `account` is who is signed in on the browser that pressed the button. A confirm link keeps the account
-- as it is only there; anywhere else the account is handed over and its owner chooses a password.
drop function app.account_token_use(text, text);
create function app.account_token_use(p_hash text, p_kind text, p_account uuid default null, p_says_who boolean default true) returns uuid language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid;
begin
  update app.account_token set used_at = now() where token_hash = p_hash and kind = p_kind and used_at is null and expires_at > now() returning account_id into v;
  if v is null then raise exception 'This link has expired or was already used. Ask for a new one.' using errcode = 'P0001'; end if;
  perform set_config('app.handed_over', '', true);
  if p_kind <> 'verify' or (p_says_who and p_account is distinct from v) then perform set_config('app.handed_over', case when app.account_hand_over(v) then v::text else '' end, true); end if;
  -- any link that reached the inbox proves the address
  update app.account set email_verified_at = coalesce(email_verified_at, now()) where id = v;
  return v;
end $$;
revoke all on function app.account_token_use(text, text, uuid, boolean) from public, anon, authenticated, service_role;
create or replace function app.api_token_use(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid := app.account_token_use(p ->> 'token_hash', p ->> 'kind', nullif(p ->> 'account_id', '')::uuid, p ? 'account_id'); -- the site before this version does not say who is signed in: its links confirm as they did
begin return jsonb_build_object('account_id', v, 'handed_over', current_setting('app.handed_over', true) = v::text); end $$;

create or replace function app.api_almash_signin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account;
begin
  if not coalesce(app.setting_bool('almash_login_on'), false) then raise exception 'This way to sign in is not available.' using errcode = 'P0001'; end if;
  select * into a from app.account where email = lower(btrim(p ->> 'email')) for update;
  if a.id is null then return jsonb_build_object('id', null, 'closed', false); end if;
  if a.suspended_at is not null then return jsonb_build_object('id', null, 'closed', true); end if;
  if app.account_hand_over(a.id) then update app.account set email_verified_at = now() where id = a.id; end if;
  return jsonb_build_object('id', a.id, 'closed', false);
end $$;
select pg_temp.patch_fn('app.source_claim(jsonb)'::regprocedure, $o$  if v_member is not null then
$o$, $n$  if v_member is not null then
    perform app.account_hand_over(v_member);
$n$);

select pg_temp.patch_fn('app.api_bank_save(jsonb)'::regprocedure, $o$  if length(btrim(coalesce(p ->> 'account_holder', ''))) < 2$o$, $n$  if exists (select 1 from app.account where id = v_id and email_verified_at is null) then raise exception 'Confirm your email address first, then add your bank account. We sent you a link when you signed up.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'account_holder', ''))) < 2$n$);

-- a card is kept for the next payment only from a payment made since the owner has the account
select pg_temp.patch_fn('app.payment_record(jsonb)'::regprocedure, $o$and i ->> 'method_id' is not null then$o$, $n$and i ->> 'method_id' is not null
     and not exists (select 1 from app.account a where a.id = v_row.party_id and a.owner_set_at >= v_row.created_at) then$n$);

-- ---------------------------------------------------------------- 2. sign-in options
insert into app.setting (key, value, label, grp, is_public) values
  ('almash_login_on', 'false', 'Sign-in page: show "Continue with your Almash account"', 'approval', false);
create function app.api_signin_options(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('almash', coalesce(app.setting_bool('almash_login_on'), false)) $$;

-- ---------------------------------------------------------------- 3. invitations to imported shops (the switch stays off)
insert into app.setting (key, value, label, grp, is_public) values
  ('invite_contact', '""', 'Shop invitations: the address for questions, printed in every invitation (empty: the support email)', 'sourcing', false),
  ('invite_from_address', '"hello@listings.ajar.rent"', 'Shop invitations: the address they are sent from (replies go to the support email)', 'sourcing', false),
  ('invite_warm_start', '25', 'Shop invitations: how many a day in the first days', 'sourcing', false),
  ('invite_warm_days', '5', 'Shop invitations: days before the number a day doubles, up to the daily limit', 'sourcing', false),
  ('mail_events_at', '""', 'Email: when bounce and complaint reports were connected (written by the site; invitations wait for it)', 'email', false);
update app.setting set value = '100', updated_at = now() where key = 'invite_daily_cap' and value = '25';
update app.setting set label = 'Shop invitations: the daily limit they grow to' where key = 'invite_daily_cap';
-- printed on the site and in emails once it is written, so it is public
update app.setting set is_public = true, label = 'Our mailing address: printed in every shop invitation (nothing is sent while it is empty), and in the footer of the site and of emails' where key = 'invite_mail_address';

alter table app.source_claim_mail
  add column page_email text,             -- the address the shop's own page showed when it was read; an invitation goes to no other
  add column invited_at timestamptz,      -- queued by the invitation job (a claim link staff make by hand has none)
  add column sent_at timestamptz, add column opened_at timestamptz, add column bounced_at timestamptz, add column complained_at timestamptz;
create index source_claim_mail_to on app.source_claim_mail (to_email);
create index source_claim_mail_sent on app.source_claim_mail (sent_at desc) where sent_at is not null;
update app.source_claim_mail set page_email = to_email where found_url is not null;

create or replace function app.source_mail_fact(p_business uuid, p_email text, p_url text, p_no_solicit boolean) returns void language sql security definer set search_path = app, pg_temp as $$
  insert into app.source_claim_mail (business_id, to_email, found_url, no_solicit, page_email) select b.id, lower(btrim(p_email)), p_url, p_no_solicit, lower(btrim(p_email)) from app.source_business b
     where b.id = p_business and b.claimed_at is null and b.opted_out_at is null and lower(btrim(p_email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'
  on conflict (business_id) do update set to_email = excluded.to_email, found_url = excluded.found_url, no_solicit = excluded.no_solicit, page_email = excluded.page_email where source_claim_mail.status = 'held' $$;
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, $o$    if b.listed then v_first := false; end if;$o$, $n$    -- which address the site itself shows, and where: an address the page no longer shows is no longer ready
    if v_state = 'ok' then
      update app.source_claim_mail set page_email = v_email, found_url = case when v_email is not null and p ->> 'email_url' ~ '^https?://' then left(p ->> 'email_url', 300) end where business_id = b.id and status = 'held';
    end if;
    if b.listed then v_first := false; end if;$n$);

-- why a held invitation may not go; empty: it is ready
create or replace function app.invite_block(m app.source_claim_mail) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select case when b.opted_out_at is not null then 'removed' when b.claimed_at is not null then 'claimed' when not b.listed then 'hidden'
    when b.no_solicit or coalesce(m.no_solicit, false) then 'the page asks for no commercial email'
    when m.found_url is null or m.page_email is distinct from lower(m.to_email) then 'no public page with the address on record'
    when m.no_solicit is null and b.site_state is distinct from 'ok' then 'the page was not read for a note'
    when m.to_email ~ '^(no-?reply|donotreply|privacy|abuse|postmaster)@' then 'not an address for enquiries'
    when exists (select 1 from app.email_suppression s where s.address = lower(m.to_email)) then 'the address asked for no email'
    when exists (select 1 from app.source_claim_mail o where o.to_email = m.to_email and o.invited_at is not null) then 'the address was invited already' end
  from app.source_business b where b.id = m.business_id $$;

-- the number for today: a small start that doubles, up to the daily limit
create function app.invite_room_today() returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select least(greatest(coalesce(app.setting_int('invite_daily_cap'), 0), 0)::numeric, greatest(coalesce(app.setting_int('invite_warm_start'), 25), 0) * power(2::numeric, least(d.n / greatest(coalesce(app.setting_int('invite_warm_days'), 5), 1), 12)))::integer
    from (select coalesce((now() at time zone 'America/Toronto')::date - (min(invited_at) at time zone 'America/Toronto')::date, 0) as n from app.source_claim_mail) d $$;
-- why sending ends by itself, counted from the moment an Admin last turned it on; empty: it goes on
create function app.invite_stop() returns text language sql stable security definer set search_path = app, pg_temp as $$
  with s as (select updated_at from app.setting where key = 'sourced_claim_email_on')
  select case when exists (select 1 from app.source_claim_mail, s where complained_at >= s.updated_at) then 'a shop marked an invitation as unwanted'
    when (select count(*) from (select bounced_at from app.source_claim_mail where sent_at is not null order by sent_at desc limit 100) x, s where x.bounced_at >= s.updated_at) > 3 then 'more than 3 of the last 100 invitations came back' end $$;
create function app.invite_watch() returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare v text := app.invite_stop();
begin
  if v is null or not coalesce(app.setting_bool('sourced_claim_email_on'), false) then return null; end if;
  update app.setting set value = 'false', updated_at = clock_timestamp() where key = 'sourced_claim_email_on';
  insert into app.audit_log (actor, action, subject, detail) values ('system', 'invites.stopped', 'sourced_claim_email_on', jsonb_build_object('why', v));
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Shop invitations stopped: ' || v, 1, 'system', 'invite_stop', 'admin', '/staff/sourcing', 'invite-stop')
    on conflict (subject) where done_at is null do nothing;
  perform app.live_bump(array['sourcing', 'settings']);
  return v;
end $$;

create or replace function app.invite_counts() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with m as (select c.*, app.invite_block(c) as why, b.claimed_at, b.opted_out_at from app.source_claim_mail c join app.source_business b on b.id = c.business_id)
  select jsonb_build_object('on', coalesce(app.setting_bool('sourced_claim_email_on'), false), 'cap', app.invite_room_today(), 'limit', app.setting_int('invite_daily_cap'), 'address', coalesce(app.setting('invite_mail_address') #>> '{}', ''),
    'contact', coalesce(nullif(btrim(app.setting('invite_contact') #>> '{}'), ''), app.setting('support_email') #>> '{}'), 'from', app.setting('invite_from_address') #>> '{}', 'reports', coalesce(app.setting('mail_events_at') #>> '{}', '') <> '',
    'today', count(*) filter (where (invited_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date),
    'ready', count(*) filter (where status = 'held' and why is null), 'held', count(*) filter (where status = 'held' and why is not null and why not in ('claimed', 'removed')),
    'queued', count(*) filter (where invited_at is not null and sent_at is null), 'sent', count(*) filter (where sent_at is not null), 'opened', count(*) filter (where invited_at is not null and opened_at is not null),
    'claimed', count(*) filter (where invited_at is not null and claimed_at is not null), 'bounced', count(*) filter (where bounced_at is not null), 'complained', count(*) filter (where complained_at is not null),
    'unsubscribed', count(*) filter (where invited_at is not null and status = 'opted_out'),
    'no_email', (select count(*) from app.source_business b where b.listed and b.claimed_at is null and b.opted_out_at is null and not exists (select 1 from app.source_claim_mail c where c.business_id = b.id)),
    'why', coalesce((select jsonb_agg(jsonb_build_object('why', why, 'n', n) order by n desc) from (select why, count(*) n from m where status = 'held' and why is not null and why not in ('claimed', 'removed') group by why) w), '[]'::jsonb),
    'sample', (select jsonb_build_object('business', b.name, 'place', pl.name, 'kinds', (select count(*) from app.source_item i where i.business_id = b.id and i.ref is null), 'found_url', x.found_url)
                 from m x join app.source_business b on b.id = x.business_id join app.place pl on pl.id = b.place_id where x.status = 'held' order by (x.why is null) desc, x.created_at limit 1)) from m $$;

create or replace function app.source_claim_release(p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare m record; v_token text; v_notices jsonb := '[]'::jsonb; c jsonb; v_room integer; v_stop text := app.invite_watch();
begin
  c := app.invite_counts();
  v_stop := case when v_stop is not null then v_stop when not (c ->> 'on')::boolean then 'off' when length(btrim(c ->> 'address')) < 15 then 'the mailing address is empty'
    when coalesce(c ->> 'contact', '') !~ '^[^@\s]+@[^@\s]+$' then 'the address for questions is empty' when not (c ->> 'reports')::boolean then 'bounce and complaint reports are not connected' end;
  if v_stop is not null then return jsonb_build_object('notices', '[]'::jsonb, 'held', (select count(*) from app.source_claim_mail where status = 'held'), 'stopped', v_stop); end if;
  v_room := greatest(least((c ->> 'cap')::integer - (c ->> 'today')::integer, coalesce((p ->> 'limit')::integer, 25), 100), 0);
  for m in select x.business_id, x.to_email, x.found_url, x.remove_key, b.name, pl.name as place, (select count(*) from app.source_item i where i.business_id = b.id and i.ref is null) as items
             from app.source_claim_mail x join app.source_business b on b.id = x.business_id join app.place pl on pl.id = b.place_id
            where x.status = 'held' and app.invite_block(x) is null
              -- one address, one invitation, however many shops show it
              and not exists (select 1 from app.source_claim_mail y where y.to_email = x.to_email and y.status = 'held' and y.business_id < x.business_id and app.invite_block(y) is null)
            -- a shop a renter is waiting for comes first
            order by exists (select 1 from app.item_ask a join app.source_item i on i.id = a.item_id where i.business_id = b.id and a.status in ('waiting', 'passed')) desc, x.created_at limit v_room for update of x skip locked loop
    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update app.source_business set claim_token_hash = app.token_hash(v_token), claim_token_expires_at = now() + interval '30 days' where id = m.business_id;
    update app.source_claim_mail set status = 'queued', released_at = now(), invited_at = now() where business_id = m.business_id;
    v_notices := v_notices || jsonb_build_object('code', 'business_claim_invite', 'to', jsonb_build_array(m.to_email),
      'data', jsonb_build_object('business', m.name, 'place', m.place, 'kinds', m.items, 'token', v_token, 'remove', m.remove_key, 'found_url', m.found_url, 'address', c ->> 'address', 'contact', c ->> 'contact'));
  end loop;
  return jsonb_build_object('notices', v_notices, 'held', (select count(*) from app.source_claim_mail where status = 'held'));
end $$;

-- the claim page was opened by a person (the page says so once it is on screen; a program that only fetches links does not)
create function app.api_source_claim_seen(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.source_claim_mail m set opened_at = now() from app.source_by_token(p ->> 'token') b where m.business_id = b.id and m.invited_at is not null and m.opened_at is null returning 1)
  select jsonb_build_object('ok', true, 'first', exists (select 1 from u)) $$;

-- the outbox: a row may name its own sender and reply address; only the invitation does, and the database fills both in
alter table app.notification_outbox add column from_address text check (from_address ~ '^[^@\s<>]+@[^@\s<>]+$'), add column reply_to text check (reply_to ~ '^[^@\s<>]+@[^@\s<>]+$');
create function app.outbox_sender() returns trigger language plpgsql set search_path = app, pg_temp as $$
begin
  if new.template = 'business_claim_invite' then new.from_address := app.setting('invite_from_address') #>> '{}'; new.reply_to := app.setting('support_email') #>> '{}'; end if;
  return new;
end $$;
create trigger notification_outbox_sender before insert on app.notification_outbox for each row execute function app.outbox_sender();
-- every email goes through Amazon SES since kit 0.3.0: a marketing email that went out must be recorded as sent
alter table app.notification_outbox drop constraint notification_outbox_marketing_not_ses;
select pg_temp.patch_fn('app.api_outbox_due(jsonb)'::regprocedure, $o$'fromName', from_name)$o$, $n$'fromName', from_name, 'fromAddress', from_address, 'replyTo', reply_to)$n$);
-- an invitation still in the queue waits while the switch is off
select pg_temp.patch_fn('app.api_outbox_due(jsonb)'::regprocedure, $o$where status = 'queued' and send_after <= now() order by send_after$o$, $n$where status = 'queued' and send_after <= now() and (template is distinct from 'business_claim_invite' or coalesce(app.setting_bool('sourced_claim_email_on'), false)) order by send_after$n$);
select pg_temp.patch_fn('app.api_outbox_result(jsonb)'::regprocedure, $o$    where id = (r ->> 'id')::uuid;$o$, $n$    where id = (r ->> 'id')::uuid;
    if r ->> 'status' = 'sent' then
      update app.source_claim_mail m set sent_at = now() from app.notification_outbox o where o.id = (r ->> 'id')::uuid and o.template = 'business_claim_invite' and m.to_email = o.to_address and m.invited_at is not null and m.sent_at is null;
    end if;$n$);

-- what the mail provider reports back: an address that does not exist, or a person who marked an email as unwanted
create function app.api_mail_event(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare e jsonb; v_mail text; n integer := 0;
begin
  if coalesce((p ->> 'connected')::boolean, false) then update app.setting set value = to_jsonb(now()::text), updated_at = now() where key = 'mail_events_at'; end if;
  for e in select * from jsonb_array_elements(coalesce(p -> 'events', '[]'::jsonb)) loop
    v_mail := lower(btrim(coalesce(e ->> 'email', '')));
    continue when coalesce(e ->> 'kind', '') not in ('bounce', 'complaint') or v_mail !~ '^[^@\s]+@[^@\s]+$';
    perform app.email_suppress(v_mail, e ->> 'kind');
    update app.source_claim_mail set bounced_at = case when e ->> 'kind' = 'bounce' then coalesce(bounced_at, now()) else bounced_at end, complained_at = case when e ->> 'kind' = 'complaint' then coalesce(complained_at, now()) else complained_at end
     where to_email = v_mail and invited_at is not null;
    n := n + 1;
  end loop;
  return jsonb_build_object('n', n, 'stopped', app.invite_watch());
end $$;

insert into app.api_allow (name) values ('signin_options'), ('source_claim_seen'), ('mail_event');
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('api_signin_options', 'api_source_claim_seen', 'api_mail_event', 'invite_room_today', 'invite_stop', 'invite_watch', 'outbox_sender') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    if f::text ~ '^app\.api_' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- 4. what the shops' websites said
-- a dollar or less is a misread price for anything but linen, party things and kitchenware
update app.source_item set price_day_cents = case when price_day_cents > 100 then price_day_cents end, price_weekend_cents = case when price_weekend_cents > 100 then price_weekend_cents end,
    price_week_cents = case when price_week_cents > 100 then price_week_cents end, price_flat_cents = case when price_flat_cents > 100 then price_flat_cents end
 where ref is not null and tag not in ('linen', 'party', 'kitchen') and least(price_day_cents, price_weekend_cents, price_week_cents, price_flat_cents) <= 100;
-- Prince Edward Island is read again by the better reader
update app.source_business b set site_read_at = null from app.place pl where pl.id = b.place_id and pl.region = 'PE' and b.site_read_at is not null and b.claimed_at is null;

-- ---------------------------------------------------------------- 5. test figures never show on the live site
-- today's rates from the test table make way for the bank's: yesterday's stay in use until the next run
delete from app.fx_rate r where r.source = 'bank' and r.day = (now() at time zone 'America/Toronto')::date and round(1 / r.per_base, 6) = (case r.currency when 'USD' then 1.40 when 'EUR' then 1.50 when 'GBP' then 1.75 when 'AUD' then 0.90 when 'MXN' then 0.075 when 'AED' then 0.38 end)
  and exists (select 1 from app.fx_rate o where o.currency = r.currency and o.day < r.day);
update app.fx_rate r set day = day - 1 where r.source = 'bank' and r.day = (now() at time zone 'America/Toronto')::date and round(1 / r.per_base, 6) = (case r.currency when 'USD' then 1.40 when 'EUR' then 1.50 when 'GBP' then 1.75 when 'AUD' then 0.90 when 'MXN' then 0.075 when 'AED' then 0.38 end);
do $$ begin
  if exists (select 1 from app.gsc_link where account_email = 'search-console@example.test') then
    delete from app.gsc_page_totals where true; delete from app.gsc_page_queries where true; delete from app.gsc_url_inspection where true; delete from app.gsc_rewrite_queue where true;
    update app.gsc_link set status = 'not_connected', account_email = null, property = null, connected_at = null, connected_by = null, last_sync_at = null, last_sync_day = null, clicks = 0, impressions = 0, ctr = null, position = null, sitemap_at = null, updated_at = now() where id;
    update app.owner_step set done_at = null where code = 'search_console';
  end if;
end $$;

update app.schema_marker set version = 154, applied_at = now();
