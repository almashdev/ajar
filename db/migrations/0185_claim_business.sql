-- 0185 platform REQ-112: a business takes over its own page (kit sql/claim.sql.tmpl). The link goes to the address its own
-- website shows, or to one at exactly that domain; anybody else is checked by a person. Then details, a password, the terms,
-- and the account is open with the earlier requests in it. A wrong claim is undone by an Admin, with all that came in since.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
set local check_function_bodies = off;

insert into app.setting (key, value, label, grp, is_public) values
  ('claim_on', 'true', 'Claim a business: owners can claim their page by themselves', 'sourcing', false),
  ('claim_remind_days', '"2, 5, 10"', 'Claim a business: days on which an unfinished claim gets a reminder', 'sourcing', false),
  ('claim_end_days', '30', 'Claim a business: days before an unfinished claim ends', 'sourcing', false),
  ('claim_link_days', '2', 'Claim a business: days a link works', 'sourcing', false),
  ('claim_team_link_days', '7', 'Claim a business: days a link works after a person checked the business', 'sourcing', false);

-- the website is the one the shop was first listed with. Open maps can be edited by anyone, and whoever puts another website there
-- also controls what it shows (an address, our old phone number), so a website that changed never proves anything by itself again
-- and nobody there is invited: a person looks. The day it changed does not matter.
alter table app.source_business add column site_first boolean not null default true;
create function app.source_site_moved() returns trigger language plpgsql set search_path = app, pg_temp as $$ begin if app.biz_claim_moved(old.website, new.website) then new.site_first := false; end if; return new; end $$;

-- ---------------------------------------------------------------- 1. Ajar's side of the kit's claim
-- the address of which the reader is sure that the business wrote it on its website itself, no visitor (kit supply/site-read mailboxes)
alter table app.source_claim_mail add column page_sure text;
create type app.biz_claim_biz as (id uuid, name text, slug text, place text, website text, site_ok boolean, site_moved boolean, site_own boolean, published_email text, published_url text, published_sure boolean, state text);
create function app.biz_claim_biz(p_id uuid) returns app.biz_claim_biz language sql stable security definer set search_path = app, pg_temp as $$
  select row(b.id, b.name, b.slug, pl.name, case when b.website ~* '^https?://' then b.website when b.website is not null then 'https://' || b.website end,
      coalesce(b.site_state = 'ok' and b.site_read_at is not null, false), not b.site_first,
      app.biz_claim_host(b.website) is not null and not exists (select 1 from app.source_business o where app.biz_claim_host(o.website) = app.biz_claim_host(b.website) and o.id <> b.id),   -- a hidden or removed one counts too: its owner still has the domain
      lower(m.page_email), m.found_url, m.page_sure = lower(m.page_email), case when b.claimed_at is not null then 'claimed' when b.opted_out_at is not null or not b.listed then 'gone' else 'open' end)::app.biz_claim_biz
    from app.source_business b join app.place pl on pl.id = b.place_id left join app.source_claim_mail m on m.business_id = b.id where b.id = p_id $$;
