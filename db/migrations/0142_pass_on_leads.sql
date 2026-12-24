-- 0142 REQ-031: a request nobody answers is passed on until someone says yes; the leads page; invitations ready to start.
-- 1. PASS ON: in waking hours only, to the nearest similar item of a member or a claimed shop. A shop that has not claimed its
--    account is never told anything by the machine: Support phones it while a member is asked. The first yes wins, the others hear
--    it is taken. The renter sees each step, can stop it, and is asked before a dearer item is tried. chase_on is turned on here.
-- 2. LEADS: one list of every request with yes, no or another price or dates, what it could earn and the items to finish.
-- 3. INVITATIONS: a shop's email is ready only with the public page it stands on and no "no solicitation" note there. Sending
--    stays off (sourced_claim_email_on), needs our mailing address, and keeps to a number a day.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('chase_from_hour', '8', 'Unanswered requests: the hour of the day we start asking others (0 to 23, Toronto time)', 'sourcing', false),
  ('chase_to_hour', '21', 'Unanswered requests: the hour we stop for the night (1 to 24, Toronto time)', 'sourcing', false),
  ('invite_daily_cap', '25', 'Shop invitations: the most emails a day', 'sourcing', false),
  ('invite_mail_address', '""', 'Shop invitations: our mailing address, printed in every invitation (nothing is sent while it is empty)', 'sourcing', false);

-- ===== pass on =====
create table app.ask_chain (
  chain_id uuid primary key,
  renter_id uuid not null references app.account(id) on delete cascade,
  base_cents bigint,                                   -- the first item's day price in the base currency; empty: no price was shown
  any_price boolean not null default false,            -- the renter said a dearer item is fine
  ask_listing_id uuid references app.listing(id) on delete set null,  -- the dearer item we ask the renter about
  ask_cents bigint, ask_at timestamptz, told_none_at timestamptz,
  stopped_at timestamptz, created_at timestamptz not null default now());
create index ask_chain_renter on app.ask_chain (renter_id);
create index ask_chain_ask_listing on app.ask_chain (ask_listing_id);
alter table app.ask_chain enable row level security;
revoke all on app.ask_chain from public, anon, authenticated, service_role;
alter table app.item_ask drop constraint item_ask_status_check,
  add constraint item_ask_status_check check (status in ('waiting', 'talking', 'answered', 'passed', 'declined', 'taken', 'stopped')),
  add column offer_cents integer check (offer_cents between 100 and 50000000), add column offer_start date, add column offer_end date,
  add column told_at timestamptz, add column by_phone boolean not null default false;
insert into app.ask_chain (chain_id, renter_id) select distinct on (chain_id) chain_id, renter_id from app.item_ask order by chain_id, hop on conflict do nothing;

-- a wait counts only the hours people are awake
create function app.waking_add(p_from timestamptz, p_minutes integer) returns timestamptz language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v timestamp := p_from at time zone 'America/Toronto'; h0 integer := least(greatest(coalesce(app.setting_int('chase_from_hour'), 8), 0), 23); h1 integer := least(greatest(coalesce(app.setting_int('chase_to_hour'), 21), 1), 24);
  v_left interval := make_interval(mins => greatest(coalesce(p_minutes, 0), 0)); v_open timestamp; v_close timestamp;
begin
  if h1 <= h0 then h0 := 0; h1 := 24; end if;
  loop
    v_open := date_trunc('day', v) + make_interval(hours => h0); v_close := date_trunc('day', v) + make_interval(hours => h1);
    if v < v_open then v := v_open; end if;
    if v < v_close then
      if v + v_left < v_close or (h1 = 24 and h0 = 0) then return (v + v_left) at time zone 'America/Toronto'; end if;
      v_left := v_left - (v_close - v);
    end if;
    v := v_open + interval '1 day';
  end loop;
end $$;

-- one yes closes the rest: the other asks are taken, their open rent requests are cancelled with the reason, Support's To dos close
create function app.chain_close(p_chain uuid, p_winner uuid) returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare a record; q app.rent_request; n integer := 0;
begin
  for a in select * from app.item_ask where chain_id = p_chain and id <> p_winner and status in ('waiting', 'passed', 'talking') loop
    if a.request_id is not null then
      -- a request the lister is answering this second is left alone: that answer is refused, and the next run closes it
      select * into q from app.rent_request where id = a.request_id for update skip locked;
      continue when q.id is null;
      if q.status in ('new', 'needs_info', 'offered') then
        update app.rent_offer set status = 'declined', decided_at = now() where request_id = q.id and status = 'open';
        update app.rent_request set status = 'cancelled', answer_token_hash = null, cancelled_at = now(), cancelled_by = 'renter', cancel_reason = 'Another lister said yes first.' where id = q.id;
        update app.todo set done_at = now() where subject = 'request:' || q.id and done_at is null;
      elsif q.status in ('declined', 'expired') then update app.item_ask set status = 'declined' where id = a.id; continue;
      end if;
    end if;
    update app.item_ask set status = 'taken', ended_at = coalesce(ended_at, now()) where id = a.id;
    n := n + 1;
  end loop;
  update app.ask_chain set ask_listing_id = null, ask_cents = null, ask_at = null where chain_id = p_chain;
  update app.todo set done_at = now() where done_at is null and subject in ('chase:' || p_chain, 'ask:' || p_chain);
  perform app.live_bump(array['leads', 'requests']);
  return n;
end $$;

-- a yes on a rent request (from the portal, the email link, the app or staff) wins the chain at once
create function app.rent_request_chain() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.item_ask;
begin
  if new.status not in ('accepted', 'confirmed') or old.status in ('accepted', 'confirmed') then return null; end if;
  select * into a from app.item_ask where request_id = new.id;
  if a.id is null then return null; end if;
  perform pg_advisory_xact_lock(hashtext('ask-chain:' || a.chain_id));
  if exists (select 1 from app.item_ask x where x.chain_id = a.chain_id and x.id <> a.id and x.status = 'answered') then raise exception 'Another lister said yes first. This request is taken.' using errcode = 'P0001'; end if;
  update app.item_ask set status = 'answered', answered_at = coalesce(new.answered_at, now()), ended_at = null where id = a.id;
  perform app.chain_close(a.chain_id, a.id);
  return null;
end $$;
create trigger rent_request_chain after update of status on app.rent_request for each row execute function app.rent_request_chain();
select pg_temp.patch_fn('app.push_on_request()'::regprocedure, $a$elsif new.status = 'cancelled' then perform app.push_notify(new.lister_id, null, 'bookings', 'A request was cancelled', v_title || ': the renter cancelled.',$a$,
  $b$elsif new.status = 'cancelled' then perform app.push_notify(new.lister_id, null, 'bookings', 'A request was cancelled', v_title || case when new.cancel_reason = 'Another lister said yes first.' then ': another lister said yes first.' else ': the renter cancelled.' end,$b$);

-- told by the machine: only a shop that claimed its account. An unclaimed one gets no email, text, push or account update.
create or replace function app.item_ask_notify(p_ask uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.item_ask; i app.source_item; b app.source_business; r app.account; o app.account; v_who text;
begin
  select * into a from app.item_ask where id = p_ask; select * into i from app.source_item where id = a.item_id; select * into b from app.source_business where id = i.business_id;
  select * into r from app.account where id = a.renter_id; select * into o from app.account where id = a.lister_id;
  if b.claimed_at is null or b.opted_out_at is not null or app.is_placeholder_email(o.email) then return '[]'::jsonb; end if;
  v_who := app.first_name(r.name) || ' asked for ' || to_char(a.start_date, 'FMMon FMDD') || ' to ' || to_char(a.end_date, 'FMMon FMDD') || '. Answer yes or no from the app.';
  perform app.push_notify(o.id, null, 'requests', 'New request: ' || i.title, v_who, '/account/leads', 'ask-' || a.id);
  return jsonb_build_array(jsonb_build_object('code', 'lister_lead_new', 'to', jsonb_build_array(o.email),
    'data', jsonb_build_object('role', 'lister', 'first', app.first_name(o.name), 'renter_first', app.first_name(r.name), 'title', i.title, 'start_date', a.start_date, 'end_date', a.end_date, 'message', coalesce(a.message, ''))));
end $$;
update app.setting set value = value || '["lister_lead_new"]'::jsonb where key = 'texts_urgent_codes' and not value ? 'lister_lead_new';

-- a new ask: a claimed shop has the usual wait; an unclaimed one cannot answer here, so Support phones it and a member is asked at once
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $a$          now() + make_interval(mins => greatest(coalesce(app.setting_int('chase_wait_minutes'), 60), 1)))$a$,
  $b$          app.waking_add(now(), case when b.claimed_at is null then 0 else greatest(coalesce(app.setting_int('chase_wait_minutes'), 60), 1) end))$b$);
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $a$  if b.claimed_at is null and not coalesce(app.setting_bool('chase_on'), false) then$a$, $b$  insert into app.ask_chain (chain_id, renter_id) values (v.id, r.id);
  if b.claimed_at is null then$b$);
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $a$a.status = 'waiting' and daterange$a$, $b$a.status in ('waiting', 'passed', 'talking') and a.ended_at is null and daterange$b$);