create function app.biz_claim_id(p_slug text) returns uuid language sql stable security definer set search_path = app, pg_temp as $$ select id from app.source_business where slug = p_slug $$;
create function app.biz_claim_opt(p_key text) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select value #>> '{}' from app.setting where key = case p_key when 'days' then 'claim_remind_days' else 'claim_' || p_key end $$;
create function app.biz_claim_prefill(p_business uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select jsonb_build_object('business', name, 'phone', phone) from app.source_business where id = p_business $$;
-- a password counts only on a confirmed address: anybody can type an address and a password in the sign-up form
create function app.biz_claim_password(p_email text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select not exists (select 1 from app.account where email = p_email and password_hash is not null and email_verified_at is not null) $$;
create function app.biz_claim_quiet(p_email text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$ select exists (select 1 from app.email_suppression where address = p_email) $$;
create function app.biz_claim_todo(p_claim uuid, p_title text, p_text text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if p_title is null then update app.todo set done_at = now() where done_at is null and subject = 'shop-claim:' || p_claim;
  else
    insert into app.todo (title, detail, priority, source, kind, role, url, subject) values (left(p_title, 200), p_text, 2, 'request', 'shop_claim', 'support', '/staff/sourcing#claims', 'shop-claim:' || p_claim)
      on conflict (subject) where done_at is null do update set title = excluded.title, detail = excluded.detail, snoozed_until = null;
  end if;
  perform app.live_bump(array['sourcing']);
end $$;
-- our invitation: the only link that is not made by the kit any more. It opens the page only while its address is still a
-- proof (the kit asks again)
create function app.biz_claim_old_link(p_token text, p_use boolean) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business; m app.source_claim_mail; v_mail text;
begin
  select * into b from app.source_business where claim_token_hash = app.token_hash(p_token) and claim_token_expires_at > now() and opted_out_at is null and claimed_at is null;
  if b.id is null then return null; end if;
  select * into m from app.source_claim_mail where business_id = b.id;
  v_mail := lower(coalesce(m.to_email, b.email));
  if v_mail is null then return null; end if;
  if p_use then update app.source_business set claim_token_hash = null, claim_token_expires_at = null where id = b.id; end if;
  return jsonb_build_object('business_id', b.id, 'email', v_mail, 'proof', 'invite');
end $$;

-- the shop goes to whoever holds that inbox: a member with the address, or else the account Ajar prepared
create function app.source_give(p_business uuid, p_email text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business; v_member uuid; v_drafts integer;
begin
  select * into b from app.source_business where id = p_business and claimed_at is null for update;
  if b.id is null then raise exception 'This shop already has an owner on Ajar.' using errcode = 'P0001'; end if;
  select a.id into v_member from app.account a where a.email = p_email and a.id <> b.account_id;
  if v_member is not null then
    perform app.account_hand_over(v_member);
    update app.item_ask set lister_id = v_member where lister_id = b.account_id and item_id in (select id from app.source_item where business_id = b.id);
    update app.source_business set account_id = v_member where id = b.id returning * into b;
  end if;
  -- the link works once: later visits sign in the normal way
  update app.source_business set claimed_at = now(), claim_token_hash = null, claim_token_expires_at = null where id = b.id;
  update app.account set email = case when app.is_placeholder_email(email) then p_email else email end, email_verified_at = coalesce(email_verified_at, now()) where id = b.account_id;
  v_drafts := app.source_drafts(b.id);
  update app.item_ask set due_at = greatest(due_at, app.waking_add(now(), coalesce(app.setting_int('chase_wait_minutes'), 60))) where lister_id = b.account_id and status = 'waiting' and item_id is not null;
  insert into app.account_update (account_id, code, title, body, url) values (b.account_id, 'business_claimed', 'Your free business account is ready',
    'Requests for your items show on your leads page. We email you each time one comes in.' || case when v_drafts > 0 then ' ' || v_drafts || case when v_drafts = 1 then ' item' else ' items' end || ' from your website wait as drafts in My listings: add photos and publish.' else '' end, '/account/leads');
  perform app.act('account', b.name || ' claimed its free business account', '/staff/sourcing', 'claimed', 'source_business', b.id::text);
  return jsonb_build_object('account_id', b.account_id, 'business', b.name, 'drafts', v_drafts);
end $$;
-- the site before this release still calls it while the new one starts; the new one never does (removed with the next release)
create or replace function app.source_claim(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business; o jsonb := app.biz_claim_old_link(p ->> 'token', false);
begin
  if o is not null and (app.biz_claim_doubt((o ->> 'business_id')::uuid, o ->> 'email')
      or not exists (select 1 from app.source_business x where x.id = (o ->> 'business_id')::uuid and x.site_first)) then raise exception 'Our team checks this page first. Write to us and we help you.' using errcode = 'P0001'; end if;
  select * into b from app.source_business where claim_token_hash = app.token_hash(p ->> 'token') and claim_token_expires_at > now() and opted_out_at is null and claimed_at is null;
  if b.id is null then raise exception 'This link has expired. Sign in, or write to us and we will send a new one.' using errcode = 'P0001'; end if;
  return app.source_give(b.id, coalesce((select m.to_email from app.source_claim_mail m where m.business_id = b.id), b.email));
end $$;

create function app.biz_claim_attach(p_claim uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim; b app.source_business; a app.account; d jsonb; v_before jsonb; r jsonb; v_name text; v_phone text;
begin
  select * into c from app.biz_claim where id = p_claim; d := c.details;
  select * into b from app.source_business where id = c.business_id for update;
  select * into a from app.account where email = c.email and id <> b.account_id;
  if a.suspended_at is not null then raise exception 'The account with this email is closed. Write to us.' using errcode = 'P0001'; end if;
  v_before := jsonb_build_object('name', b.name, 'phone', b.phone, 'photos_off', b.photos_off, 'old', a.email_verified_at is not null, 'member', case when a.email_verified_at is not null then jsonb_build_object('lister_status', a.lister_status, 'lister_type', a.lister_type, 'bio', a.bio, 'lister_answers', a.lister_answers) end);
  v_name := left(d ->> 'business', 80); v_phone := regexp_replace(d ->> 'phone', '[^0-9]', '', 'g');
  update app.source_business set name = d ->> 'business', phone = nullif(d ->> 'phone', '') where id = b.id;
  r := app.source_give(b.id, c.email);
  update app.account set password_hash = coalesce(password_hash, c.password_hash), name = case when v_before -> 'member' = 'null'::jsonb then v_name else name end, bio = coalesce(bio, nullif(d ->> 'about', '')),
      lister_answers = case when coalesce(btrim(lister_answers ->> 'business_name'), '') = '' then coalesce(lister_answers, '{}'::jsonb) || jsonb_build_object('business_name', d ->> 'business') else lister_answers end, place_id = coalesce(place_id, b.place_id),
      phone = coalesce(phone, case when length(v_phone) = 10 and app.is_e164('+1' || v_phone) then '+1' || v_phone end),
      lister_status = case when lister_status in ('none', 'pending') then 'approved' else lister_status end, lister_type = coalesce(lister_type, 'business'), lister_decided_at = coalesce(lister_decided_at, now()) where id = (r ->> 'account_id')::uuid;
  return r || jsonb_build_object('before', v_before);
end $$;

-- the account that keeps what a wrong claim leaves for a person to decide: rentals, sales and tips, with their money. Suspended, so
-- nothing in it is ever paid out by itself; it has no inbox and no password.
create function app.source_keeper() returns uuid language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid;
begin
  insert into app.account (email, name, lister_status, lister_type, marketing_email, lister_decided_at, suspended_at, suspended_reason) values ('keeper' || '@sourced.ajar.rent', 'Ajar support', 'approved', 'business', false, now(), now(), 'Keeps the rentals of undone shop claims until a person decides')
    on conflict (email) do nothing;
  select id into v from app.account where email = 'keeper' || '@sourced.ajar.rent';
  return v;
end $$;

-- the page goes back to an account of Ajar's own, and what was entered since is off the site. A wrong claim (p_wrong) also closes
-- that account, holds its money and takes the renters' requests away from it. With p_wrong false the owner is deleting the account.
create function app.biz_claim_detach(p_claim uuid, p_wrong boolean) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim; b app.source_business; l app.listing; v_mail text; v_new uuid; v_keep uuid; v_list uuid[]; v_member jsonb; v_old boolean; v_until timestamptz; n_req integer := 0; n_paid integer := 0; n_ans integer := 0; n_bank integer := 0; n_owed integer := 0; n_owed2 integer; v_owed bigint := 0; v_owed2 bigint; n_held integer := 0; n_sent integer := 0;
begin
  select * into c from app.biz_claim where id = p_claim;
  select * into b from app.source_business where id = c.business_id for update;
  if c.status = 'done' and b.account_id is distinct from c.account_id then raise exception 'This page is with another account now.' using errcode = 'P0001'; end if;
  v_member := nullif(c.before -> 'member', 'null'::jsonb); v_old := coalesce((c.before ->> 'old')::boolean, false); v_until := coalesce(c.ended_at, now());
  -- 1. what is for rent: the drafts of the website and everything added since
  v_list := array(select x.id from app.listing x where x.account_id = c.account_id and (not v_old or x.created_at >= c.done_at or x.id in (select listing_id from app.source_item where business_id = b.id)));
  if c.status = 'done' then
    delete from app.account_session where account_id = c.account_id;
    delete from app.account_token where account_id = c.account_id and used_at is null;
    update app.source_item set listing_id = null where business_id = b.id and listing_id is not null;
    for l in update app.listing set status = 'archived', pickup_address = null, pickup_postal = null, pickup_lat = null, pickup_lng = null where id = any (v_list) and status <> 'archived' returning * loop
      if l.slug is not null then perform app.listing_touch_public(l); end if;
    end loop;
    update app.rent_request set status = 'cancelled', cancelled_at = now(), cancelled_by = 'staff', cancel_reason = case when p_wrong then 'The shop was not run by this person' else 'The shop left Ajar' end where listing_id = any (v_list) and status in ('new', 'needs_info', 'offered', 'accepted') and paid_at is null;
    get diagnostics n_req = row_count;
  end if;
  -- 2. the shop, with the requests of its items, goes to an account nobody can sign in to. An answer of the wrong person is no answer.
  select count(*) into n_ans from app.item_ask where item_id in (select id from app.source_item where business_id = b.id) and status in ('answered', 'declined') and answered_at between c.done_at and v_until;
  if c.status = 'done' then
    v_mail := 'b-' || substr(md5(b.source || b.source_ref), 1, 16) || '@sourced.ajar.rent';
    select id into v_new from app.account where email = v_mail and id <> c.account_id;
    if v_new is null then
      insert into app.account (email, name, place_id, lister_status, lister_type, marketing_email, lister_decided_at) values (v_mail, left(c.before ->> 'name', 80), b.place_id, 'approved', 'business', false, now()) returning id into v_new;
    end if;
    update app.item_ask set lister_id = v_new, note = case when answered_at >= c.done_at then null else note end, offer_cents = case when answered_at >= c.done_at then null else offer_cents end, offer_start = case when answered_at >= c.done_at then null else offer_start end, offer_end = case when answered_at >= c.done_at then null else offer_end end,
        status = case when status = 'talking' then 'waiting' else status end where lister_id = c.account_id and item_id in (select id from app.source_item where business_id = b.id);
    update app.source_business set account_id = v_new, claimed_at = null, claim_token_hash = null, claim_token_expires_at = null, name = c.before ->> 'name', phone = c.before ->> 'phone', photos_off = coalesce((c.before ->> 'photos_off')::boolean, false) where id = b.id;
  end if;
  perform app.act('account', case when p_wrong then 'The claim of ' || (c.before ->> 'name') || ' was undone' else (c.before ->> 'name') || ' left: the account was deleted' end, '/staff/sourcing', 'unclaimed', 'source_business', b.id::text);
  perform app.live_bump(array['sourcing', 'listings', 'leads', 'requests']);
  if not p_wrong then return jsonb_build_object('listings', cardinality(v_list), 'requests', n_req); end if;   -- the rest of the account goes with app.account_erase

  -- 3. the money of these rentals: nothing goes to that person, also not later when the account is opened again
  v_keep := app.source_keeper();
  select count(*) into n_paid from app.rent_request where listing_id = any (v_list) and status in ('accepted', 'confirmed', 'active', 'returned', 'disputed') and paid_at is not null;
  select count(*), coalesce(sum(lister_earnings_cents), 0) into n_owed, v_owed from app.rent_request where listing_id = any (v_list) and lister_id = c.account_id and status in ('closed', 'cancelled') and payment_id is not null and payout_id is null and lister_earnings_cents > 0;
  select count(*), coalesce(sum(lister_earnings_cents), 0) into n_owed2, v_owed2 from app.sale_order where listing_id = any (v_list) and lister_id = c.account_id and status in ('paid', 'handed_over', 'return_asked', 'closed') and payout_id is null and lister_earnings_cents > 0;
  n_owed := n_owed + n_owed2; v_owed := v_owed + v_owed2;
  select count(*), coalesce(sum(t.cents), 0) into n_owed2, v_owed2 from app.tip t join app.rent_request q on q.id = t.request_id where q.listing_id = any (v_list) and t.lister_id = c.account_id and t.status = 'paid' and t.payout_id is null;
  n_owed := n_owed + n_owed2; v_owed := v_owed + v_owed2;
  update app.payout set status = 'held', hold_reason = 'The claim of the shop was undone', bank_id = null, updated_at = now() where party_id = c.account_id and created_at >= c.done_at and transfer_id is null and status in ('pending', 'failed');
  get diagnostics n_held = row_count;
  select count(*) into n_sent from app.payout where party_id = c.account_id and created_at >= c.done_at and status in ('sending', 'sent');
  update app.payout set approved_by = null, approved_at = null, bank_id = null, updated_at = now() where bank_id in (select id from app.payout_bank where party_id = c.account_id and is_current and created_at >= c.done_at) and status in ('pending', 'failed') and transfer_id is null;
  update app.payout_bank set is_current = false where party_id = c.account_id and is_current and created_at >= c.done_at;
  get diagnostics n_bank = row_count;
  -- the renters and what they wrote are no longer theirs to see
  update app.tip t set lister_id = v_keep from app.rent_request q where q.id = t.request_id and q.listing_id = any (v_list) and t.lister_id = c.account_id;
  update app.sale_order set lister_id = v_keep where listing_id = any (v_list) and lister_id = c.account_id;
  update app.rent_request set lister_id = v_keep, answer_token_hash = null where listing_id = any (v_list) and lister_id = c.account_id;
  -- 4. the person: a member from before keeps what the account was, an account made by the claim is emptied, and both are closed
  if c.status = 'done' then
    if v_old then
      update app.account set lister_status = v_member ->> 'lister_status', lister_type = v_member ->> 'lister_type', bio = v_member ->> 'bio', lister_answers = coalesce(nullif(v_member -> 'lister_answers', 'null'::jsonb), '{}'::jsonb) where id = c.account_id;
      delete from app.account_update where account_id = c.account_id and created_at >= c.done_at;
    else
      update app.account set email_verified_at = null, last_sign_in_at = coalesce(last_sign_in_at, now()) where id = c.account_id;
      perform app.account_hand_over(c.account_id);
      update app.account set name = coalesce(nullif(btrim(c.name), ''), 'Member') where id = c.account_id;
      delete from app.shop where account_id = c.account_id;
      delete from app.closed_day where account_id = c.account_id;
      delete from app.account_update where account_id = c.account_id;
    end if;
    perform app.account_suspend(c.account_id, 'The claim of a shop was undone', true);
  end if;
  if n_req + n_paid + n_ans + n_owed + n_held + n_sent > 0 then
    insert into app.todo (title, detail, priority, source, kind, role, url, subject) values (left('A wrong claim of ' || (c.before ->> 'name') || ' was undone: tell the renters', 200),
      n_ans || ' answers to renters came from the wrong person, ' || n_req || ' open requests on its listings were cancelled, ' || n_paid || ' paid rentals need a decision. Money: ' || n_owed || ' closed and not paid out ($' || trim(to_char(v_owed / 100.0, 'FM999999990.00')) || '), ' || n_held || ' payouts on hold, ' || n_sent || ' sent already. The rentals are with the account Ajar support now, and that person''s account is suspended.',
      1, 'request', 'shop_claim', 'support', '/staff/sourcing#claims', 'shop-claim-undone:' || c.id) on conflict (subject) where done_at is null do nothing;
  end if;
  return jsonb_build_object('listings', cardinality(v_list), 'requests', n_req, 'paid', n_paid, 'answers', n_ans, 'banks', n_bank, 'owed', n_owed, 'owed_cents', v_owed, 'held', n_held, 'sent', n_sent);
end $$;

-- ---------------------------------------------------------------- 2. the kit's rules
-- A business takes over its own page (kit claim, REQ-112): proof first, then its details, a password, the terms, and the
-- account is open. Apply after platform. Placeholders: app.source_business the brand's table of businesses, America/Toronto.
-- The rules live here, once: who proves what, one-time links kept as hashes, the steps, the reminders, the undo.
-- The brand writes BEFORE this file, over its own tables, after `set local check_function_bodies = off;` (tests/fixtures/claim-brand.sql is a
-- whole example):
--   create type app.biz_claim_biz as (id uuid, name text, slug text, place text, website text, site_ok boolean, site_moved boolean,
--     site_own boolean, published_email text, published_url text, published_sure boolean, state text)
--       site_ok: we read this website ourselves;
--       site_moved: it is not the website we first listed the business with (app.biz_claim_moved on every change, also years ago), or
--       we cannot tell. Open map data can be edited by anyone, and whoever changed it also controls what the new site shows, so
--       nothing on that site is a proof: a person looks;
--       site_own: no other business has the same website, listed or not; published_*: the address the website shows, and the page it
--       stands on. Read for this business alone: never one found for another business on the same host;
--       published_sure: the reader is sure that the business wrote it there itself, and no visitor did (supply/site-read mailboxes). Keep
--       the address it was sure of, not a yes or no, so that another address never inherits it;
--       state: open (anyone may claim it), claimed, or gone (removed, hidden, not ours to give)
--   app.biz_claim_biz(p_id uuid) returns app.biz_claim_biz        app.biz_claim_id(p_slug text) returns uuid
--   app.biz_claim_opt(p_key text) returns text       settings: on (true or false), days ('2,5,10'), end_days (30), link_days (2), team_link_days (7)
--   app.biz_claim_prefill(p_business uuid) returns jsonb      {business, phone, about} as we know them
--   app.biz_claim_password(p_email text) returns boolean      true: this address has no password yet and the brand uses them
--   app.biz_claim_quiet(p_email text) returns boolean         true: it asked for no email, or its address does not work: no reminder
--   app.biz_claim_todo(p_claim uuid, p_title text, p_text text) returns void    the one open To do of a claim; a null title closes it
--   app.biz_claim_old_link(p_token text, p_use boolean) returns jsonb   {business_id, email, proof} of the brand's own invitation
--       links, or null; p_use: the link is used up now
--   app.biz_claim_attach(p_claim uuid) returns jsonb      gives the business to the account of the claim's address and returns
--       {account_id, before, ...}: `before` is all that biz_claim_detach needs to put back
--   app.biz_claim_detach(p_claim uuid, p_wrong boolean) returns jsonb      takes it back, with everything entered since; returns what
--       was cleaned. p_wrong false: the owner deletes the account, the page is free as it was before. p_wrong true: the claim was
--       wrong: also stop the money and the access of that account, and tell staff who was misled. A wrong claim whose account is
--       deleted (status ended) has given its page back already: only that second part is left
-- The brand calls app.biz_claim_close(business, why) when a page is removed, and app.biz_claim_forget(account, email) when a person
-- deletes the account.
-- The server role may call it, as with every kit template; a browser role never. A brand with one gateway revokes more.

create function app.biz_claim_hash(p text) returns text language sql immutable set search_path = app, pg_temp as $$ select encode(sha256(convert_to(coalesce(p, ''), 'UTF8')), 'hex') $$;
create table app.biz_claim_terms (
  version    integer primary key,
  body       text not null check (length(body) between 40 and 20000),
  sha256     text not null generated always as (app.biz_claim_hash(body)) stored,
  created_at timestamptz not null default now()
);
create table app.biz_claim (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references app.source_business (id) on delete cascade,
  email         text not null check (email = lower(email) and length(email) <= 200),
  name          text check (length(name) <= 80),
  via           text not null check (via in ('page', 'invite', 'team')),
  -- sent: a link is on its way; check: a person looks at it; proven: the steps are open; done: the account is theirs
  status        text not null check (status in ('sent', 'check', 'proven', 'done', 'refused', 'ended', 'undone')),
  proof         text check (proof in ('site_email', 'site_domain', 'invite', 'call', 'document')),
  proof_by      uuid,
  proof_note    text check (length(proof_note) <= 500),
  proven_at     timestamptz,
  session_hash  text unique,
  session_until timestamptz,
  details       jsonb not null default '{}'::jsonb,
  details_at    timestamptz,
  password_hash text,
  terms_version integer references app.biz_claim_terms (version),
  terms_name    text check (length(terms_name) <= 80),
  terms_at      timestamptz,
  account_id    uuid,
  before        jsonb,
  remind_from   timestamptz not null default now(),
  reminders     integer not null default 0,
  last_mail_at  timestamptz,
  todo_at       timestamptz,
  why           text check (length(why) <= 500),
  handled_by    uuid,
  by_staff      boolean not null default false,   -- a person of the team refused or ended it
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  done_at       timestamptz,
  ended_at      timestamptz,
  check (status not in ('proven', 'done') or (proof is not null and proven_at is not null)),
  check (status <> 'done' or terms_at is not null)
);
-- one owner at a time, also when two people press at the same moment
create unique index biz_claim_one on app.biz_claim (business_id) where status in ('proven', 'done');
create unique index biz_claim_person on app.biz_claim (business_id, email) where status in ('sent', 'check', 'proven');
create index biz_claim_business on app.biz_claim (business_id, created_at desc);
create index biz_claim_new on app.biz_claim (created_at desc);
create index biz_claim_waiting on app.biz_claim (remind_from) where status in ('sent', 'proven');
create index biz_claim_terms_used on app.biz_claim (terms_version);
-- proof: confirms the address and opens the steps; resume: opens them again; key: sends a document for this claim, nothing else
create table app.biz_claim_link (
  token_hash text primary key,
  claim_id   uuid not null references app.biz_claim (id) on delete cascade,
  kind       text not null check (kind in ('proof', 'resume', 'key')),
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index biz_claim_link_claim on app.biz_claim_link (claim_id);
-- the documents of a claim. Anybody who types the address of a claim gets a key for it, so a key replaces only what came with that
-- same key, and staff see all of them
create table app.biz_claim_file (
  id         uuid primary key default gen_random_uuid(),
  claim_id   uuid not null references app.biz_claim (id) on delete cascade,
  key_hash   text not null,
  file       jsonb not null,
  created_at timestamptz not null default now(),
  unique (claim_id, key_hash)
);
alter table app.biz_claim enable row level security;
alter table app.biz_claim_link enable row level security;
alter table app.biz_claim_file enable row level security;
alter table app.biz_claim_terms enable row level security;
revoke all on app.biz_claim, app.biz_claim_link, app.biz_claim_file, app.biz_claim_terms from public, anon, authenticated;

-- ------------------------------------------------------------------ the proof rules
-- the host of a website, or null when a browser could read the address in another way than we do: a name or password before an @,
-- a backslash, a space, a percent sign, a number instead of a name. The one reader of hosts: never write a second one.
create function app.biz_claim_host(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select regexp_replace(substring(substring(lower(btrim(p)) from '^(?:https?://)?([^/?#]*)') from '^((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?)\.?(?::[0-9]{1,5})?$'), '^www\.(?=.*\.)', '')
   where btrim(p) ~ '^[!-~]+$' and position(chr(92) in p) = 0 $$;
-- what comes after the host, without the last slash: empty for a website that is a whole domain
create function app.biz_claim_path(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select coalesce(regexp_replace(regexp_replace(btrim(p), '^(?:[a-zA-Z]+://)?[^/?#]*', ''), '/$', ''), '') $$;
-- does this page belong to that website? A website that is one page of somebody else's (a shop at a booking service) is only that page
-- and what is below it: the rest of the host is about others. A front page by its file name counts as its folder.
create function app.biz_claim_within(p_page text, p_site text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select coalesce(app.biz_claim_host(p_page) = app.biz_claim_host(p_site) and case when app.biz_claim_path(p_site) ~ '[?#]' then app.biz_claim_path(p_page) = app.biz_claim_path(p_site)
    else starts_with(regexp_replace(app.biz_claim_path(p_page), '[?#].*$', '') || '/', regexp_replace(app.biz_claim_path(p_site), '/(index|default|home)\.[a-z]{2,5}$', '', 'i') || '/') end, false) $$;
-- another website than before: another host, another page of one, or one we cannot read. A brand keeps this for good.
create function app.biz_claim_moved(p_old text, p_new text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select p_old is distinct from p_new and (app.biz_claim_host(p_new) is null or app.biz_claim_host(p_new) is distinct from app.biz_claim_host(p_old)
    or app.biz_claim_path(p_new) not in ('', app.biz_claim_path(p_old))) $$;
-- mail and internet providers, hosts where anyone can have a page, schools, and name endings such as co.uk: an address there says
-- nothing about one business
create function app.biz_claim_shared(p_host text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select p_host ~ '^(.*\.)?(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|protonmail|proton|bell|sympatico|rogers|shaw|telus|telusplanet|cogeco|videotron|eastlink|sasktel|mts|mymts|xplornet|xplore|tbaytel|vianet|persona|nfld|nl\.rogers|pei\.sympatico|ns\.sympatico|globetrotter|oricom|northwestel|bellnet|bellaliant|execulink|ontera|sogetel|cgocable|kos|nexicom|wightman|hurontel|bmts|tnt21|gbtel|muskoka|citywest|uniserve|island)(\.net)?\.(com|ca|net|org|qc\.ca|on\.ca)$'   -- the same list as MAIL_PROVIDERS in supply/site-read.ts (a test compares them)
   or p_host ~ '^((.*\.)?(yahoo|ymail|rocketmail|hotmail|outlook|live|msn|windowslive|aol|gmx|yandex|googlemail|gmail|google|zoho|proton|protonmail|bigpond|craigslist|facebook|airbnb|booking|tripadvisor|yelp|ebay|etsy|amazon|kijiji|wix|webnode|jimdo|strikingly|eventbrite)\.([a-z]{2,4}|com?\.[a-z]{2})|(com?|net|org|gov|gouv|edu|ac|sch|ltd|plc|me|or|ne|go|gc|id|asn|nom|biz|info|web)\.[a-z]{2}|(ab|bc|mb|nb|nf|nl|ns|nt|nu|on|pe|qc|sk|yk)\.ca|(.*\.)?(edu|ac)(\.[a-z]{2})?)$'
   or exists (select 1 from unnest(array['orange.fr', 'web.de', 't-online.de', 'libero.it', 'virgilio.it', 'tiscali.it', 'tiscali.co.uk', 'virginmedia.com', 'virgin.net', 'terra.com.br', 'uol.com.br', 'aim.com', 'passport.com', 'fastmail.com', 'fastmail.fm', 'hey.com', 'icloud.com', 'me.com', 'mac.com', 'mail.com', 'email.com', 'usa.com', 'inbox.com', 'hushmail.com', 'lycos.com', 'tutanota.com', 'tuta.io', 'tuta.com', 'pm.me', 'mail.ru', 'bk.ru', 'list.ru', 'inbox.ru', 'rambler.ru', 'qq.com', 'foxmail.com', '163.com', '126.com', 'yeah.net', 'sina.com', 'sohu.com', 'naver.com', 'daum.net', 'hanmail.net', 'rediffmail.com', 'seznam.cz', 'wp.pl', 'o2.pl', 'onet.pl', 'interia.pl', 'free.fr', 'laposte.net', 'sfr.fr', 'wanadoo.fr', 'neuf.fr', 'bbox.fr', 'freenet.de', 'arcor.de', 'btinternet.com', 'sky.com', 'talktalk.net', 'ntlworld.com', 'optusnet.com.au', 'xtra.co.nz',
    'rogers.com', 'bell.net', 'bellnet.ca', 'sympatico.ca', 'shaw.ca', 'telus.net', 'telusplanet.net', 'cogeco.ca', 'cogeco.net', 'videotron.ca', 'videotron.qc.ca', 'eastlink.ca', 'ns.sympatico.ca', 'accesswave.ca', 'bellaliant.net', 'aliant.net', 'sasktel.net', 'mts.net', 'mymts.net', 'teksavvy.com', 'primus.ca', 'distributel.net', 'execulink.com', 'nexicom.net', 'xplornet.com', 'xplornet.ca', 'tbaytel.net', 'ontera.net', 'vianet.ca', 'persona.ca', 'look.ca', 'magma.ca', 'golden.net', 'hurontel.on.ca', 'wightman.ca', 'kos.net', 'cyberbeach.net', 'northwestel.net', 'nwtel.ca', 'novuscom.net', 'uniserve.com', 'start.ca', 'ebox.net', 'b2b2c.ca', 'sogetel.net', 'telwest.net', 'oricom.ca', 'globetrotter.net', 'cgocable.ca', 'cablerocket.com', 'netscape.net', 'comcast.net', 'xfinity.com', 'att.net', 'sbcglobal.net', 'bellsouth.net', 'verizon.net', 'cox.net', 'charter.net', 'spectrum.net', 'roadrunner.com', 'twc.com', 'earthlink.net', 'optonline.net', 'frontier.com', 'frontiernet.net', 'windstream.net', 'centurylink.net', 'centurytel.net', 'juno.com', 'netzero.net',
    'fb.com', 'fb.me', 'instagram.com', 'threads.net', 'tiktok.com', 'x.com', 'twitter.com', 'linkedin.com', 'youtube.com', 'pinterest.com', 'goo.gl', 'bit.ly', 'business.site', 'g.page', 'share.google', 'withgoogle.com', 'yellowpages.ca', 'yellowpages.com', 'yp.ca', 'pagesjaunes.ca', '411.ca', 'n49.com', 'vrbo.com', 'linktr.ee', 'beacons.ai', 'wixsite.com', 'editorx.io', 'wixstudio.io', 'wixstudio.com', 'wordpress.com', 'wpcomstaging.com', 'wpengine.com', 'squarespace.com', 'square.site', 'squareup.com', 'weebly.com', 'myshopify.com', 'shopify.com', 'bigcartel.com', 'mybigcommerce.com', 'godaddysites.com', 'webflow.io', 'framer.website', 'framer.app', 'framer.ai', 'jimdosite.com', 'jimdofree.com', 'blogspot.com', 'blogger.com', 'tumblr.com', 'medium.com', 'substack.com', 'notion.site', 'github.io', 'gitlab.io', 'netlify.app', 'netlify.com', 'vercel.app', 'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com', 'appspot.com', 'herokuapp.com', 'azurewebsites.net', 'cloudfront.net', 'amazonaws.com', 'onrender.com', 'fly.dev', 'replit.app', 'lovable.app', 'glitch.me', 'site123.me', 'ueniweb.com', 'carrd.co', 'mailchimpsites.com', 'hubspotpagebuilder.com', 'hs-sites.com', 'websitebuilder.com', 'web.com', 'webs.com', 'angelfire.com', 'tripod.com', 'geocities.ws', 'duckdns.org', 'canva.site', 'mystrikingly.com', 'homestead.com', 'yolasite.com', 'ucraft.net', 'durable.co', 'booqable.com', 'booqableshop.com', 'fareharbor.com', 'checkfront.com', 'peek.com', 'resdiary.com', 'lodgify.com', 'hostaway.com', 'guesty.com', 'ownerrez.com', 'hipcamp.com']) x
    where p_host = x or p_host like '%.' || x) $$;
-- an address at exactly the website's own domain
create function app.biz_claim_at_home(p_site text, p_email text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select coalesce(app.biz_claim_path(p_site) = '' and not app.biz_claim_shared(app.biz_claim_host(p_site)) and split_part(p_email, '@', 2) = app.biz_claim_host(p_site), false) $$;
-- site_email: the very address its own website shows. Visitors write on websites too (a guest book, comments), so it counts only when
-- they cannot have such an address (the website's own domain) or the reader is sure that it is the owner's.
-- site_domain: an address at exactly the website's own domain, when the website is that whole domain and not a page on it. A name that only looks like it, a part of it or a longer one is no proof. Empty: a
-- person has to look.
create function app.biz_claim_proof(b app.biz_claim_biz, p_email text) returns text language sql immutable set search_path = app, pg_temp as $$
  select case
    when not coalesce(b.site_ok, false) or coalesce(b.site_moved, true) or app.biz_claim_host(b.website) is null then null
    when p_email = lower(b.published_email) and app.biz_claim_within(b.published_url, b.website) and (coalesce(b.published_sure, false) or app.biz_claim_at_home(b.website, p_email)) then 'site_email'
    when coalesce(b.site_own, false) and app.biz_claim_at_home(b.website, p_email) then 'site_domain' end $$;
-- no proof counts by itself here any more: a claim of this page was undone once, or in the last 30 days a person of the team
-- stopped this address, or stopped another one that had such a proof
create function app.biz_claim_doubt(p_business uuid, p_email text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.biz_claim c where c.business_id = p_business and (c.status = 'undone'
    or (c.by_staff and c.ended_at > now() - interval '30 days' and (c.email = p_email or c.proof in ('site_email', 'site_domain', 'invite'))))) $$;
create function app.biz_claim_auto(p_business uuid, p_email text) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select case when not app.biz_claim_doubt(p_business, p_email) then app.biz_claim_proof(app.biz_claim_biz(p_business), p_email) end $$;
create function app.biz_claim_mail_ok(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select case when length(p) <= 200 and p ~ '^[!-~]+$' and p ~* '^[a-z0-9._%+''-]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]([a-z0-9-]*[a-z0-9])$' then lower(p) end $$;
create function app.biz_claim_mask(p text) returns text language sql immutable set search_path = app, pg_temp as $$ select left(p, 1) || '***@' || split_part(p, '@', 2) $$;

-- ------------------------------------------------------------------ links
create function app.biz_claim_token() returns text language sql volatile set search_path = app, pg_temp as $$ select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') $$;
create function app.biz_claim_link_new(p_claim uuid, p_kind text, p_for interval) returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare v text := app.biz_claim_token();
begin insert into app.biz_claim_link (token_hash, claim_id, kind, expires_at) values (app.biz_claim_hash(v), p_claim, p_kind, now() + p_for); return v; end $$;
-- the email the brand sends for a claim: its link and the words' facts
create function app.biz_claim_send(p_claim uuid, p_mail text, p_for interval) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim; b app.biz_claim_biz;
begin
  update app.biz_claim set last_mail_at = now(), updated_at = now() where id = p_claim returning * into c;
  b := app.biz_claim_biz(c.business_id);
  return jsonb_build_object('mail', p_mail, 'claim_id', c.id, 'email', c.email,
    -- the name typed in the form is a stranger's word until the person behind the inbox has written it on the steps
    'name', case when c.details_at is not null then c.name end, 'business', b.name, 'slug', b.slug, 'place', b.place, 'proven', c.status = 'proven',
    'token', app.biz_claim_link_new(c.id, case when c.status = 'proven' then 'resume' else 'proof' end, p_for));
end $$;
-- a link that works now, for the brand's other choices on the same page (take my page off, take my photos off)
create function app.biz_claim_link_of(p_token text) returns table (business_id uuid, email text) language sql stable security definer set search_path = app, pg_temp as $$
  select c.business_id, c.email from app.biz_claim_link l join app.biz_claim c on c.id = l.claim_id
   where l.token_hash = app.biz_claim_hash(p_token) and l.kind in ('proof', 'resume') and l.used_at is null and l.expires_at > now() and c.status in ('sent', 'check', 'proven') $$;
create function app.biz_claim_days() returns integer[] language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(array_agg(x::integer order by x::integer), array[2, 5, 10]) from regexp_split_to_table(coalesce(app.biz_claim_opt('days'), ''), '[^0-9]+') x where x ~ '^[0-9]{1,2}$' and x::integer > 0 $$;
create function app.biz_claim_num(p_key text, p_else integer) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select greatest(1, coalesce(nullif(substring(app.biz_claim_opt(p_key) from '^[0-9]{1,3}$'), '')::integer, p_else)) $$;
create function app.biz_claim_lock(p_business uuid) returns void language sql volatile set search_path = app, pg_temp as $$ select pg_advisory_xact_lock(hashtextextended('biz_claim:' || p_business, 0)) $$;

-- a person of the team looks: why no link went out, and where a phone number can be trusted
create function app.biz_claim_ask_team(p_claim uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim; b app.biz_claim_biz;
begin
  select * into c from app.biz_claim where id = p_claim; b := app.biz_claim_biz(c.business_id);
  perform app.biz_claim_todo(c.id, 'Check a claim: ' || b.name, c.email || ' says this is their business. ' || case
    when exists (select 1 from app.biz_claim x where x.business_id = c.business_id and x.status = 'undone') then 'An earlier claim of this page was undone.'
    when app.biz_claim_doubt(c.business_id, c.email) then 'Our team stopped a claim of this page in the last 30 days.'
    when b.site_moved then 'The website changed after we listed the business, or we cannot tell.'
    when c.email = lower(b.published_email) then 'The address stands on the website, but a visitor may have written it there: ask the business if it is theirs.' else 'The address is no proof by itself.' end || ' ' || case
    when b.site_moved then 'Do not use the phone number on that website: take one from a business registry or another place this person cannot edit.' else 'Call the number on the business''s own website.' end || ' Or look at the document they send.');
end $$;
-- its links stop, and it waits for that person
create function app.biz_claim_hold(p_claim uuid, p_why text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.biz_claim set status = 'check', why = p_why, updated_at = now() where id = p_claim;
  update app.biz_claim_link set expires_at = now() where claim_id = p_claim and kind <> 'key' and used_at is null and expires_at > now();
end $$;

-- ------------------------------------------------------------------ 1. somebody says: this is my business
-- p = {slug, email, name, rate_key}. The answer is the same whatever we know: a key to send a document with. `send` is for the
-- server only: the email to queue, when the address itself is a proof.
create function app.biz_claim_start(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.biz_claim_biz; c app.biz_claim; v_email text := app.biz_claim_mail_ok(btrim(coalesce(p ->> 'email', ''))); v_name text := nullif(left(btrim(coalesce(p ->> 'name', '')), 80), ''); v_proof text; v_key text := app.biz_claim_token(); v_none jsonb;
begin
  if v_email is null then raise exception 'Write a working email address.' using errcode = 'P0001'; end if;
  if not app.rate_limit('biz-claim-from:' || coalesce(p ->> 'rate_key', 'none'), 8, interval '1 hour') then raise exception 'That is a lot of tries. Wait an hour, then try again.' using errcode = 'P0001'; end if;
  v_none := jsonb_build_object('key', v_key, 'send', null);
  b := app.biz_claim_biz(app.biz_claim_id(p ->> 'slug'));
  if b.id is null or b.state is distinct from 'open' or app.biz_claim_opt('on') is distinct from 'true' then return v_none; end if;
  perform app.biz_claim_lock(b.id);
  if not app.rate_limit('biz-claim-pair:' || b.id || ':' || v_email, 4, interval '1 day') or not app.rate_limit('biz-claim-to:' || v_email, 8, interval '1 day') then return v_none; end if;
  v_proof := app.biz_claim_auto(b.id, v_email);
  select * into c from app.biz_claim x where x.business_id = b.id and x.email = v_email order by x.status in ('sent', 'check', 'proven') desc, x.created_at desc limit 1 for update;
  -- a no from a person here, or "I did not ask for this" from that inbox, is not asked again for a while, whatever the proof
  if c.status = 'refused' and c.updated_at > now() - interval '30 days' or c.status = 'undone' and app.biz_claim_proof(b, v_email) is null and c.updated_at > now() - interval '30 days'
    or c.status = 'ended' and c.why = 'not asked' and c.ended_at > now() - interval '7 days' then return v_none; end if;
  if c.id is null or c.status not in ('sent', 'check', 'proven') then
    if (select count(*) from app.biz_claim where business_id = b.id and created_at > now() - interval '1 day') >= 40 then return v_none; end if;
    insert into app.biz_claim (business_id, email, name, via, status, proof) values (b.id, v_email, v_name, 'page', case when v_proof is null then 'check' else 'sent' end, v_proof) returning * into c;
  elsif c.status = 'check' and v_proof is not null and c.why is null then
    update app.biz_claim set status = 'sent', proof = v_proof, remind_from = now(), reminders = 0, updated_at = now() where id = c.id returning * into c;
    perform app.biz_claim_todo(c.id, null, null);
  elsif c.status = 'sent' and v_proof is null and c.proof not in ('call', 'document') then
    perform app.biz_claim_hold(c.id, null);   -- what proved it before does so no longer
    c.status := 'check';
  end if;
  insert into app.biz_claim_link (token_hash, claim_id, kind, expires_at) values (app.biz_claim_hash(v_key), c.id, 'key', now() + interval '14 days');
  if c.status = 'check' then
    perform app.biz_claim_ask_team(c.id);
    return v_none;
  end if;
  return jsonb_build_object('key', v_key, 'send', app.biz_claim_send(c.id, 'link', make_interval(days => app.biz_claim_num('link_days', 2))));
end $$;

-- a document for a person to look at. {ok: false}: the key is not one of ours, or the claim has ten already (full), and the server
-- stores nothing. `drop`: the file that this same key sent before.
create function app.biz_claim_key(p_key text) returns uuid language sql stable security definer set search_path = app, pg_temp as $$
  select c.id from app.biz_claim_link l join app.biz_claim c on c.id = l.claim_id where l.token_hash = app.biz_claim_hash(p_key) and l.kind = 'key' and l.expires_at > now() and c.status in ('sent', 'check') $$;
create function app.biz_claim_doc(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim; v_old text; v_key text := app.biz_claim_hash(p ->> 'key'); n integer;
begin
  select * into c from app.biz_claim where id = app.biz_claim_key(p ->> 'key') for update;
  if c.id is null or coalesce(p #>> '{doc,key}', '') = '' then return jsonb_build_object('ok', false); end if;
  select file ->> 'key' into v_old from app.biz_claim_file where claim_id = c.id and key_hash = v_key;
  select count(*) into n from app.biz_claim_file where claim_id = c.id and key_hash <> v_key;
  -- never the oldest one out: that could be the owner's
  if n >= 10 then return jsonb_build_object('ok', false, 'full', true); end if;
  insert into app.biz_claim_file (claim_id, key_hash, file) values (c.id, v_key, jsonb_strip_nulls(jsonb_build_object('key', p #>> '{doc,key}', 'type', p #>> '{doc,type}', 'bytes', p #> '{doc,bytes}')))
    on conflict (claim_id, key_hash) do update set file = excluded.file, created_at = now();
  update app.biz_claim set updated_at = now() where id = c.id;
  perform app.biz_claim_todo(c.id, 'Check a document for a claim: ' || (app.biz_claim_biz(c.business_id)).name, 'Someone who says they are ' || c.email || ' sent a document that should show this business is theirs.' || case when n > 0 then ' There are ' || n + 1 || ' now: look at each one. Anybody who knows the address can send one.' else '' end);
  return jsonb_build_object('ok', true, 'drop', v_old);
end $$;

-- ------------------------------------------------------------------ 2. the link
-- what its page shows. Nothing private: the business, and for a used link where a new one would go.
create function app.biz_claim_view(p_token text) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.biz_claim_link; c app.biz_claim; b app.biz_claim_biz; o jsonb;
begin
  select * into l from app.biz_claim_link where token_hash = app.biz_claim_hash(p_token) and kind in ('proof', 'resume');
  if l.token_hash is not null then
    select * into c from app.biz_claim where id = l.claim_id; b := app.biz_claim_biz(c.business_id);
    return jsonb_build_object('business', b.name, 'slug', b.slug, 'place', b.place, 'state', case
      when c.status = 'done' then 'done' when b.state is distinct from 'open' or c.status not in ('sent', 'check', 'proven') then 'ended'
      when l.used_at is null and l.expires_at > now() then 'open' when l.created_at > now() - interval '60 days' then 'again' else 'ended' end, 'started', c.status = 'proven', 'mail', app.biz_claim_mask(c.email));
  end if;
  o := app.biz_claim_old_link(p_token, false);
  if o is null then return null; end if;
  b := app.biz_claim_biz((o ->> 'business_id')::uuid);
  return jsonb_build_object('business', b.name, 'slug', b.slug, 'place', b.place, 'state', case when b.state = 'open' then 'open' else 'ended' end, 'started', false, 'mail', app.biz_claim_mask(o ->> 'email'));
end $$;

-- the button on that page: the link is used up, the address is proven, the steps open. p = {token, hours}. {session} is the
-- secret of the steps: the server keeps it in a cookie that scripts cannot read. {taken}: another person was first. {check}: a person
-- of the team looks first.
create function app.biz_claim_enter(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.biz_claim_link; c app.biz_claim; b app.biz_claim_biz; o jsonb; v_hash text := app.biz_claim_hash(p ->> 'token'); v_session text := app.biz_claim_token(); v_mail text; v_ended constant text := 'This link has ended or was already used. Ask for a new one.';
begin
  -- the business first, then the link: two people on two links wait for each other here
  perform app.biz_claim_lock(coalesce((select x.business_id from app.biz_claim_link y join app.biz_claim x on x.id = y.claim_id where y.token_hash = v_hash), (app.biz_claim_old_link(p ->> 'token', false) ->> 'business_id')::uuid, '00000000-0000-0000-0000-000000000000'));
  update app.biz_claim_link set used_at = now() where token_hash = v_hash and kind in ('proof', 'resume') and used_at is null and expires_at > now() returning * into l;
  if l.token_hash is null then
    if exists (select 1 from app.biz_claim_link where token_hash = v_hash) then raise exception '%', v_ended using errcode = 'P0001'; end if;
    o := app.biz_claim_old_link(p ->> 'token', false);
    if o is null then raise exception '%', v_ended using errcode = 'P0001'; end if;
    b := app.biz_claim_biz((o ->> 'business_id')::uuid);
    if b.state is distinct from 'open' then raise exception 'This page has an owner already, or it is off the site. Sign in, or write to us.' using errcode = 'P0001'; end if;
    perform app.biz_claim_old_link(p ->> 'token', true);
    v_mail := lower(o ->> 'email');
    select * into c from app.biz_claim x where x.business_id = b.id and x.email = v_mail and x.status in ('sent', 'check', 'proven') for update;
    if c.id is null then
      insert into app.biz_claim (business_id, email, via, status, proof) values (b.id, v_mail, case when o ->> 'proof' = 'invite' then 'invite' else 'team' end, 'sent', o ->> 'proof') returning * into c;
    end if;
    -- remembered, so the same email can send a new link later
    insert into app.biz_claim_link (token_hash, claim_id, kind, expires_at, used_at) values (v_hash, c.id, 'proof', now(), now());
  else
    select * into c from app.biz_claim where id = l.claim_id for update;
  end if;
  b := app.biz_claim_biz(c.business_id);
  if c.status not in ('sent', 'check', 'proven') or b.state is distinct from 'open' then raise exception 'This page has an owner already, or it is off the site. Sign in, or write to us.' using errcode = 'P0001'; end if;
  -- the proof has to hold now, not only when the link was sent: a website can change, and a person of the team can say no
  if c.status <> 'proven' and coalesce(c.proof, o ->> 'proof', '') not in ('call', 'document') and app.biz_claim_auto(b.id, c.email) is null then
    perform app.biz_claim_hold(c.id, null); perform app.biz_claim_ask_team(c.id);
    return jsonb_build_object('ok', false, 'check', true, 'business', b.name);
  end if;
  -- a page that was given back is free again
  update app.biz_claim set status = 'ended', ended_at = now(), why = 'the page was free again', updated_at = now() where business_id = c.business_id and status = 'done';
  if exists (select 1 from app.biz_claim x where x.business_id = c.business_id and x.status = 'proven' and x.id <> c.id) then
    perform app.biz_claim_hold(c.id, 'second');
    perform app.biz_claim_todo(c.id, 'Two people claim ' || b.name, c.email || ' opened its link while another person is on the steps. Find out who runs the business, then end the other claim.');
    return jsonb_build_object('ok', false, 'taken', true, 'business', b.name);
  end if;
  update app.biz_claim set status = 'proven', proof = coalesce(c.proof, o ->> 'proof'), proven_at = coalesce(proven_at, now()), session_hash = app.biz_claim_hash(v_session), session_until = now() + make_interval(hours => least(greatest(coalesce((p ->> 'hours')::integer, 336), 1), 720)),
    remind_from = case when c.status = 'proven' then remind_from else now() end, reminders = case when c.status = 'proven' then reminders else 0 end, updated_at = now() where id = c.id;
  perform app.biz_claim_todo(c.id, null, null);
  return jsonb_build_object('ok', true, 'session', v_session, 'business', b.name);
end $$;

-- a used or old link sends a new one, to the same address and to no other
create function app.biz_claim_again(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim;
begin
  if not app.rate_limit('biz-claim-from:' || coalesce(p ->> 'rate_key', 'none'), 8, interval '1 hour') then raise exception 'That is a lot of tries. Wait an hour, then try again.' using errcode = 'P0001'; end if;
  select x.* into c from app.biz_claim_link l join app.biz_claim x on x.id = l.claim_id where l.token_hash = app.biz_claim_hash(p ->> 'token') and l.kind in ('proof', 'resume') and l.created_at > now() - interval '60 days' and x.status in ('sent', 'proven') for update of x;
  if c.id is null or (app.biz_claim_biz(c.business_id)).state is distinct from 'open' or not app.rate_limit('biz-claim-pair:' || c.business_id || ':' || c.email, 4, interval '1 day') then return jsonb_build_object('send', null); end if;
  return jsonb_build_object('send', app.biz_claim_send(c.id, 'link', make_interval(days => app.biz_claim_num('link_days', 2))));
end $$;
-- "I did not ask for this", in every email of a claim: it ends, and nothing more is sent about it
create function app.biz_claim_stop(p_token text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim;
begin
  update app.biz_claim x set status = 'ended', ended_at = now(), why = 'not asked', session_hash = null, password_hash = null, updated_at = now() where x.id = (select l.claim_id from app.biz_claim_link l where l.token_hash = app.biz_claim_hash(p_token) and l.kind in ('proof', 'resume')) and x.status in ('sent', 'check', 'proven') returning * into c;
  if c.id is not null then delete from app.biz_claim_link where claim_id = c.id and used_at is null; perform app.biz_claim_todo(c.id, null, null); end if;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ 3. the steps, each one saved
create function app.biz_claim_of(p_session text) returns app.biz_claim language sql stable security definer set search_path = app, pg_temp as $$
  select * from app.biz_claim where session_hash = app.biz_claim_hash(p_session) and session_until > now() and status = 'proven' $$;
create function app.biz_claim_steps(p_session text) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare c app.biz_claim := app.biz_claim_of(p_session); b app.biz_claim_biz; t app.biz_claim_terms; v_pass boolean;
begin
  if c.id is null then return null; end if;
  b := app.biz_claim_biz(c.business_id); v_pass := app.biz_claim_password(c.email);
  if b.state is distinct from 'open' then return null; end if;
  select * into t from app.biz_claim_terms order by version desc limit 1;
  return jsonb_build_object('business', b.name, 'slug', b.slug, 'place', b.place, 'website', b.website, 'email', c.email, 'proof', c.proof, 'asks_password', v_pass, 'has_password', c.password_hash is not null,
    'step', case when c.details_at is null then 'details' when v_pass and c.password_hash is null then 'password' else 'terms' end,
    'details', jsonb_strip_nulls(app.biz_claim_prefill(c.business_id) || jsonb_build_object('name', c.name) || c.details), 'terms', jsonb_build_object('version', t.version, 'body', t.body, 'sha256', t.sha256));
end $$;
-- p = {session, step, ...}. The address is never one of the fields: the account is for the address that was proven.
create function app.biz_claim_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim; b app.biz_claim_biz; t app.biz_claim_terms; d jsonb; r jsonb; v_id uuid := (app.biz_claim_of(p ->> 'session')).id; v_name text := btrim(coalesce(p ->> 'signed', ''));
begin
  if v_id is not null then perform app.biz_claim_lock((select business_id from app.biz_claim where id = v_id)); select * into c from app.biz_claim where id = v_id and status = 'proven' for update; end if;
  if c.id is null then raise exception 'These steps are closed. Open the link in our email again.' using errcode = 'P0001'; end if;
  b := app.biz_claim_biz(c.business_id);
  if b.state is distinct from 'open' then raise exception 'This page has an owner already, or it is off the site. Write to us.' using errcode = 'P0001'; end if;
  if p ->> 'step' = 'details' then
    d := jsonb_build_object('name', left(btrim(coalesce(p ->> 'name', '')), 80), 'business', left(btrim(coalesce(p ->> 'business', '')), 120), 'phone', left(btrim(coalesce(p ->> 'phone', '')), 40), 'about', left(btrim(coalesce(p ->> 'about', '')), 1000));
    if length(d ->> 'name') < 2 then raise exception 'Write your name.' using errcode = 'P0001'; end if;
    if length(d ->> 'business') < 2 then raise exception 'Write the name of the business.' using errcode = 'P0001'; end if;
    if d ->> 'phone' <> '' and length(regexp_replace(d ->> 'phone', '[^0-9]', '', 'g')) not between 7 and 15 then raise exception 'Check the phone number.' using errcode = 'P0001'; end if;
    update app.biz_claim set details = d, details_at = now(), name = d ->> 'name', updated_at = now() where id = c.id;
  elsif p ->> 'step' = 'password' then
    if not app.biz_claim_password(c.email) then return jsonb_build_object('done', false); end if;
    if length(coalesce(p ->> 'password_hash', '')) not between 40 and 400 then raise exception 'Choose a password.' using errcode = 'P0001'; end if;
    update app.biz_claim set password_hash = p ->> 'password_hash', updated_at = now() where id = c.id;
  elsif p ->> 'step' = 'terms' then
    if c.details_at is null then raise exception 'Confirm your details first.' using errcode = 'P0001'; end if;
    if app.biz_claim_password(c.email) and c.password_hash is null then raise exception 'Choose a password first.' using errcode = 'P0001'; end if;
    select * into t from app.biz_claim_terms order by version desc limit 1;
    if coalesce((p ->> 'agree')::boolean, false) is not true then raise exception 'Tick the box to agree to the terms.' using errcode = 'P0001'; end if;
    if length(v_name) < 2 or length(v_name) > 80 then raise exception 'Type your full name to sign.' using errcode = 'P0001'; end if;
    if t.sha256 is distinct from p ->> 'sha256' then raise exception 'The terms have changed. Read them again, then sign.' using errcode = 'P0001'; end if;
    update app.biz_claim set terms_version = t.version, terms_name = v_name, terms_at = now(), updated_at = now() where id = c.id;
    r := app.biz_claim_attach(c.id);
    update app.biz_claim set status = 'done', done_at = now(), account_id = (r ->> 'account_id')::uuid, before = r -> 'before', session_hash = null, password_hash = null, updated_at = now() where id = c.id;
    delete from app.biz_claim_link where claim_id = c.id and used_at is null;
    perform app.biz_claim_close(c.business_id, 'another person has the page');
    -- the address on its website hears of it, when the claim came from another one: a wrong claim is seen the same day
    return (r - 'before') || jsonb_build_object('done', true, 'email', c.email, 'business', b.name, 'tell', case when b.published_email is not null and lower(b.published_email) <> c.email and app.biz_claim_host(b.published_url) = app.biz_claim_host(b.website) then
      jsonb_build_object('mail', 'told', 'email', lower(b.published_email), 'business', b.name, 'slug', b.slug, 'by', app.biz_claim_mask(c.email)) end);
  else raise exception 'That step does not exist.' using errcode = 'P0001'; end if;
  return jsonb_build_object('done', false);
end $$;

-- the brand calls it when the page is removed, or given to somebody in another way: nothing more is sent about it
create function app.biz_claim_close(p_business uuid, p_why text) returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid; n integer := 0;
begin
  for v in update app.biz_claim set status = 'ended', ended_at = now(), why = left(p_why, 500), session_hash = null, password_hash = null, updated_at = now() where business_id = p_business and status in ('sent', 'check', 'proven') returning id loop
    delete from app.biz_claim_link where claim_id = v; perform app.biz_claim_todo(v, null, null); n := n + 1;
  end loop;
  return n;
end $$;

-- the brand calls it when a person deletes the account, before it empties the account: the page is free as it was before the claim,
-- open claims end, and what a claim keeps about the person goes. That the terms were signed, and when, stays, and so does what the
-- page was before: an Admin can still say that the claim was wrong.
create function app.biz_claim_forget(p_account uuid, p_email text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid; v_business uuid;
begin
  for v, v_business in select id, business_id from app.biz_claim where account_id = p_account and status = 'done' order by business_id loop
    perform app.biz_claim_lock(v_business);
    begin perform app.biz_claim_detach(v, false);
    exception when sqlstate 'P0001' then null; end;   -- it is with another account already
  end loop;
  for v in update app.biz_claim set status = case when status in ('sent', 'check', 'proven', 'done') then 'ended' else status end, ended_at = coalesce(ended_at, now()), why = 'the person deleted the account', email = 'deleted' || '@deleted.invalid', name = null, terms_name = null,
      proof_note = null, details = '{}'::jsonb, before = before - 'member', session_hash = null, password_hash = null, updated_at = now() where account_id = p_account or email = lower(p_email) returning id loop
    delete from app.biz_claim_link where claim_id = v; perform app.biz_claim_todo(v, null, null);
  end loop;
end $$;

-- ------------------------------------------------------------------ 4. reminders (a job, every few minutes)
-- {mails, docs}: the reminders to queue and the documents to delete. Day 2, 5 and 10, by day, at most one email a day for an
-- address; then a To do; an unfinished claim ends after end_days, so it never keeps the page from its owner.
create function app.biz_claim_due(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim; b app.biz_claim_biz; v_days integer[] := app.biz_claim_days(); v_past integer; v_mails jsonb := '[]'::jsonb; v_docs jsonb; v_hour integer := extract(hour from p_now at time zone 'America/Toronto')::integer; v_text text;
begin
  for c in select * from app.biz_claim where status in ('sent', 'proven') and remind_from < p_now - make_interval(days => v_days[1]) order by remind_from limit 300 for update skip locked loop
    b := app.biz_claim_biz(c.business_id);
    if b.state is distinct from 'open' then perform app.biz_claim_close(c.business_id, 'the page is no longer free'); continue; end if;
    if c.remind_from < p_now - make_interval(days => app.biz_claim_num('end_days', 30)) then
      update app.biz_claim set status = 'ended', ended_at = p_now, why = 'not finished', session_hash = null, password_hash = null, updated_at = now() where id = c.id;
      delete from app.biz_claim_link where claim_id = c.id; perform app.biz_claim_todo(c.id, null, null); continue;
    end if;
    if app.biz_claim_opt('on') is distinct from 'true' or app.biz_claim_quiet(c.email) then continue; end if;
    v_past := (select count(*) from unnest(v_days) d where c.remind_from <= p_now - make_interval(days => d));
    -- a link nobody opened gets no second email: a stranger may have typed the address. A person looks instead
    if v_past > c.reminders and c.status = 'proven' then
      if v_hour not between 9 and 17 or jsonb_array_length(v_mails) >= 50 or exists (select 1 from app.biz_claim x where x.email = c.email and x.last_mail_at > p_now - interval '23 hours') then continue; end if;
      -- days that passed while nothing ran are not made up for: one email, not three
      update app.biz_claim set reminders = v_past where id = c.id;
      v_mails := v_mails || (app.biz_claim_send(c.id, 'remind', interval '14 days') || jsonb_build_object('n', v_past, 'last', v_past = cardinality(v_days)));
      update app.biz_claim set last_mail_at = p_now where id = c.id;
    elsif c.todo_at is null and (v_past = cardinality(v_days) or c.status = 'sent') and c.last_mail_at < p_now - interval '1 day' then
      v_text := case when c.status = 'proven' then case when c.details_at is null then 'They still have to confirm their details.' else 'Their details are in. What is left is ' || case when app.biz_claim_password(c.email) and c.password_hash is null then 'a password and ' else '' end || 'the terms.' end else 'They never opened the link.' end;
      update app.biz_claim set todo_at = p_now where id = c.id;
      perform app.biz_claim_todo(c.id, 'Help finish a claim: ' || b.name, c.email || ' started ' || to_char(c.created_at at time zone 'America/Toronto', 'FMMon FMDD') || case when c.status = 'proven' then ' and got ' || c.reminders || ' reminders. ' else '. ' end || v_text);
    end if;
  end loop;
  -- a document is kept 30 days after the answer
  with d as (delete from app.biz_claim_file where id in (select f.id from app.biz_claim_file f join app.biz_claim x on x.id = f.claim_id where x.status in ('done', 'refused', 'ended', 'undone') and (x.updated_at < p_now - interval '30 days' or x.email = 'deleted' || '@deleted.invalid') limit 100) returning file ->> 'key' as k)
  select coalesce(jsonb_agg(k), '[]'::jsonb) into v_docs from d;
  delete from app.biz_claim_link where created_at < p_now - interval '90 days';
  return jsonb_build_object('mails', v_mails, 'docs', v_docs);
end $$;

-- ------------------------------------------------------------------ 5. staff
create function app.biz_claim_list(p_limit integer default 60) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'business', (c.b).name, 'slug', (c.b).slug, 'place', (c.b).place, 'website', (c.b).website, 'email', c.email, 'name', c.name, 'via', c.via, 'status', c.status, 'proof', c.proof, 'proof_note', c.proof_note, 'site_moved', (c.b).site_moved,
      'proven_at', c.proven_at, 'step', case when c.status = 'proven' then case when c.details_at is null then 'details' else 'terms' end end, 'docs', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'at', f.created_at) order by f.created_at desc), '[]'::jsonb) from app.biz_claim_file f where f.claim_id = c.id), 'reminders', c.reminders, 'why', c.why, 'terms_name', c.terms_name, 'terms_at', c.terms_at,
      'created_at', c.created_at, 'done_at', c.done_at) order by (c.status = 'check') desc, c.created_at desc), '[]'::jsonb)
    from (select x.*, app.biz_claim_biz(x.business_id) as b from app.biz_claim x order by (x.status = 'check') desc, x.created_at desc limit least(greatest(p_limit, 1), 200)) c $$;
-- one document, by the id in the list: {key, type, bytes, claim_id}
create function app.biz_claim_doc_of(p_id uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select file || jsonb_build_object('claim_id', claim_id) from app.biz_claim_file where id = p_id $$;
-- p = {id, do, note}; do: call or document (this person checked it, and how: the link goes out), refuse, end, undo. The brand asks
-- the role before (undo: Admin only) and writes its own log.
create function app.biz_claim_do(p jsonb, p_staff uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.biz_claim; b app.biz_claim_biz; v_do text := p ->> 'do'; v_note text := nullif(left(btrim(coalesce(p ->> 'note', '')), 500), ''); r jsonb := '{}'::jsonb;
begin
  perform app.biz_claim_lock((select business_id from app.biz_claim where id = (p ->> 'id')::uuid));
  select * into c from app.biz_claim where id = (p ->> 'id')::uuid for update;
  if c.id is null then raise exception 'That claim was not found.' using errcode = 'P0001'; end if;
  b := app.biz_claim_biz(c.business_id);
  if v_do in ('call', 'document') then
    if c.status not in ('sent', 'check') then raise exception 'This claim is not waiting for a check.' using errcode = 'P0001'; end if;
    if b.state is distinct from 'open' then raise exception 'This page has an owner already, or it is off the site.' using errcode = 'P0001'; end if;
    if v_do = 'document' and not exists (select 1 from app.biz_claim_file where claim_id = c.id) then raise exception 'There is no document on this claim.' using errcode = 'P0001'; end if;
    if length(coalesce(v_note, '')) < 5 then raise exception 'Write what you checked, for example who answered at which number.' using errcode = 'P0001'; end if;
    update app.biz_claim set status = 'sent', proof = v_do, proof_by = p_staff, proof_note = v_note, why = null, handled_by = p_staff, remind_from = now(), reminders = 0, todo_at = null, updated_at = now() where id = c.id;
    r := jsonb_build_object('send', app.biz_claim_send(c.id, 'link', make_interval(days => app.biz_claim_num('team_link_days', 7))));
  elsif v_do in ('refuse', 'end') then
    if c.status not in ('sent', 'check', 'proven') then raise exception 'This claim is closed already.' using errcode = 'P0001'; end if;
    update app.biz_claim set status = case when v_do = 'refuse' then 'refused' else 'ended' end, ended_at = now(), why = coalesce(v_note, 'by our team'), handled_by = p_staff, by_staff = true, session_hash = null, password_hash = null, updated_at = now() where id = c.id;
    delete from app.biz_claim_link where claim_id = c.id;
    if v_do = 'refuse' then r := jsonb_build_object('send', jsonb_build_object('mail', 'refused', 'email', c.email, 'business', b.name, 'slug', b.slug)); end if;
  elsif v_do = 'undo' then
    -- also after the person deleted the account: that gave the page back, but the wrong claim is on record only from here
    if c.status <> 'done' and not (c.status = 'ended' and c.account_id is not null) then raise exception 'Only a finished claim can be undone.' using errcode = 'P0001'; end if;
    if length(coalesce(v_note, '')) < 5 then raise exception 'Write why this claim was wrong.' using errcode = 'P0001'; end if;
    r := jsonb_build_object('cleaned', app.biz_claim_detach(c.id, true));
    update app.biz_claim set status = 'undone', ended_at = now(), why = v_note, handled_by = p_staff, details = '{}'::jsonb, updated_at = now() where id = c.id;
    delete from app.biz_claim_link where claim_id = c.id;
  else raise exception 'Choose what to do with the claim.' using errcode = 'P0001'; end if;
  perform app.biz_claim_todo(c.id, null, null);
  return r || jsonb_build_object('id', c.id, 'business', b.name, 'business_id', c.business_id);
end $$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like 'biz\_claim%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
grant select on app.biz_claim, app.biz_claim_link, app.biz_claim_file, app.biz_claim_terms to service_role;

-- ---------------------------------------------------------------- 3. the terms
insert into app.biz_claim_terms (version, body) values (1, $t$These terms are between you and Ajar, a service of Almash Corp. They apply to the business account you are about to open. The terms of use at ajar.rent/terms and the privacy policy at ajar.rent/privacy apply too.

1. You speak for the business. You own it or work for it, and you may take over its page on Ajar. If that is not true, we take the page back, remove what was entered and may close the account.

2. The account is free. You pay nothing to claim the page or to get requests. When a rental is booked and paid on Ajar, we keep the commission that is shown before you accept it.

3. You decide. You set your prices, your days and your rules, and you say yes or no to each request. A rental is an agreement between your business and the renter.

4. What you publish is true and yours to use. That goes for items, prices, photos and texts. You keep your rights. You let Ajar show them on its website, in its apps and in links to them.

5. We read your website. Items, prices and photos on your page may come from it. You can change them, or ask us to stop, at any time.

6. Renters' details are for the rental only. You do not pass them on or use them for advertising.

7. Payout details are asked for later, only when you want to be paid through Ajar.

8. You can leave at any time. Close the account or ask us to remove the page. Rentals that are booked are finished first.$t$);

-- ---------------------------------------------------------------- 4. doors, jobs, the pages that already exist
create function app.api_shop_claim_start(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.biz_claim_start(p) $$;
create function app.api_shop_claim_key(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select jsonb_build_object('ok', app.biz_claim_key(p ->> 'key') is not null) $$;
create function app.api_shop_claim_doc(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.biz_claim_doc(p) $$;
create function app.api_shop_claim_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.biz_claim_view(p ->> 'token') $$;
create function app.api_shop_claim_enter(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.biz_claim_enter(p) $$;
create function app.api_shop_claim_again(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.biz_claim_again(p) $$;
create function app.api_shop_claim_stop(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.biz_claim_stop(p ->> 'token') $$;
create function app.api_shop_claim_steps(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.biz_claim_steps(p ->> 'session') $$;
create function app.api_shop_claim_save(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.biz_claim_save(p) $$;
create function app.api_shop_claim_due(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.biz_claim_due() $$;
insert into app.api_allow (name) values ('shop_claim_start'), ('shop_claim_key'), ('shop_claim_doc'), ('shop_claim_view'), ('shop_claim_enter'), ('shop_claim_again'), ('shop_claim_stop'), ('shop_claim_steps'), ('shop_claim_save'), ('shop_claim_due');
create function app.d_shop_claim_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if p ->> 'do' = 'undo' then perform app.need_role('admin'); end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'shop_claim.' || left(coalesce(p ->> 'do', ''), 20), p ->> 'id', jsonb_build_object('note', left(p ->> 'note', 500)));
  return app.biz_claim_do(p, app.me());
end $$;
create function app.d_shop_claim_doc(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'shop_claim.view_document', p ->> 'id', '{}'::jsonb);
  return app.biz_claim_doc_of(app.uuid_of(p, 'id'));
end $$;
insert into app.door_allow (call, name) values ('staff_do', 'shop_claim_do'), ('staff_do', 'shop_claim_doc');
insert into app.door_role (name, roles) values ('shop_claim_do', '{support,marketing}'), ('shop_claim_doc', '{support,marketing}');
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, $o$'invites', app.invite_counts()$o$, $n$'claims', app.biz_claim_list(60), 'invites', app.invite_counts()$n$);

insert into app.push_code (code, topic, urgent, why) values ('shop_claim_link', null, false, 'the link proves the email address'), ('shop_claim_reminder', null, false, 'the person has no account yet'),
  ('shop_claim_refused', null, false, 'the person has no account'), ('shop_claim_told', null, false, 'to the address on the website of the shop');

-- the links of a claim email open the same choices: remove my photos, remove my business
select pg_temp.patch_fn('app.source_by_token(text)'::regprocedure, $o$where claim_token_hash = app.token_hash(p_token) and claim_token_expires_at > now() and opted_out_at is null$o$,
  $n$where opted_out_at is null and ((claim_token_hash = app.token_hash(p_token) and claim_token_expires_at > now()) or id = (select k.business_id from app.biz_claim_link_of(p_token) k)) limit 1$n$);
select pg_temp.patch_fn('app.source_opt_out(jsonb)'::regprocedure, $o$unnest(array[v_mail, lower(b.email)])$o$, $n$unnest(array[v_mail, lower(b.email), (select k.email from app.biz_claim_link_of(p ->> 'token') k)])$n$);
create function app.source_claim_left() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$ begin perform app.biz_claim_close(new.id, 'the shop was removed'); return null; end $$;
create trigger source_business_left after update of opted_out_at on app.source_business for each row when (old.opted_out_at is null and new.opted_out_at is not null) execute function app.source_claim_left();

-- the website a shop was first listed with. One reader of hosts everywhere: an address that a browser may read in another way
-- (a name before an @, a backslash) is not taken in, and one that came in before is off.
create index source_business_host on app.source_business (app.biz_claim_host(website));
create trigger source_business_moved before update of website on app.source_business for each row when (old.website is distinct from new.website) execute function app.source_site_moved();
update app.source_business set website = null where app.biz_claim_host(website) is null and (website ~ '^(https?://)?[^/?#]*@' or position(chr(92) in website) > 0);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$v_site := left(coalesce(t ->> 'website', t ->> 'contact:website'), 300);$o$, $n$v_site := left(coalesce(t ->> 'website', t ->> 'contact:website'), 300);
    if app.biz_claim_host(v_site) is null then v_site := null; end if;$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$website = coalesce(left(coalesce(t ->> 'website', t ->> 'contact:website'), 300), website)$o$, $n$website = coalesce(v_site, website)$n$);
-- what happened before today was not written down. The website is still the one of the first listing when no later import could
-- have changed it: each import reads the newest release of the map, so when the release that was read last was out before the shop
-- came in, every import read the same one (a release never changes; 3 days for its way to us). The live map (osm) has no releases:
-- any run of it in the province after the shop came in leaves it unknown, and unknown is checked by a person.
update app.source_business b set site_first = false where b.website is not null and b.source in ('overture', 'osm') and not (
  (b.source = 'osm' or exists (select 1 from app.source_area a join app.place p on p.region = a.region where p.id = b.place_id and a.release ~ '^\d{4}-\d{2}-\d{2}' and left(a.release, 10)::date + 3 <= b.imported_at))
  and not exists (select 1 from app.source_region r join app.place q on q.id = r.place_id join app.place p on p.id = b.place_id where q.region = p.region and r.last_run_at > b.imported_at));
do $$ begin raise notice 'claims: % listed shops with a website keep the automatic link, % go to a person', (select count(*) from app.source_business where website is not null and listed and site_first), (select count(*) from app.source_business where website is not null and listed and not site_first); end $$;
select pg_temp.patch_fn('app.invite_block(app.source_claim_mail)'::regprocedure, $o$when not b.listed then 'hidden'$o$, $n$when not b.listed then 'hidden' when not b.site_first then 'the website changed after the shop was listed'$n$);
-- the address the website shows is written down at every read, whatever happened to the invitation: one that is gone proves nothing
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, $o$then left(p ->> 'email_url', 300) end where business_id = b.id and status = 'held';$o$, $n$then left(p ->> 'email_url', 300) end where business_id = b.id;$n$);
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, $o$site_reader = coalesce((p ->> 'reader')::smallint, 1) where id = any (v_ids) and claimed_at is not null and opted_out_at is null;$o$, $n$site_reader = coalesce((p ->> 'reader')::smallint, 1) where id = any (v_ids) and claimed_at is not null and opted_out_at is null;
  if v_state = 'ok' then
    update app.source_claim_mail set page_email = v_email, found_url = case when v_email is not null and p ->> 'email_url' ~ '^https?://' then left(p ->> 'email_url', 300) end where business_id in (select id from app.source_business where id = any (v_ids) and claimed_at is not null);
  end if;$n$);
-- the reader reads one page for every shop on a host. Shops with different pages there (a booking portal) share nothing: the address on
-- one page is no word of the others
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'v_off boolean;', 'v_off boolean; v_sure text;');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, $o$  v_many := cardinality(v_ids) > 3;$o$, $n$  if (select count(distinct app.source_page_key(website)) from app.source_business where id = any (v_ids)) > 1 then v_email := null; end if;
  v_sure := case when (p ->> 'email_sure')::boolean then v_email end;
  v_many := cardinality(v_ids) > 3;$n$);
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'set page_email = v_email,', 'set page_email = v_email, page_sure = v_sure,');
create function app.source_page_key(p text) returns text language sql immutable set search_path = app, pg_temp as $$ select coalesce(app.biz_claim_host(p) || app.biz_claim_path(p), p, '') $$;
-- and what was written down that way before is gone, with the address for the invitation that came from there
with mixed as (select site_key from app.source_business where site_key is not null group by site_key having count(distinct app.source_page_key(website)) > 1),
  shops as (select b.id from app.source_business b join mixed x on x.site_key = b.site_key where b.claimed_at is null),
  gone as (update app.source_claim_mail set page_email = null, found_url = null where business_id in (select id from shops))
update app.source_business set email = null, site_email_url = null where id in (select id from shops) and site_email_url is not null;
-- every website is read once more, by the reader that knows visitors' words
update app.setting set value = '5' where key = 'sourcing_reader';

-- a note that asks for the shop: the link goes to that address by email, after a word on who answered. Staff never see it: whoever has
-- the link signs in as that person.
select pg_temp.patch_fn('app.d_shop_note_do(jsonb)'::regprocedure, 'v_token text; v_do text', 'v_claim uuid; v_status text; v_mail text; v_send jsonb; v_do text');
select pg_temp.patch_fn('app.d_shop_note_do(jsonb)'::regprocedure, $o$    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update app.source_business set claim_token_hash = app.token_hash(v_token), claim_token_expires_at = now() + interval '14 days' where id = b.id;
    -- the claim signs in the person who wrote to us. "queued" keeps the row out of the claim email job: no email leaves by itself
    insert into app.source_claim_mail (business_id, to_email, status, released_at) values (b.id, n.email, 'queued', now())
      on conflict (business_id) do update set to_email = excluded.to_email, status = 'queued', released_at = now();$o$, $n$    if not b.listed then raise exception 'This shop is off the site.' using errcode = 'P0001'; end if;
    v_mail := app.biz_claim_mail_ok(btrim(n.email));
    if v_mail is null then raise exception 'That address cannot get an email.' using errcode = 'P0001'; end if;
    if length(coalesce(btrim(p ->> 'note'), '')) < 5 then raise exception 'Write who answered, and at which number.' using errcode = 'P0001'; end if;
    perform app.biz_claim_lock(b.id);
    select x.id, x.status into v_claim, v_status from app.biz_claim x where x.business_id = b.id and x.email = v_mail and x.status in ('sent', 'check', 'proven');
    if v_claim is null then insert into app.biz_claim (business_id, email, name, via, status) values (b.id, v_mail, left(n.name, 80), 'team', 'check') returning id into v_claim; end if;
    if v_status = 'proven' then v_send := app.biz_claim_send(v_claim, 'link', make_interval(days => app.biz_claim_num('team_link_days', 7)));
    else v_send := app.biz_claim_do(jsonb_build_object('id', v_claim, 'do', 'call', 'note', btrim(p ->> 'note')), app.me()) -> 'send'; end if;$n$);
select pg_temp.patch_fn('app.d_shop_note_do(jsonb)'::regprocedure, $o$'A claim link was made for '$o$, $n$'A claim link was sent for '$n$);
select pg_temp.patch_fn('app.d_shop_note_do(jsonb)'::regprocedure, $o$'token', v_token, 'email', case when v_token is not null then n.email end)$o$, $n$'send', v_send)$n$);
-- the links that staff have seen stop working; these notes are open again, with their To do
update app.source_business b set claim_token_hash = null, claim_token_expires_at = null where b.claimed_at is null and exists (select 1 from app.shop_note n where n.business_id = b.id and n.status = 'linked');
with again as (update app.shop_note n set status = 'open', handled_at = null, handled_by = null from app.source_business b where b.id = n.business_id and b.claimed_at is null and b.opted_out_at is null and n.status = 'linked' returning n.id)
update app.todo set done_at = null where id in (select distinct on (t.subject) t.id from app.todo t join again on t.subject = 'shop-note:' || again.id order by t.subject, t.created_at desc);
-- a suspended account draws no money, by hand or by the clock
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, 'perform 1 from app.account where id = p_lister for update;', $n$perform 1 from app.account where id = p_lister for update;
  if exists (select 1 from app.account where id = p_lister and suspended_at is not null and deleted_at is null) then raise exception 'This account is closed. Write to us about the money in it.' using errcode = 'P0001'; end if;$n$);
-- a member who deletes the account
select pg_temp.patch_fn('app.account_erase(uuid)'::regprocedure, 'delete from app.saved_listing where account_id = p_account;', 'delete from app.saved_listing where account_id = p_account;
  perform app.biz_claim_forget(p_account, (select email from app.account where id = p_account));');

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and (p.proname like 'biz\_claim%' or p.proname like 'api\_shop\_claim\_%' or p.proname in ('d_shop_claim_do', 'd_shop_claim_doc', 'source_give', 'source_claim_left', 'source_site_moved', 'source_keeper', 'source_page_key')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    if f::text ~ '^app\.api_' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
revoke all on app.biz_claim, app.biz_claim_link, app.biz_claim_file, app.biz_claim_terms from service_role;

update app.schema_marker set version = 185, applied_at = now();