create or replace function app.item_ask_chase(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c record; cand record; v jsonb; v_new app.item_ask; v_notices jsonb := '[]'::jsonb; v_wait integer; n_passed integer := 0; n_none integer := 0; v_found boolean; v_dearer record; v_ask boolean;
  r app.account; pl app.place; ch app.ask_chain; v_first text; v_from timestamptz := (select s.updated_at from app.setting s where s.key = 'chase_on'); v_url text;
begin
  if not coalesce(app.setting_bool('chase_on'), false) then return jsonb_build_object('passed', 0, 'none_left', 0, 'notices', '[]'::jsonb); end if;
  v_wait := greatest(coalesce(app.setting_int('chase_wait_minutes'), 60), 1);
  -- what the rent requests of the chain say now: a question or an offer pauses it, a no moves it on
  update app.item_ask a set status = case when q.status in ('needs_info', 'offered') then 'talking' when q.status = 'cancelled' then 'stopped' when q.status = 'expired' and a.status = 'talking' then 'stopped'
           when q.status in ('declined', 'expired') then 'declined' else 'answered' end, answered_at = coalesce(q.answered_at, p_now)
    from app.rent_request q where a.request_id = q.id and q.status <> 'new' and a.status in ('waiting', 'passed', 'talking') and not (a.status = 'talking' and q.status in ('needs_info', 'offered'));
  for c in select a.chain_id, a.id from app.item_ask a where a.status = 'answered' and exists (select 1 from app.item_ask x where x.chain_id = a.chain_id and x.id <> a.id and x.status in ('waiting', 'passed', 'talking')) limit 50 loop
    perform app.chain_close(c.chain_id, c.id);
  end loop;
  with fresh as (
    insert into app.item_ask (chain_id, hop, renter_id, lister_id, listing_id, request_id, category_id, place_id, start_date, end_date, message, due_at)
    select q.id, 0, q.renter_id, q.lister_id, q.listing_id, q.id, l.category_id, l.place_id, q.start_date, q.end_date, (select m.body from app.rent_request_message m where m.request_id = q.id and m.from_role = 'renter' order by m.at limit 1), app.waking_add(q.created_at, v_wait)
      from app.rent_request q join app.listing l on l.id = q.listing_id
     where q.status = 'new' and not q.instant and q.store_id is null and q.company_id is null and q.start_at is null and q.created_at > greatest(p_now - interval '2 days', v_from)
       and l.category_id is not null and l.place_id is not null and not exists (select 1 from app.item_ask a where a.request_id = q.id)
    returning chain_id, renter_id, listing_id)
  insert into app.ask_chain (chain_id, renter_id, base_cents) select f.chain_id, f.renter_id, app.to_base(l.price_day_cents, app.listing_currency(l)) from fresh f join app.listing l on l.id = f.listing_id on conflict do nothing;
  if app.waking_add(p_now, 0) > p_now then return jsonb_build_object('passed', 0, 'none_left', 0, 'notices', '[]'::jsonb); end if;   -- the night
  -- the ones that lost to a first yes are told once
  for c in update app.item_ask a set told_at = p_now where a.status = 'taken' and a.told_at is null returning a.* loop
    v_notices := v_notices || coalesce((select jsonb_build_object('code', 'lister_request_taken', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('role', 'lister', 'first', app.first_name(o.name), 'title', coalesce(l.title, i.title), 'start_date', c.start_date, 'end_date', c.end_date))
      from app.account o left join app.listing l on l.id = c.listing_id left join app.source_item i on i.id = c.item_id left join app.source_business b on b.id = i.business_id
      where o.id = c.lister_id and not app.is_placeholder_email(o.email) and (c.item_id is null or b.claimed_at is not null)), '[]'::jsonb);
  end loop;
  for c in
    select a.* from app.item_ask a join app.ask_chain k on k.chain_id = a.chain_id
     where a.hop = (select max(x.hop) from app.item_ask x where x.chain_id = a.chain_id)
       and ((a.status in ('waiting', 'passed') and a.due_at <= p_now) or a.status = 'declined') and a.ended_at is null and a.created_at > v_from
       and k.stopped_at is null and k.ask_listing_id is null
       and not exists (select 1 from app.item_ask x where x.chain_id = a.chain_id and x.status in ('answered', 'stopped', 'talking'))
     order by a.due_at limit 50
  loop
    perform pg_advisory_xact_lock(hashtext('ask-chain:' || c.chain_id));
    if c.status = 'waiting' then update app.item_ask set status = 'passed' where id = c.id and status = 'waiting'; end if;
    select * into r from app.account where id = c.renter_id; select * into ch from app.ask_chain where chain_id = c.chain_id;
    if r.suspended_at is not null or r.deleted_at is not null or c.start_date < (p_now at time zone 'America/Toronto')::date then update app.item_ask set ended_at = p_now where id = c.id; continue; end if;
    select * into pl from app.place where id = c.place_id;
    select coalesce(l.title, i.title || ' at ' || b.name), case when a0.request_id is not null then '/account/requests/' || a0.request_id else '/account/leads' end into v_first, v_url
      from app.item_ask a0 left join app.listing l on l.id = a0.listing_id left join app.source_item i on i.id = a0.item_id left join app.source_business b on b.id = i.business_id where a0.chain_id = c.chain_id and a0.hop = 0;
    v_found := false; v_ask := false;
    if c.hop < greatest(coalesce(app.setting_int('chase_max_hops'), 10), 1) then
    for cand in
      select s.*, coalesce(ch.base_cents is not null and not ch.any_price and s.cents > ch.base_cents, false) as dearer from (
        select 'listing' as kind, l.id, l.slug, l.title, l.account_id as lister_id, l.place_id, app.km_between(pl.lat, pl.lng, lp.lat, lp.lng) as km, 0 as rank, l.published_at as at, app.to_base(l.price_day_cents, app.listing_currency(l)) as cents
          from app.listing l join app.place lp on lp.id = l.place_id join app.account o on o.id = l.account_id
         where l.status = 'published' and l.slug is not null and l.category_id = c.category_id and l.sale_mode <> 'sell' and l.rent_mode <> 'hourly' and l.price_day_cents is not null
           and l.account_id <> c.renter_id and o.suspended_at is null and o.deleted_at is null and not app.is_placeholder_email(o.email) and (l.available_from is null or l.available_from <= c.start_date)
        union all
        -- a shop only when a person of the shop reads its requests here: the claimed ones
        select 'item', i.id, null, i.title || ' at ' || b.name, b.account_id, b.place_id, app.km_between(pl.lat, pl.lng, coalesce(b.lat, bp.lat), coalesce(b.lng, bp.lng)), 1, i.created_at, null
          from app.source_item i join app.source_business b on b.id = i.business_id join app.place bp on bp.id = b.place_id join app.account o on o.id = b.account_id
         where i.category_id = c.category_id and b.listed and b.opted_out_at is null and b.claimed_at is not null and b.account_id <> c.renter_id and o.suspended_at is null and o.deleted_at is null and not app.is_placeholder_email(o.email)
      ) s
      where not exists (select 1 from app.item_ask x where x.chain_id = c.chain_id and x.lister_id = s.lister_id)
        and (s.place_id = c.place_id or s.km <= coalesce(app.setting_int('chase_radius_km'), 50))
      order by dearer, (s.place_id = c.place_id) desc, s.km nulls last, s.rank, s.at desc
      limit 25
    loop
      if cand.dearer then v_dearer := cand; v_ask := true; exit; end if;
      if cand.kind = 'listing' then
        begin
          v := app.rental_create(jsonb_build_object('slug', cand.slug, 'account_id', c.renter_id, 'start', c.start_date, 'end', c.end_date, 'how', 'request', 'message', coalesce(c.message, 'We asked you because the first lister has not answered yet.')));
        exception when others then continue;   -- not free, closed or too short: the next nearest
        end;
        insert into app.item_ask (chain_id, hop, renter_id, lister_id, listing_id, request_id, category_id, place_id, start_date, end_date, message, due_at)
        values (c.chain_id, c.hop + 1, c.renter_id, cand.lister_id, cand.id, (v ->> 'id')::uuid, c.category_id, cand.place_id, c.start_date, c.end_date, c.message, app.waking_add(p_now, v_wait)) returning * into v_new;
        v_notices := v_notices || jsonb_build_object('code', 'lister_rent_request_new', 'to', jsonb_build_array(v ->> 'lister_email'), 'data', v);
      else
        insert into app.item_ask (chain_id, hop, renter_id, lister_id, item_id, category_id, place_id, start_date, end_date, message, due_at)
        values (c.chain_id, c.hop + 1, c.renter_id, cand.lister_id, cand.id, c.category_id, cand.place_id, c.start_date, c.end_date, c.message, app.waking_add(p_now, v_wait)) returning * into v_new;
        v_notices := v_notices || app.item_ask_notify(v_new.id);
      end if;
      v_notices := v_notices || jsonb_build_object('code', 'renter_request_passed', 'to', jsonb_build_array(r.email),
        'data', jsonb_build_object('renter_first', app.first_name(r.name), 'first_title', v_first, 'title', cand.title, 'start_date', c.start_date, 'end_date', c.end_date, 'request_id', v_new.request_id, 'url', '/account/leads'));
      perform app.act('request', 'No answer yet, so ' || cand.title || ' was asked (step ' || (c.hop + 1) || ')', '/staff/sourcing', 'chased', 'item_ask', v_new.id::text);
      n_passed := n_passed + 1; v_found := true;
      exit;
    end loop;
    end if;
    continue when v_found;
    if v_ask then
      -- only dearer ones are left: the renter chooses
      update app.ask_chain set ask_listing_id = v_dearer.id, ask_cents = v_dearer.cents, ask_at = p_now where chain_id = c.chain_id;
      v_notices := v_notices || jsonb_build_object('code', 'renter_price_question', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('renter_first', app.first_name(r.name), 'first_title', v_first, 'title', v_dearer.title,
        'price_cents', v_dearer.cents, 'was_cents', ch.base_cents, 'currency', app.base_currency(), 'start_date', c.start_date, 'end_date', c.end_date));
      perform app.push_notify(r.id, null, 'offers', 'May we ask a dearer one?', v_dearer.title || ' costs more a day. Tap to choose.', '/account/leads', 'chain-' || c.chain_id);
      continue;
    end if;
    n_none := n_none + 1;
    update app.item_ask set ended_at = p_now where id = c.id;
    update app.ask_chain set told_none_at = p_now where chain_id = c.chain_id;
    insert into app.todo (title, priority, source, kind, role, url, subject)
    values (left('Nobody left to ask for ' || coalesce(v_first, 'a request') || '. Phone the shops nearby for the renter', 200), 2, 'request', 'lead_chase', 'support', '/staff/sourcing', 'chase:' || c.chain_id) on conflict do nothing;
    v_notices := v_notices || jsonb_build_object('code', 'renter_none_left', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('renter_first', app.first_name(r.name), 'first_title', v_first, 'start_date', c.start_date, 'end_date', c.end_date));
  end loop;
  if n_passed > 0 or n_none > 0 then perform app.live_bump(array['leads', 'requests']); end if;
  return jsonb_build_object('passed', n_passed, 'none_left', n_none, 'notices', v_notices);
end $$;

-- the renter's own hand on it: stop asking others, cancel everywhere, answer the price question
create function app.api_ask_chain_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare k app.ask_chain; a record; v_do text := p ->> 'do';
begin
  select * into k from app.ask_chain where chain_id = app.uuid_of(p, 'chain_id') and renter_id = app.uuid_of(p, 'account_id');
  if k.chain_id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('ask-chain:' || k.chain_id));
  if v_do = 'stop' then update app.ask_chain set stopped_at = coalesce(stopped_at, now()), ask_listing_id = null, ask_at = null where chain_id = k.chain_id;
  elsif v_do = 'cancel' then
    update app.ask_chain set stopped_at = coalesce(stopped_at, now()), ask_listing_id = null, ask_at = null where chain_id = k.chain_id;
    for a in select x.* from app.item_ask x where x.chain_id = k.chain_id and x.status in ('waiting', 'passed', 'talking') loop
      if a.request_id is not null and exists (select 1 from app.rent_request where id = a.request_id and status in ('new', 'needs_info', 'offered')) then perform app.rent_request_cancel(a.request_id, k.renter_id); end if;
    end loop;
    update app.item_ask set status = 'stopped', ended_at = now() where chain_id = k.chain_id and status in ('waiting', 'passed', 'talking');
    update app.todo set done_at = now() where done_at is null and subject in ('chase:' || k.chain_id, 'ask:' || k.chain_id);
  elsif v_do in ('price_yes', 'price_no') then
    if k.ask_listing_id is null then raise exception 'There is no question waiting on this request.' using errcode = 'P0001'; end if;
    update app.ask_chain set any_price = v_do = 'price_yes', stopped_at = case when v_do = 'price_no' then now() end, ask_listing_id = null, ask_cents = null, ask_at = null where chain_id = k.chain_id;
  else raise exception 'Choose what to do with the request.' using errcode = 'P0001'; end if;
  perform app.live_bump(array['leads', 'requests']);
  return jsonb_build_object('ok', true);
end $$;

-- ===== answers =====
create or replace function app.item_ask_answer(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.item_ask; i app.source_item; b app.source_business; r app.account; v_note text := nullif(left(app.mask_contact(btrim(coalesce(p ->> 'note', ''))), 2000), ''); v_do text := p ->> 'action'; v_cents integer; v_start date; v_end date;
begin
  perform pg_advisory_xact_lock(hashtext('ask-chain:' || (select chain_id from app.item_ask where id = app.uuid_of(p, 'id'))));
  select * into a from app.item_ask where id = app.uuid_of(p, 'id') and lister_id = app.uuid_of(p, 'account_id') for update;
  if a.id is null or a.item_id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if a.status = 'taken' then raise exception 'Another lister said yes first. This request is taken.' using errcode = 'P0001'; end if;
  if a.status not in ('waiting', 'passed') then raise exception 'This request was already answered.' using errcode = 'P0001'; end if;
  if v_do is null or v_do not in ('yes', 'no', 'offer') then raise exception 'Choose yes or no.' using errcode = 'P0001'; end if;
  if v_do = 'offer' then
    begin
      v_cents := round(nullif(regexp_replace(coalesce(p ->> 'price', ''), '[$,\s]', '', 'g'), '')::numeric * 100)::integer; v_start := nullif(p ->> 'start', '')::date; v_end := nullif(p ->> 'end', '')::date;
    exception when others then raise exception 'Check the price and the dates.' using errcode = 'P0001'; end;
    if v_start = a.start_date and coalesce(v_end, a.end_date) = a.end_date then v_start := null; v_end := null; end if;
    if v_cents is null and v_start is null and v_end is null then raise exception 'Write a price or other days, or say yes.' using errcode = 'P0001'; end if;
    if v_cents is not null and v_cents not between 100 and 50000000 then raise exception 'Enter a price for the whole rental of at least 1 dollar.' using errcode = 'P0001'; end if;
    if v_start is not null or v_end is not null then
      v_start := coalesce(v_start, a.start_date); v_end := coalesce(v_end, a.end_date);
      if v_end < v_start or v_start < (now() at time zone 'America/Toronto')::date then raise exception 'Choose days from today on, the last day on or after the first.' using errcode = 'P0001'; end if;
    end if;
  end if;
  update app.item_ask set status = case v_do when 'yes' then 'answered' when 'offer' then 'talking' else 'declined' end, answered_at = now(), note = v_note, offer_cents = v_cents, offer_start = v_start, offer_end = v_end,
    ended_at = case when v_do = 'yes' then null else ended_at end where id = a.id returning * into a;
  if v_do = 'yes' then perform app.chain_close(a.chain_id, a.id); end if;
  perform app.live_bump(array['leads']);
  if v_do = 'no' then return jsonb_build_object('status', a.status, 'notices', '[]'::jsonb); end if;
  select * into i from app.source_item where id = a.item_id; select * into b from app.source_business where id = i.business_id; select * into r from app.account where id = a.renter_id;
  perform app.push_notify(r.id, null, 'offers', case when v_do = 'yes' then 'A shop said yes' else 'A shop made you an offer' end, b.name || ' answered about ' || i.title || '.', '/account/leads', 'ask-' || a.id);
  return jsonb_build_object('status', a.status, 'notices', jsonb_build_array(jsonb_build_object('code', case when v_do = 'yes' then 'renter_lead_answered' else 'renter_lead_offer' end, 'to', jsonb_build_array(r.email),
    'data', jsonb_build_object('renter_first', app.first_name(r.name), 'business', b.name, 'slug', b.slug, 'title', i.title, 'start_date', coalesce(a.offer_start, a.start_date), 'end_date', coalesce(a.offer_end, a.end_date), 'price_cents', a.offer_cents, 'currency', app.base_currency(), 'note', coalesce(v_note, '')))));
end $$;

-- the renter answers a shop's price or dates
create function app.api_item_ask_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.item_ask; b app.source_business; o app.account; r app.account; v_yes boolean := coalesce((p ->> 'accept')::boolean, false);
begin
  perform pg_advisory_xact_lock(hashtext('ask-chain:' || (select chain_id from app.item_ask where id = app.uuid_of(p, 'id'))));
  select * into a from app.item_ask where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') for update;
  if a.id is null or a.item_id is null or a.status <> 'talking' then raise exception 'There is no offer waiting on this request.' using errcode = 'P0001'; end if;
  update app.item_ask set status = case when v_yes then 'answered' else 'declined' end where id = a.id;
  if v_yes then perform app.chain_close(a.chain_id, a.id); end if;
  perform app.live_bump(array['leads']);
  select x.* into b from app.source_business x join app.source_item i on i.business_id = x.id where i.id = a.item_id; select * into o from app.account where id = a.lister_id; select * into r from app.account where id = a.renter_id;
  return jsonb_build_object('status', case when v_yes then 'answered' else 'declined' end, 'notices', case when b.claimed_at is null or app.is_placeholder_email(o.email) then '[]'::jsonb else jsonb_build_array(jsonb_build_object('code', 'lister_offer_decided', 'to', jsonb_build_array(o.email),
    'data', jsonb_build_object('role', 'lister', 'yes', v_yes, 'renter_first', app.first_name(r.name), 'title', (select title from app.source_item where id = a.item_id), 'start_date', coalesce(a.offer_start, a.start_date), 'end_date', coalesce(a.offer_end, a.end_date), 'price_cents', a.offer_cents, 'currency', app.base_currency()))) end);
end $$;

-- staff phoned a shop for the renter and write down its answer
create function app.d_lead_call(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare k app.ask_chain; a0 app.item_ask; a app.item_ask; i app.source_item; b app.source_business; r app.account; v_yes boolean := p ->> 'answer' = 'yes'; v_note text := nullif(left(app.mask_contact(btrim(coalesce(p ->> 'note', ''))), 2000), '');
begin
  if coalesce(p ->> 'answer', '') not in ('yes', 'no') then raise exception 'Choose what the shop said.' using errcode = 'P0001'; end if;
  select * into k from app.ask_chain where chain_id = app.uuid_of(p, 'chain_id');
  select * into i from app.source_item where id = app.uuid_of(p, 'item_id'); select * into b from app.source_business where id = i.business_id;
  if k.chain_id is null or i.id is null or b.opted_out_at is not null or not b.listed then raise exception 'That request or shop was not found.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('ask-chain:' || k.chain_id));
  if exists (select 1 from app.item_ask where chain_id = k.chain_id and status in ('answered', 'stopped')) then raise exception 'This request already has an answer.' using errcode = 'P0001'; end if;
  select * into a0 from app.item_ask where chain_id = k.chain_id order by hop limit 1;
  select * into a from app.item_ask where chain_id = k.chain_id and item_id = i.id;
  if a.id is null then
    insert into app.item_ask (chain_id, hop, renter_id, lister_id, item_id, category_id, place_id, start_date, end_date, message, due_at, status)
      select k.chain_id, max(hop) + 1, k.renter_id, b.account_id, i.id, i.category_id, b.place_id, a0.start_date, a0.end_date, a0.message, now(), 'passed' from app.item_ask where chain_id = k.chain_id returning * into a;
    -- the newest step carries the chain: an ended chain stays ended
    update app.item_ask set ended_at = (select max(x.ended_at) from app.item_ask x where x.chain_id = k.chain_id) where id = a.id;
  end if;
  update app.item_ask set status = case when v_yes then 'answered' else 'declined' end, by_phone = true, answered_at = now(), note = v_note where id = a.id;
  perform app.act('request', b.name || ' said ' || (p ->> 'answer') || ' by phone', '/staff/sourcing', 'phoned', 'item_ask', a.id::text);
  perform app.live_bump(array['leads', 'sourcing']);
  if not v_yes then return jsonb_build_object('ok', true, 'notices', '[]'::jsonb); end if;
  perform app.chain_close(k.chain_id, a.id);
  select * into r from app.account where id = k.renter_id;
  perform app.push_notify(r.id, null, 'offers', 'A shop said yes', b.name || ' can do your days.', '/account/leads', 'ask-' || a.id);
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(jsonb_build_object('code', 'renter_lead_answered', 'to', jsonb_build_array(r.email),
    'data', jsonb_build_object('renter_first', app.first_name(r.name), 'business', b.name, 'slug', b.slug, 'title', i.title, 'start_date', a.start_date, 'end_date', a.end_date, 'note', coalesce(v_note, '')))));
end $$;

-- ===== the leads page =====
alter table app.source_item add column if not exists listing_id uuid references app.listing(id) on delete set null;
create index if not exists source_item_listing on app.source_item (listing_id);
create function app.lead_minutes(p_lister uuid) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select (percentile_cont(0.5) within group (order by m))::integer from (
    select extract(epoch from answered_at - created_at) / 60.0 as m from app.rent_request where lister_id = p_lister and answered_at is not null and answered_by = 'lister' and created_at > now() - interval '90 days'
    union all select extract(epoch from answered_at - created_at) / 60.0 from app.item_ask where lister_id = p_lister and item_id is not null and answered_at is not null and not by_phone and created_at > now() - interval '90 days') x $$;

create or replace function app.leads_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with me as (select app.uuid_of(p, 'account_id') as id),
  shop as (select b.* from app.source_business b, me where b.account_id = me.id order by b.claimed_at nulls last, b.imported_at limit 1),
  asks as (select * from (
      select a.id, 'ask' as kind, a.status, i.title, a.start_date, a.end_date, a.renter_id, a.message, a.created_at, null::uuid as request_id, a.status in ('waiting', 'passed') as can_answer, a.offer_cents::bigint as cents,
        -- no price on a shop's item: what similar listings charge a day, times the days
        (select (percentile_cont(0.5) within group (order by app.to_base(l.price_day_cents, app.listing_currency(l))))::bigint * (a.end_date - a.start_date + 1) from app.listing l where l.category_id = a.category_id and l.status = 'published' and l.price_day_cents is not null) as about_cents,
        a.offer_start, a.offer_end, a.answered_at
        from app.item_ask a join app.source_item i on i.id = a.item_id, me where a.lister_id = me.id
      union all
      select q.id, 'request', case when q.status = 'new' then 'waiting' when q.status in ('needs_info', 'offered') then 'talking' when q.status = 'declined' then 'declined' when x.status = 'taken' then 'taken' when q.status in ('cancelled', 'expired') then 'stopped' else 'answered' end,
        l.title, q.start_date, q.end_date, q.renter_id, (select m.body from app.rent_request_message m where m.request_id = q.id and m.from_role = 'renter' order by m.at limit 1), q.created_at, q.id, q.status in ('new', 'needs_info'), q.lister_earnings_cents, null, null, null, q.answered_at
        from app.rent_request q join app.listing l on l.id = q.listing_id left join app.item_ask x on x.request_id = q.id, me where q.lister_id = me.id) s order by (can_answer) desc, created_at desc limit 100)
  select jsonb_build_object(
    'business', (select jsonb_build_object('name', b.name, 'slug', b.slug, 'claimed', b.claimed_at is not null, 'items', (select count(*) from app.source_item i where i.business_id = b.id)) from shop b),
    'summary', (select jsonb_build_object('waiting', count(*) filter (where can_answer), 'answered', count(*) filter (where status = 'answered'), 'missed', count(*) filter (where status in ('taken', 'passed')),
        'could_earn_cents', coalesce(sum(coalesce(cents, about_cents)) filter (where can_answer), 0), 'about', coalesce(bool_or(cents is null) filter (where can_answer), false), 'currency', app.base_currency(), 'minutes', (select app.lead_minutes(me.id) from me)) from asks),
    'finish', coalesce((select jsonb_agg(f order by f ->> 'title') from (
        select jsonb_build_object('item_id', i.id, 'listing_id', l.id, 'title', i.title, 'needs', case when l.id is null then '["a price", "photos"]'::jsonb else to_jsonb(app.listing_missing(l.id)) end) as f
          from app.source_item i join shop b on b.id = i.business_id left join app.listing l on l.id = i.listing_id and l.status <> 'archived' where l.id is null or l.status in ('draft', 'photos_needed')
        union all
        select jsonb_build_object('item_id', null, 'listing_id', l.id, 'title', coalesce(nullif(l.title, ''), 'Untitled item'), 'needs', to_jsonb(app.listing_missing(l.id))) from app.listing l, me
         where l.account_id = me.id and l.status in ('draft', 'photos_needed') and not exists (select 1 from app.source_item i where i.listing_id = l.id)) s), '[]'::jsonb),
    'to_me', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'status', a.status, 'title', a.title, 'start_date', a.start_date, 'end_date', a.end_date, 'renter_first', app.first_name(r.name), 'message', a.message, 'created_at', a.created_at,
        'request_id', a.request_id, 'can_answer', a.can_answer, 'earn_cents', coalesce(a.cents, a.about_cents), 'about', a.cents is null, 'offer_start', a.offer_start, 'offer_end', a.offer_end) order by a.can_answer desc, a.created_at desc) from asks a join app.account r on r.id = a.renter_id), '[]'::jsonb),
    'from_me', coalesce((select jsonb_agg(c order by c ->> 'created_at' desc) from (
        select jsonb_build_object('chain_id', k.chain_id, 'created_at', min(a.created_at), 'title', (array_agg(coalesce(l.title, i.title || ' at ' || b.name) order by a.hop))[1], 'start_date', min(a.start_date), 'end_date', min(a.end_date),
          'state', case when bool_or(a.status = 'answered') then 'answered' when bool_or(a.status = 'talking') then 'talking' when k.ask_listing_id is not null then 'price' when k.stopped_at is not null or bool_or(a.status = 'stopped') then 'stopped' when bool_or(a.ended_at is not null) then 'ended' else 'asking' end,
          'open', bool_or(a.status in ('waiting', 'passed', 'talking')) and not bool_or(a.status = 'answered'), 'stopped', k.stopped_at is not null, 'passing', coalesce(app.setting_bool('chase_on'), false),
          'price', case when k.ask_listing_id is not null then jsonb_build_object('title', (select title from app.listing where id = k.ask_listing_id), 'slug', (select slug from app.listing where id = k.ask_listing_id), 'cents', k.ask_cents, 'was_cents', k.base_cents, 'currency', app.base_currency()) end,
          'steps', jsonb_agg(jsonb_build_object('id', a.id, 'status', a.status, 'hop', a.hop, 'title', coalesce(l.title, i.title || ' at ' || b.name), 'note', a.note, 'created_at', a.created_at, 'request_id', a.request_id, 'item_id', a.item_id, 'shop', b.slug,
             'joined', b.id is null or b.claimed_at is not null, 'offer_cents', a.offer_cents, 'offer_start', a.offer_start, 'offer_end', a.offer_end, 'currency', app.base_currency()) order by a.hop)) as c
          from (select k0.* from app.ask_chain k0, me where k0.renter_id = me.id order by k0.created_at desc limit 40) k join app.item_ask a on a.chain_id = k.chain_id
          left join app.listing l on l.id = a.listing_id left join app.source_item i on i.id = a.item_id left join app.source_business b on b.id = i.business_id
         group by k.chain_id, k.stopped_at, k.ask_listing_id, k.ask_cents, k.base_cents) s), '[]'::jsonb)) $$;

-- "finish this item": a listing draft with the name, category and town filled in; asked again it opens the same draft
create function app.api_lead_item_start(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.source_item; b app.source_business; v uuid;
begin
  select x.* into i from app.source_item x join app.source_business y on y.id = x.business_id where x.id = app.uuid_of(p, 'item_id') and y.account_id = app.uuid_of(p, 'account_id') and y.claimed_at is not null for update of x;
  if i.id is null then raise exception 'That item was not found.' using errcode = 'P0001'; end if;
  select * into b from app.source_business where id = i.business_id;
  select id into v from app.listing where id = i.listing_id and status <> 'archived';
  if v is null then
    insert into app.listing (account_id, title, category_id, place_id) values (b.account_id, i.title, i.category_id, b.place_id) returning id into v;
    update app.source_item set listing_id = v where id = i.id;
  end if;
  return jsonb_build_object('id', v);
end $$;

-- ===== invitations =====
alter table app.source_claim_mail
  add column found_url text check (found_url ~ '^https?://' and length(found_url) <= 500),   -- the shop's own public page that shows the address
  add column no_solicit boolean,                                                                -- that page asks for no commercial email (empty: not read)
  add column remove_key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') unique; -- the unsubscribe link: never expires
create function app.source_mail_fact(p_business uuid, p_email text, p_url text, p_no_solicit boolean) returns void language sql security definer set search_path = app, pg_temp as $$
  insert into app.source_claim_mail (business_id, to_email, found_url, no_solicit) select b.id, lower(btrim(p_email)), p_url, p_no_solicit from app.source_business b
     where b.id = p_business and b.claimed_at is null and b.opted_out_at is null and lower(btrim(p_email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'
  on conflict (business_id) do update set to_email = excluded.to_email, found_url = excluded.found_url, no_solicit = excluded.no_solicit where source_claim_mail.status = 'held' $$;
-- why a held invitation may not go; empty: it is ready
create function app.invite_block(m app.source_claim_mail) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select case when b.opted_out_at is not null then 'removed' when b.claimed_at is not null then 'claimed' when not b.listed then 'hidden'
    when m.found_url is null then 'no public page with the address on record' when m.no_solicit is null then 'the page was not read for a note' when m.no_solicit then 'the page asks for no commercial email'
    when m.to_email ~ '^(no-?reply|donotreply|privacy|abuse|postmaster)@' then 'not an address for enquiries'
    when exists (select 1 from app.email_suppression s where s.address = lower(m.to_email)) then 'the address asked for no email' end
  from app.source_business b where b.id = m.business_id $$;
create function app.invite_counts() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with m as (select c.*, app.invite_block(c) as why, b.claimed_at, b.opted_out_at from app.source_claim_mail c join app.source_business b on b.id = c.business_id)
  select jsonb_build_object('on', coalesce(app.setting_bool('sourced_claim_email_on'), false), 'cap', app.setting_int('invite_daily_cap'), 'address', coalesce(app.setting('invite_mail_address') #>> '{}', ''),
    'today', (select count(*) from m where status = 'queued' and (released_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date),
    'ready', count(*) filter (where status = 'held' and why is null), 'held', count(*) filter (where status = 'held' and why is not null and why not in ('claimed', 'removed')),
    'sent', count(*) filter (where status = 'queued'), 'claimed', (select count(*) from app.source_business where claimed_at is not null), 'removed', (select count(*) from app.source_business where opted_out_at is not null),
    'no_email', (select count(*) from app.source_business b where b.listed and b.claimed_at is null and b.opted_out_at is null and not exists (select 1 from app.source_claim_mail c where c.business_id = b.id)),
    'why', coalesce((select jsonb_agg(jsonb_build_object('why', why, 'n', n) order by n desc) from (select why, count(*) n from m where status = 'held' and why is not null and why not in ('claimed', 'removed') group by why) w), '[]'::jsonb),
    'sample', (select jsonb_build_object('business', b.name, 'place', pl.name, 'kinds', (select count(*) from app.source_item i where i.business_id = b.id), 'found_url', x.found_url)
                 from m x join app.source_business b on b.id = x.business_id join app.place pl on pl.id = b.place_id where x.status = 'held' order by (x.why is null) desc, x.created_at limit 1)) from m $$;
-- how the passing on goes, and the shops staff can phone for a renter who has no answer
create function app.chase_counts() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('asked', count(distinct chain_id) filter (where hop = 0), 'passed_on', count(*) filter (where hop > 0 and not by_phone), 'answered', count(distinct chain_id) filter (where status = 'answered'), 'waiting', count(distinct chain_id) filter (where status in ('waiting', 'talking')),
    'calls', coalesce((select jsonb_agg(x order by x ->> 'created_at' desc) from (
      select jsonb_build_object('chain_id', a.chain_id, 'created_at', a.created_at, 'renter_first', app.first_name(r.name), 'title', coalesce(l.title, i.title), 'start_date', a.start_date, 'end_date', a.end_date, 'message', a.message, 'request_id', a.request_id,
        'shops', coalesce((select jsonb_agg(s) from (select si.id as item_id, si.title, sb.name, sb.phone, sb.slug, round(app.km_between(pl.lat, pl.lng, coalesce(sb.lat, sp.lat), coalesce(sb.lng, sp.lng)))::integer as km
            from app.source_item si join app.source_business sb on sb.id = si.business_id join app.place sp on sp.id = sb.place_id
           where si.category_id = a.category_id and sb.listed and sb.opted_out_at is null and sb.claimed_at is null and sb.phone is not null and (sb.place_id = a.place_id or app.km_between(pl.lat, pl.lng, coalesce(sb.lat, sp.lat), coalesce(sb.lng, sp.lng)) <= coalesce(app.setting_int('chase_radius_km'), 50))
             and not exists (select 1 from app.item_ask y where y.chain_id = a.chain_id and y.item_id = si.id and y.status = 'declined')
           order by (si.id = a.item_id) desc nulls last, app.km_between(pl.lat, pl.lng, coalesce(sb.lat, sp.lat), coalesce(sb.lng, sp.lng)) nulls last limit 5) s), '[]'::jsonb)) as x
        from app.item_ask a join app.account r on r.id = a.renter_id join app.place pl on pl.id = a.place_id left join app.listing l on l.id = a.listing_id left join app.source_item i on i.id = a.item_id
       where a.hop = 0 and exists (select 1 from app.todo t where t.done_at is null and t.subject in ('chase:' || a.chain_id, 'ask:' || a.chain_id))
         and not exists (select 1 from app.item_ask y where y.chain_id = a.chain_id and y.status in ('answered', 'stopped')) order by a.created_at desc limit 20) z), '[]'::jsonb)) from app.item_ask $$;
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, $a$    'notes', coalesce($a$, $b$    'invites', app.invite_counts(), 'requests', app.chase_counts(),
    'notes', coalesce($b$);

create or replace function app.source_claim_release(p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare m record; v_token text; v_notices jsonb := '[]'::jsonb; c jsonb := app.invite_counts(); v_room integer;
begin
  if not (c ->> 'on')::boolean or length(btrim(c ->> 'address')) < 15 then
    return jsonb_build_object('notices', '[]'::jsonb, 'held', (select count(*) from app.source_claim_mail where status = 'held'), 'stopped', case when (c ->> 'on')::boolean then 'the mailing address is empty' else 'off' end);
  end if;
  v_room := greatest(least(coalesce((c ->> 'cap')::integer, 25) - (c ->> 'today')::integer, coalesce((p ->> 'limit')::integer, 25), 100), 0);
  for m in select x.business_id, x.to_email, x.found_url, x.remove_key, b.name, pl.name as place, (select count(*) from app.source_item i where i.business_id = b.id) as items
             from app.source_claim_mail x join app.source_business b on b.id = x.business_id join app.place pl on pl.id = b.place_id
            where x.status = 'held' and app.invite_block(x) is null
            -- a shop a renter is waiting for comes first
            order by exists (select 1 from app.item_ask a join app.source_item i on i.id = a.item_id where i.business_id = b.id and a.status in ('waiting', 'passed')) desc, x.created_at limit v_room for update of x skip locked loop
    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update app.source_business set claim_token_hash = app.token_hash(v_token), claim_token_expires_at = now() + interval '30 days' where id = m.business_id;
    update app.source_claim_mail set status = 'queued', released_at = now() where business_id = m.business_id;
    v_notices := v_notices || jsonb_build_object('code', 'business_claim_invite', 'to', jsonb_build_array(m.to_email),
      'data', jsonb_build_object('business', m.name, 'place', m.place, 'kinds', m.items, 'token', v_token, 'remove', m.remove_key, 'found_url', m.found_url, 'address', c ->> 'address'));
  end loop;
  return jsonb_build_object('notices', v_notices, 'held', (select count(*) from app.source_claim_mail where status = 'held'));
end $$;

create function app.source_by_remove_key(p_key text) returns app.source_business language sql stable security definer set search_path = app, pg_temp as $$
  select b.* from app.source_business b join app.source_claim_mail m on m.business_id = b.id where m.remove_key = p_key $$;
create or replace function app.source_claim_peek(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select case when b.id is null then null else jsonb_build_object('business', b.name, 'place', (select name from app.place where id = b.place_id), 'can_claim', b.can_claim,
    'items', (select coalesce(jsonb_agg(i.title order by i.title), '[]'::jsonb) from app.source_item i where i.business_id = b.id)) end
  from (select x.id, x.name, x.place_id, true as can_claim from app.source_by_token(p ->> 'token') x where x.id is not null
        union all select x.id, x.name, x.place_id, false from app.source_by_remove_key(p ->> 'token') x where x.id is not null and x.opted_out_at is null) b limit 1 $$;
-- the removal link works for good, also when pressed twice. A claimed shop stays (it signs in): its address gets no more invitations.
create or replace function app.source_opt_out(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business; v_mail text;
begin
  b := app.source_by_token(p ->> 'token');
  if b.id is null then b := app.source_by_remove_key(p ->> 'token'); end if;
  if b.id is null then raise exception 'This link has expired. Write to us and we will remove the business by hand.' using errcode = 'P0001'; end if;
  v_mail := lower(coalesce((select m.to_email from app.source_claim_mail m where m.business_id = b.id), b.email));
  insert into app.email_suppression (address, reason) select x, 'unsubscribe' from unnest(array[v_mail, lower(b.email)]) x where x is not null on conflict do nothing;
  if b.claimed_at is not null or b.opted_out_at is not null then return jsonb_build_object('ok', true, 'business', b.name); end if;
  update app.source_business set opted_out_at = now(), claim_token_hash = null where id = b.id;
  update app.source_claim_mail set status = 'opted_out' where business_id = b.id;
  update app.item_ask set status = 'declined', answered_at = now(), note = 'This business left Ajar.' where item_id in (select id from app.source_item where business_id = b.id) and status in ('waiting', 'passed', 'talking');
  perform app.act('account', b.name || ' asked to be removed from Ajar', '/staff/sourcing', 'opted_out', 'source_business', b.id::text);
  return jsonb_build_object('ok', true, 'business', b.name);
end $$;
-- the requests a shop already had are its leads the day it claims; its member list shows them, and the wait starts now
select pg_temp.patch_fn('app.source_claim(jsonb)'::regprocedure, $a$  insert into app.account_update$a$, $b$  update app.item_ask set due_at = greatest(due_at, app.waking_add(now(), coalesce(app.setting_int('chase_wait_minutes'), 60))) where lister_id = b.account_id and status = 'waiting' and item_id is not null;
  insert into app.account_update$b$);

-- a person in the GTA may ask for a boat too
select pg_temp.patch_fn('app.api_wanted_create(jsonb)'::regprocedure, $a$  if v_cat is not null and v_place is not null and app.region_routed(v_cat, v_place) then raise exception '% in the Greater Toronto Area is on %, not on Ajar.', (select name from app.category where id = v_cat), (select site from app.region_route where category_id = v_cat and region = 'gta') using errcode = 'P0001'; end if;
$a$, '');

-- 0140 (the shops' own websites) adds what each site says: the page with the address, a note against email, and single items
-- (source_item.ref) beside the kinds. Where it is in, the functions above use it; both migrations stand on their own.
do $do$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'app' and table_name = 'source_business' and column_name = 'site_email_url') then return; end if;
  perform pg_temp.patch_fn('app.invite_block(app.source_claim_mail)'::regprocedure, 'when m.found_url is null', 'when b.no_solicit then ''the page asks for no commercial email'' when coalesce(m.found_url, b.site_email_url) is null');
  perform pg_temp.patch_fn('app.invite_block(app.source_claim_mail)'::regprocedure, 'when m.no_solicit is null', 'when m.no_solicit is null and b.site_state is distinct from ''ok''');
  perform pg_temp.patch_fn('app.invite_counts()'::regprocedure, '''found_url'', x.found_url', '''found_url'', coalesce(x.found_url, b.site_email_url)');
  perform pg_temp.patch_fn('app.invite_counts()'::regprocedure, 'where i.business_id = b.id)', 'where i.business_id = b.id and i.ref is null)');
  perform pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, 'x.found_url,', 'coalesce(x.found_url, b.site_email_url) as found_url,');
  perform pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, 'where i.business_id = b.id) as items', 'where i.business_id = b.id and i.ref is null) as items');
  perform pg_temp.patch_fn('app.source_claim_peek(jsonb)'::regprocedure, 'where i.business_id = b.id)) end', 'where i.business_id = b.id and i.ref is null), ''stock'', (select stock_n from app.source_business where id = b.id)) end');
  perform pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'where i.category_id = c.category_id and b.listed', 'where i.category_id = c.category_id and i.ref is null and b.listed');
  perform pg_temp.patch_fn('app.chase_counts()'::regprocedure, 'where si.category_id = a.category_id and sb.listed', 'where si.category_id = a.category_id and (si.ref is null or si.id = a.item_id) and sb.listed');
  perform pg_temp.patch_fn('app.leads_mine(jsonb)'::regprocedure, 'where i.business_id = b.id)) from shop b)', 'where i.business_id = b.id and i.ref is null)) from shop b)');
  perform pg_temp.patch_fn('app.leads_mine(jsonb)'::regprocedure, 'where l.id is null or l.status in (''draft'', ''photos_needed'')', 'where i.ref is null and (l.id is null or l.status in (''draft'', ''photos_needed''))');
end $do$;

insert into app.api_allow (name) values ('ask_chain_do'), ('item_ask_decide'), ('lead_item_start');
insert into app.door_allow (call, name) values ('staff_do', 'lead_call');
insert into app.door_area (name, area) values ('lead_call', 'listings') on conflict do nothing;
insert into app.door_role (name, roles) values ('lead_call', '{support,marketing}');
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('waking_add', 'chain_close', 'rent_request_chain', 'api_ask_chain_do', 'api_item_ask_decide', 'd_lead_call', 'lead_minutes', 'api_lead_item_start', 'source_mail_fact', 'invite_block', 'invite_counts', 'chase_counts', 'source_by_remove_key') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text ~ '^app\.(api|d)_' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

-- on, from this moment on: the automatic steps reach members and claimed shops only (db/tests/99_zz_sourcing_chase.sql proves it)
update app.setting set value = 'true', updated_at = now(), label = 'Unanswered requests: pass them on to members and claimed shops (requests sent after this is turned on)' where key = 'chase_on';
update app.schema_marker set version = 142, applied_at = now();
