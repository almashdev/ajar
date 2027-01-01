-- 0256 Emails at the right moment (REQ-150): a confirmation to everyone who leaves contact details, a follow-up and an expiry
-- reminder for an offer, a lister who takes an offer back, start reminders with the place and the person, balances asked for again
-- with a daily list for Finance, lister decisions with a reason, bank details for a waiting payout, notice of fee and terms changes,
-- a weekly lister summary, rent again and new listings for members who said yes to offers, and an alert that repeats while nobody
-- took a request or a lead. Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_carry_emails.sql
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

-- ---- tables
-- locks-ok: the tables altered here are small and the setting updated is one row
-- one row for each thing said, so nothing is said twice
create table app.notice_once (
  code  text not null check (length(code) between 3 and 80),
  key   text not null check (length(key) between 1 and 300),
  email text check (length(email) <= 254),
  at    timestamptz not null default now(),
  primary key (code, key)
);
create index notice_once_email on app.notice_once (email, at) where email is not null;
-- a change of the lister commission: planned for a day, or already in use
create table app.fee_change (
  id           uuid primary key default gen_random_uuid(),
  scope        text not null check (scope in ('default', 'category', 'lister')),
  ref          text not null default '' check (length(ref) <= 80),
  bps          integer check (bps between 0 and 5000),
  before_bps   integer,
  starts_on    date not null,
  made_by      uuid references app.staff (id) on delete set null,
  created_at   timestamptz not null default now(),
  applied_at   timestamptz,
  cancelled_at timestamptz,
  taken_back   boolean not null default false
);
create unique index fee_change_planned on app.fee_change (scope, ref) where applied_at is null and cancelled_at is null;
create index fee_change_made_by on app.fee_change (made_by);
alter table app.notice_once enable row level security;
alter table app.fee_change enable row level security;
revoke all on app.notice_once, app.fee_change from public, anon, authenticated, service_role;
-- notices published before today are not emailed now
alter table app.terms_notice add column starts_on date, add column mail_listers boolean not null default false;
alter table app.rent_offer drop constraint rent_offer_status_check;
alter table app.rent_offer add constraint rent_offer_status_check check (status in ('open', 'accepted', 'declined', 'expired', 'replaced', 'withdrawn'));

-- ---- settings
insert into app.setting (key, value, label, grp, is_public) values
  ('offer_follow_hours', '4', 'Offers: hours before a renter who has not answered an offer is asked once (0: never)', 'requests', false),
  ('offer_remind_hours', '6', 'Offers: hours before an offer runs out that the renter is reminded (0: never)', 'requests', false),
  ('reminder_second_hours', '3', 'Hours before the start that both sides get the second reminder, in the daytime (0: never)', 'requests', false),
  ('request_untaken_minutes', '120', 'Minutes before a new request nobody answered or took alerts the team', 'requests', false),
  ('untaken_alert_minutes', '30', 'Minutes between alerts while nobody took a new request or a new lead (0: never)', 'requests', false),
  ('balance_chase_days', '3', 'Money owed: days between reminders to a renter (0: never)', 'money', false),
  ('balance_chase_max', '5', 'Money owed: most reminders for one rental', 'money', false),
  ('fee_notice_days', '14', 'Lister commission: days of notice the Fees page suggests before a change starts', 'fees', false),
  ('lister_weekly_on', 'true', 'Listers: a summary on Monday morning, only in a week with rentals or requests', 'notices', false),
  ('rent_again_days', '7', 'Offers by email: days after a rental that the renter is asked to rent again (0: never). Follows the switch of Greetings', 'marketing', false),
  ('new_listings_weekly_on', 'true', 'Offers by email: new listings near a member, once a week. Follows the switch of Greetings', 'marketing', false),
  ('code_remind_days', '3', 'Offers by email: days before a won code runs out that the person is reminded (0: never). Follows the switch of Greetings', 'marketing', false);
update app.setting set value = value || '{"rental_pickup_today": 3, "renter_offer_expiring": 6, "renter_offer_waiting": 12, "staff_balances_digest": 12}'::jsonb where key = 'mail_late_hours';
insert into app.alert_rule (rule, label, grp, who, tier, topic, enabled, fixed, hint) values
  ('request_untaken', 'Nobody took a new request', 'requests', '{admin,support}', 'urgent', 'requests', true, false, 'The lister has not answered and nobody on the team took it. It repeats until somebody does.'),
  ('lead_untaken', 'Nobody took a new lead', 'leads', '{admin,support,marketing}', 'urgent', 'leads', true, false, 'It repeats until somebody takes the lead or contacts the person.');
insert into app.push_code (code, topic, urgent, why) values
  ('lead_received', null, false, 'an answer to a form, by email; most people who send one have no account'),
  ('renter_offer_waiting', 'offers', false, null), ('renter_offer_expiring', 'offers', false, null), ('renter_offer_withdrawn', 'offers', false, null),
  ('rental_pickup_today', 'reminders', false, null), ('renter_balance_reminder', 'money', false, null),
  ('lister_declined', 'listings', false, null), ('lister_needs_info', 'listings', false, null),
  ('lister_payout_bank_needed', 'payouts', false, null), ('lister_terms_fee_change', 'account', false, null), ('lister_terms_change', 'account', false, null),
  ('lister_weekly_digest', 'news', false, null);

-- ---- helpers
/* true the first time only */
create function app.notice_first(p_code text, p_key text, p_email text default null, p_now timestamptz default now()) returns boolean
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.notice_once (code, key, email, at) values (p_code, p_key, lower(p_email), p_now) on conflict do nothing;
  return found;
end $$;
/* an email that sells something: the switch of Greetings is on, our mailing address is written, the STOP list is known, the person said yes, and
   they got no other one in three days */
create function app.offer_mail_on() returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select enabled from app.greeting_settings), false) and app.text_stops_known() and coalesce(btrim(app.setting('invite_mail_address') #>> '{}'), '') <> '' $$;
create function app.offer_mail_may(p_email text, p_now timestamptz default now()) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select app.offer_mail_on() and app.greeting_may(p_email) and app.email_may_send(p_email, 'marketing') and not exists (select 1 from app.staff s where lower(s.email) = lower(p_email))
     and not exists (select 1 from app.notice_once o where o.email = lower(p_email) and o.code in ('renter_rent_again', 'member_new_listings', 'game_code_ending') and o.at > p_now - interval '3 days') $$;
/* where a rental starts and with whom, for one of its two people. The renter reads the pickup address once it is booked, as on the
   rental page; the other person by first name, never a phone number or an email address */
create function app.start_facts(p_request uuid, p_account uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('with', app.first_name(o.name), 'handoff', q.handoff, 'start_at', q.start_at,
      'place', case when q.status not in ('confirmed', 'active') or q.handoff = 'shipping' then null
        when q.handoff = 'pickup' then nullif(concat_ws(', ', nullif(btrim(l.pickup_address), ''), nullif(btrim(l.pickup_postal), '')), '')
        else nullif(concat_ws(', ', nullif(btrim(q.handoff_address), ''), nullif(btrim(q.handoff_postal), '')), '') end))
    from app.rent_request q join app.listing l on l.id = q.listing_id join app.account o on o.id = case when q.renter_id = p_account then q.lister_id else q.renter_id end
   where q.id = p_request and p_account in (q.renter_id, q.lister_id) $$;
/* what staff write to a person carries our own addresses and number only, or that person's own */
create function app.staff_words_check(p_words text, p_own text[] default '{}') returns void language plpgsql stable security definer set search_path = app, pg_temp as $$
declare r record; v_ours text := right(regexp_replace(coalesce(app.setting('shared_line_e164') #>> '{}', ''), '\D', '', 'g'), 10);
begin
  for r in select lower(m[1]) as x from regexp_matches(coalesce(p_words, ''), '([a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+)', 'gi') m loop
    continue when r.x ~ '@([a-z0-9-]+\.)*ajar\.rent$' or r.x = lower(coalesce(app.setting('support_email') #>> '{}', '')) or r.x = any (select lower(o) from unnest(p_own) o);
    raise exception 'Leave out the address %. Use an Ajar address.', r.x using errcode = 'P0001';
  end loop;
  for r in select right(regexp_replace(m[1], '\D', '', 'g'), 10) as x, m[1] as said from regexp_matches(coalesce(p_words, ''), '((?:\+?1[ .-]?)?\(?\m[2-9]\d{2}\)?[ .-]?[2-9]\d{2}[ .-]?\d{4})\M', 'g') m loop
    continue when r.x = v_ours or r.x = any (select right(regexp_replace(o, '\D', '', 'g'), 10) from unnest(p_own) o);
    raise exception 'Leave out the phone number %. Customers reach us on our own line.', btrim(r.said) using errcode = 'P0001';
  end loop;
end $$;

-- ---- a lister takes an offer back
create function app.rental_offer_withdraw(p_request uuid, p_lister uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; f app.rent_offer; v_note text := nullif(left(app.mask_contact(btrim(coalesce(p_note, ''))), 500), '');
begin
  select * into v from app.rent_request where id = p_request and lister_id = p_lister for update;
  if v.id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  select * into f from app.rent_offer where request_id = v.id and status = 'open' for update;
  if f.id is null or v.status <> 'offered' then raise exception '%', case when v.status in ('accepted', 'confirmed', 'active', 'returned') then 'The renter already said yes. Ask our team if you cannot do it.' else 'There is no open offer on this request.' end using errcode = 'P0001'; end if;
  update app.rent_offer set status = 'withdrawn', decided_at = now() where id = f.id;
  update app.rent_request set status = 'declined', answered_at = now(), answered_by = 'lister' where id = v.id returning * into v;
  if v_note is not null and not app.members_blocked(v.renter_id, v.lister_id) then insert into app.rent_request_message (request_id, from_role, body) values (v.id, 'lister', v_note); else v_note := null; end if;
  update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
  perform app.act('request', 'The lister took back the offer on ' || v.number, '/staff/requests/' || v.id, 'withdrew', 'rent_request', v.id::text);
  perform app.live_bump(array['requests']);
  return jsonb_build_object('status', v.status, 'notices', jsonb_build_array(app.rental_note('renter_offer_withdrawn', v, v.renter_id, jsonb_strip_nulls(jsonb_build_object('note', v_note)))));
end $$;
create function app.api_request_offer_withdraw(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select app.rental_offer_withdraw(app.uuid_of(p, 'id'), app.uuid_of(p, 'account_id'), p ->> 'note') $$;

-- ---- the place and the person in the start reminder
select pg_temp.patch_fn('app.api_tick_rentals(jsonb)'::regprocedure,
  $o$'start_date', r.start_date, 'end_date', r.end_date, 'role', case when a.id = r.renter_id then 'renter' else 'lister' end)))
      from app.account a, app.listing l where a.id in (r.renter_id, r.lister_id) and l.id = r.listing_id);
    perform app.push_notify(x, null, 'reminders', 'Pickup is coming up',$o$,
  $n$'start_date', r.start_date, 'end_date', r.end_date, 'role', case when a.id = r.renter_id then 'renter' else 'lister' end) || app.start_facts(r.id, a.id)))
      from app.account a, app.listing l where a.id in (r.renter_id, r.lister_id) and l.id = r.listing_id);
    perform app.push_notify(x, null, 'reminders', 'Pickup is coming up',$n$);

-- ---- a lister who is declined, or must send more
create or replace function app.d_lister_decide(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; r jsonb; v_note text := nullif(left(btrim(coalesce(p ->> 'note', '')), 1000), ''); v_ask boolean := coalesce((p ->> 'ask')::boolean, false); v_code text;
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  perform app.staff_words_check(v_note);
  select * into a from app.account where id = app.uuid_of(p, 'id');
  if v_ask then
    if a.id is null or a.lister_status <> 'pending' then raise exception 'That lister profile is not waiting for a decision.' using errcode = 'P0001'; end if;
    if coalesce(length(v_note), 0) < 10 then raise exception 'Say what is missing, in a sentence.' using errcode = 'P0001'; end if;
    update app.todo set detail = left('Asked the lister for more: ' || v_note, 1000) where subject = 'lister:' || a.id and done_at is null;
    v_code := 'lister_needs_info'; r := jsonb_build_object('status', 'pending', 'email', a.email, 'name', a.name);
  else
    r := app.lister_decide(a.id, (p ->> 'approve')::boolean);
    if r ->> 'status' = 'rejected' and a.lister_status <> 'rejected' then v_code := 'lister_declined'; end if;
  end if;
  if v_code is null then return r; end if;
  perform app.act('lister', case v_code when 'lister_declined' then 'A lister was not approved and told why' else 'A lister was asked for more' end, '/staff/accounts/' || a.id, case v_code when 'lister_declined' then 'declined' else 'asked' end, 'account', a.id::text);
  return r || jsonb_build_object('notices', jsonb_build_array(jsonb_build_object('code', v_code, 'to', jsonb_build_array(a.email), 'data', jsonb_strip_nulls(jsonb_build_object('first', app.first_name(a.name), 'why', v_note, 'was_approved', case when v_code = 'lister_declined' and a.lister_status = 'approved' then true end)))));
end $$;

-- ---- a booked rental keeps its commission
/* a price of a rental that is booked, at the commission it was booked with. The renter pays the same; only the split can move */
create function app.keep_commission(q app.rent_request, v jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select case when q.commission_bps is null then v else v || jsonb_build_object('commission_bps', q.commission_bps, 'commission_cents', c, 'lister_earnings_cents', (v ->> 'subtotal_cents')::integer - c) end
    from (select (app.price_parts(q, (v ->> 'subtotal_cents')::integer, 0) ->> 'commission')::integer as c) x $$;
-- extra days
select pg_temp.patch_fn('app.extension_quote(app.rent_request,app.listing,date)'::regprocedure, $o$  return v;$o$, $n$  return app.keep_commission(q, v);$n$);
-- the renter said yes and then changes the tip, before paying
select pg_temp.patch_fn('app.rental_price_set(uuid,jsonb)'::regprocedure, $o$  if rq.tip_percent is not null then$o$, $n$  if rq.status not in ('new', 'needs_info', 'offered') then q := app.keep_commission(rq, q); end if;
  if rq.tip_percent is not null then$n$);

-- ---- notice of a fee change
/* every way to change the commission writes it down here, so its listers hear it */
create function app.fee_changed() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v_scope text := case tg_table_name when 'setting' then 'default' when 'category' then 'category' else 'lister' end; v_ref text; v_new integer; v_old integer; r record; v_at timestamptz;
begin
  if coalesce(current_setting('app.fee_planned', true), '') = 'on' then return null; end if;
  if v_scope = 'default' then v_new := (new.value #>> '{}')::numeric * 100; v_old := (old.value #>> '{}')::numeric * 100; v_ref := '';
  else v_new := new.commission_bps; v_old := old.commission_bps; v_ref := new.id::text; end if;
  -- a rate set now takes the place of one that was planned
  update app.fee_change set cancelled_at = now() where scope = v_scope and ref = v_ref and applied_at is null and cancelled_at is null;
  -- a change nobody read about yet (they hear after ten minutes) goes into this one: one email, from the rate they know
  for r in update app.fee_change set cancelled_at = now() where id in (select id from app.fee_change where scope = v_scope and ref = v_ref and applied_at is not null and cancelled_at is null and created_at > now() - interval '10 minutes') returning before_bps, created_at loop
    if v_at is null or r.created_at < v_at then v_old := r.before_bps; v_at := r.created_at; end if;
  end loop;
  -- back where it was: a plan they read about, which the slip took away, is off in words too
  if v_at is not null and v_new is not distinct from v_old then update app.fee_change set taken_back = true where scope = v_scope and ref = v_ref and applied_at is null and cancelled_at > now() - interval '10 minutes'; end if;
  insert into app.fee_change (scope, ref, bps, before_bps, starts_on, made_by, applied_at) values (v_scope, v_ref, v_new, v_old, app.toronto_today(), (select id from app.staff where id = app.me()), now());
  return null;
end $$;
create trigger fee_changed after update of value on app.setting for each row when (new.key = 'lister_commission_percent' and new.value is distinct from old.value) execute function app.fee_changed();
create trigger fee_changed after update of commission_bps on app.category for each row when (new.commission_bps is distinct from old.commission_bps) execute function app.fee_changed();
create trigger fee_changed after update of commission_bps on app.account for each row when (new.commission_bps is distinct from old.commission_bps and new.lister_status <> 'none') execute function app.fee_changed();
/* the day a change starts: null is now */
create function app.fee_from(p jsonb) returns date language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v date;
begin
  begin v := nullif(btrim(coalesce(p ->> 'from', '')), '')::date; exception when others then raise exception 'Check the day the change starts.' using errcode = 'P0001'; end;
  if v > app.toronto_today() + 365 then raise exception 'Choose a day within a year.' using errcode = 'P0001'; end if;
  return case when v > app.toronto_today() then v end;
end $$;
create function app.fee_plan(p_scope text, p_ref text, p_bps integer, p_from date) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_old integer;
begin
  if p_scope = 'default' then v_old := app.setting_int('lister_commission_percent') * 100;
  elsif p_scope = 'category' then select commission_bps into v_old from app.category where id = p_ref; else select commission_bps into v_old from app.account where id = p_ref::uuid; end if;
  if p_scope <> 'default' and not found then raise exception 'That was not found.' using errcode = 'P0001'; end if;
  -- the rate they have now: nothing to plan, and a change that is planned stays (the whole form was saved for another field)
  if p_bps is distinct from v_old then
    update app.fee_change set cancelled_at = now() where scope = p_scope and ref = p_ref and applied_at is null and cancelled_at is null;
    insert into app.fee_change (scope, ref, bps, before_bps, starts_on, made_by) values (p_scope, p_ref, p_bps, v_old, p_from, (select id from app.staff where id = app.me()));
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'fees.planned', case p_scope when 'default' then 'settings' else p_ref end, jsonb_build_object('bps', p_bps, 'from', p_from));
  end if;
  perform app.live_bump(array['listings']);
  return jsonb_build_object('ok', true, 'planned', p_bps is distinct from v_old, 'starts_on', p_from);
end $$;
select pg_temp.patch_fn('app.d_commission_set(jsonb)'::regprocedure, $o$  if nullif(p ->> 'category', '') is not null then
    if v_side$o$, $n$  if v_side = 'lister' and app.fee_from(p) is not null and (nullif(p ->> 'category', '') is not null or v_account is not null) then
    return app.fee_plan(case when nullif(p ->> 'category', '') is not null then 'category' else 'lister' end, coalesce(nullif(p ->> 'category', ''), v_account::text), v, app.fee_from(p)); end if;
  if nullif(p ->> 'category', '') is not null then
    if v_side$n$);
select pg_temp.patch_fn('app.d_fees_default_set(jsonb)'::regprocedure, $o$  if v_l is not null then update app.setting$o$, $n$  if v_l is not null and app.fee_from(p) is not null then perform app.fee_plan('default', '', v_l::integer * 100, app.fee_from(p)); v_l := null; end if;
  if v_l is not null then update app.setting$n$);
create function app.d_fee_change_cancel(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.fee_change;
begin
  perform app.need_role('admin', 'finance');
  update app.fee_change set cancelled_at = now(), taken_back = true where id = app.uuid_of(p, 'id') and applied_at is null and cancelled_at is null returning * into c;
  if c.id is null then raise exception 'That change already started or was taken back.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'fees.plan_cancelled', case c.scope when 'default' then 'settings' else c.ref end, jsonb_build_object('bps', c.bps));
  return jsonb_build_object('ok', true);
end $$;
select pg_temp.patch_fn('app.d_rental_rules(jsonb)'::regprocedure, $o$    'history', (select$o$, $n$    'notice_days', app.setting_int('fee_notice_days'),
    'planned', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'what', case f.scope when 'default' then 'Everyone without a rate of their own' when 'category' then (select name from app.category where id = f.ref) else (select name from app.account where id::text = f.ref) end, 'bps', f.bps, 'before_bps', f.before_bps, 'starts_on', f.starts_on) order by f.starts_on, f.id), '[]'::jsonb)
      from app.fee_change f where f.applied_at is null and f.cancelled_at is null),
    'history', (select$n$);
/* who pays by this rate: their own rate wins over the category's, and that over the default */
create function app.fee_change_listers(f app.fee_change) returns table (id uuid, email text, name text) language sql stable security definer set search_path = app, pg_temp as $$
  select a.id, a.email, a.name from app.account a where a.lister_status = 'approved' and a.suspended_at is null and a.deleted_at is null and case f.scope
    when 'lister' then a.id::text = f.ref
    when 'category' then a.commission_bps is null and exists (select 1 from app.listing l where l.account_id = a.id and l.category_id = f.ref and l.status in ('published', 'paused'))
    else a.commission_bps is null and exists (select 1 from app.listing l join app.category c on c.id = l.category_id where l.account_id = a.id and l.status in ('published', 'paused') and c.commission_bps is null) end $$;

/* does this change what the lister pays? A rate of their own equal to the category's, or a plan that takes both to zero, does not */
create function app.fee_change_moves(f app.fee_change, p_lister uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  with k as (select distinct c.commission_bps as cat from app.listing l join app.category c on c.id = l.category_id where l.account_id = p_lister and l.status in ('published', 'paused') and (f.scope <> 'category' or c.id = f.ref)),
       k2 as (select cat from k union all select null where not exists (select 1 from k)),
       x as (select app.setting_int('lister_commission_percent') * 100 as std, coalesce((app.lister_plan(p_lister)).commission_off_bps, 0) as off)
  select exists (select 1 from k2, x where greatest(coalesce(f.bps, case f.scope when 'lister' then cat end, std) - off, 0) <> greatest(coalesce(f.before_bps, case f.scope when 'lister' then cat end, std) - off, 0)) $$;

-- ---- a terms notice with the day it starts
select pg_temp.patch_fn('app.d_terms_publish(jsonb)'::regprocedure, $o$title, summary, url, published_by) values ($o$, $n$title, summary, url, starts_on, mail_listers, published_by) values ($n$);
select pg_temp.patch_fn('app.d_terms_publish(jsonb)'::regprocedure, $o$coalesce(nullif(p ->> 'url', ''), '/terms'), app.me())$o$, $n$coalesce(nullif(p ->> 'url', ''), '/terms'), app.fee_from(p), coalesce(nullif(p ->> 'audience', ''), 'all') <> 'staff', app.me())$n$);
select pg_temp.patch_fn('app.d_terms_notices(jsonb)'::regprocedure, $o$'published_at', n.published_at,$o$, $n$'published_at', n.published_at, 'starts_on', n.starts_on,$n$);

-- ---- what staff write to people
select pg_temp.patch_fn('app.lead_email_send(uuid, jsonb)'::regprocedure, $o$  perform pg_advisory_xact_lock(hashtextextended('lead_email:'$o$, $n$  perform app.staff_words_check(v_subject || ' ' || v_body, array[v_to] || coalesce((select array[l.phone] from app.lead l where l.id::text = v_id and l.phone is not null), '{}'));
  perform pg_advisory_xact_lock(hashtextextended('lead_email:'$n$);
select pg_temp.patch_fn('app.d_request_change(jsonb)'::regprocedure, $o$  perform app.need_role('admin', 'support', 'trust_safety');
$o$, $n$  perform app.need_role('admin', 'support', 'trust_safety');
  perform app.staff_words_check(v_note);
$n$);

-- ---- follow up with everyone who went quiet: staff read the list first, then send
/* did this person come back after our last contact: an email, a text, a call, the chat or another form */
create function app.lead_came_back(l app.lead) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  with me as (select lower(l.email) as email, nullif(right(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g'), 10), '') as phone)
  select exists (select 1 from app.inbound_mail m where lower(m.from_address) = me.email and m.received_at > l.last_contact_at)
      or exists (select 1 from app.phone_thread t where right(t.phone, 10) = me.phone and (exists (select 1 from app.phone_message m where m.thread_id = t.id and m.direction = 'in' and m.at > l.last_contact_at)
           or exists (select 1 from app.phone_call c where c.thread_id = t.id and c.direction = 'in' and c.started_at > l.last_contact_at)))
      or exists (select 1 from app.chat_conversation c join app.chat_message m on m.conversation_id = c.id and m.sender = 'visitor' and m.at > l.last_contact_at
           where c.lead_ref = l.id::text or lower(c.email) = me.email or right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 10) = me.phone)
      or exists (select 1 from app.lead o where o.id <> l.id and o.created_at > l.last_contact_at and (lower(o.email) = me.email or right(regexp_replace(coalesce(o.phone, ''), '\D', '', 'g'), 10) = me.phone))
    from me $$;
/* leads we contacted and who did not come back or book since, each asked once */
create function app.lead_followups() returns table (id uuid, name text, email text, form text, last_contact_at timestamptz) language sql stable security definer set search_path = app, pg_temp as $$
  select distinct on (lower(l.email)) l.id, l.name, lower(l.email), l.form, l.last_contact_at from app.lead l
   where l.status in ('contacted', 'qualified', 'quoted') and l.email is not null and l.merged_into is null and l.last_contact_at between now() - interval '30 days' and now() - interval '2 days'
     and app.email_may_send(l.email, 'marketing') and coalesce((select c.status from app.contact_consent c where lower(c.email) = lower(l.email) and c.channel = 'email' order by c.at desc, c.id desc limit 1), 'granted') <> 'withdrawn'
     and not exists (select 1 from app.notice_once o where o.code = 'lead_follow_up' and (o.key = l.id::text or (o.email = lower(l.email) and o.at > now() - interval '60 days')))
     and not app.lead_came_back(l)
     and not exists (select 1 from app.rent_request q join app.account a on a.id = q.renter_id where a.email = lower(l.email) and q.created_at > l.created_at)
   order by lower(l.email), l.last_contact_at desc $$;
create function app.d_lead_followups(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.last_contact_at), '[]'::jsonb) from (select f.* from app.lead_followups() f join app.lead l on l.id = f.id where app.lead_seen(l.owner_id) order by f.last_contact_at limit 50) x $$;
create function app.d_lead_followup_send(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; v_n jsonb := '[]'; v_ids uuid[];
begin
  begin v_ids := string_to_array(nullif(btrim(coalesce(p ->> 'ids', '')), ''), ',')::uuid[]; exception when others then raise exception 'Choose who to write to.' using errcode = 'P0001'; end;
  if coalesce(cardinality(v_ids), 0) not between 1 and 50 then raise exception 'Choose 1 to 50 people.' using errcode = 'P0001'; end if;
  for r in select f.* from app.lead_followups() f join app.lead l on l.id = f.id where f.id = any (v_ids) and app.lead_seen(l.owner_id) loop
    continue when not app.notice_first('lead_follow_up', r.id::text, r.email);
    perform app.lead_say(r.id, app.me(), 'We asked by email if they still need help.');
    update app.lead set last_contact_at = now(), updated_at = now() where id = r.id;
    v_n := v_n || jsonb_build_object('code', 'lead_follow_up', 'marketing', true, 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'form', r.form));
  end loop;
  return jsonb_build_object('ok', true, 'sent', jsonb_array_length(v_n), 'notices', v_n);
end $$;

-- ---- money owed
/* every rental with money that is late or was asked for and did not come. Cash at the pickup and company invoices have their own
   rules; a request that was accepted and never paid is no debt: that renter gets the unfinished payment reminder */
create function app.balances_owed() returns table (request_id uuid, number text, renter_id uuid, rows jsonb, cents bigint, currency text, late_since date, sent boolean) language sql stable security definer set search_path = app, pg_temp as $$
  select q.id, q.number, q.renter_id, jsonb_agg(w order by w ->> 'due_on' nulls first), sum((w ->> 'cents')::bigint)::bigint, q.currency, min((w ->> 'due_on')::date), bool_or((w ->> 'sent')::boolean)
    from app.rent_request q cross join lateral jsonb_array_elements(app.owed_rows(q.renter_id, q.id)) w
   where q.status in ('confirmed', 'active', 'returned', 'closed') and (exists (select 1 from app.instalment i where i.rent_request_id = q.id and i.status in ('due', 'failed') and i.due_on < app.toronto_today())
           or exists (select 1 from app.rental_extension e where e.request_id = q.id and e.status in ('accepted', 'failed')) or exists (select 1 from app.claim c where c.request_id = q.id and c.status in ('approved', 'charged'))
           or exists (select 1 from app.rental_change d where d.request_id = q.id and d.settles))
     and w ->> 'kind' in ('instalment', 'extension', 'charge', 'change') and (w ->> 'kind' <> 'instalment' or (w ->> 'overdue')::boolean)
   group by q.id, q.number, q.renter_id, q.currency $$;
create function app.balances_list() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.request_id, 'number', b.number, 'name', a.name, 'cents', b.cents, 'currency', b.currency, 'late_since', b.late_since, 'sent', b.sent, 'rows', b.rows,
      'asked', coalesce(g.n, 0), 'asked_at', case when g.n > 0 then g.last_at end) order by b.late_since nulls last, b.number), '[]'::jsonb)
    from app.balances_owed() b join app.account a on a.id = b.renter_id left join app.rental_chase g on g.request_id = b.request_id and g.what = 'balance' $$;
create function app.d_balances_owed(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin perform app.need_role('admin', 'finance'); return app.balances_list(); end $$;

-- ---- every minute: what is about now
create function app.notice_moments(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_n jsonb := '[]'; r record; q app.rent_request; f app.fee_change; v_hour integer := extract(hour from p_now at time zone 'America/Toronto'); v_day date := (p_now at time zone 'America/Toronto')::date;
  v_h integer; v_awake boolean; v_slot bigint; v_rule app.alert_rule; v_bps integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('app.notice_moments', 0));
  v_awake := v_hour between 8 and 20;
  -- 1. everyone who left an email address on a form or in the chat hears that we have it: once a day for one address. It carries no name
  --    and none of their words: anyone can type somebody else's address
  for r in select l.* from app.lead l where l.created_at > p_now - interval '2 hours' and l.created_at <= p_now and l.email is not null and l.form in ('contact', 'lister', 'chat') and l.source not in ('unfinished_form', 'phone_box', 'email')
             and l.status not in ('spam', 'merged') and not exists (select 1 from app.notice_once o where o.code = 'lead_received' and o.key = lower(l.email) || ':' || v_day) order by l.created_at limit 50 loop
    exit when not app.rate_check('lead-received', 200, '1 hour');
    continue when not app.notice_first('lead_received', lower(r.email) || ':' || v_day, r.email, p_now);
    perform app.lead_say(r.id, null, 'They got an email that we have their message.');
    v_n := v_n || jsonb_build_object('code', 'lead_received', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('form', r.form));
  end loop;
  if v_awake then
    -- 2. an offer that is almost over; in the evening also the ones that end before the morning
    v_h := coalesce(app.setting_int('offer_remind_hours'), 0);
    for r in select o.id as offer, o.request_id, o.expires_at, o.subtotal_cents from app.rent_offer o join app.rent_request x on x.id = o.request_id where v_h > 0 and o.status = 'open' and x.status = 'offered' and o.created_at < p_now - interval '1 hour'
               and o.expires_at > p_now and o.expires_at <= p_now + make_interval(hours => case when v_hour >= 18 then greatest(v_h, 15) else v_h end)
               and not exists (select 1 from app.notice_once z where z.code = 'renter_offer_expiring' and z.key = o.id::text) order by o.expires_at limit 50 loop
      continue when not app.notice_first('renter_offer_expiring', r.offer::text, null, p_now);
      select * into q from app.rent_request where id = r.request_id;
      v_n := v_n || app.rental_note('renter_offer_expiring', q, q.renter_id, jsonb_build_object('expires_at', r.expires_at));
    end loop;
    -- 3. an offer nobody answered yet: asked once, not when the last reminder is near or already went
    v_h := coalesce(app.setting_int('offer_follow_hours'), 0);
    for r in select o.id as offer, o.request_id, o.expires_at from app.rent_offer o join app.rent_request x on x.id = o.request_id where v_h > 0 and o.status = 'open' and x.status = 'offered'
               and o.created_at <= p_now - make_interval(hours => v_h) and o.expires_at > p_now + make_interval(hours => coalesce(app.setting_int('offer_remind_hours'), 0) + 2)
               and not exists (select 1 from app.notice_once z where z.code in ('renter_offer_waiting', 'renter_offer_expiring') and z.key = o.id::text) order by o.created_at limit 50 loop
      continue when not app.notice_first('renter_offer_waiting', r.offer::text, null, p_now);
      select * into q from app.rent_request where id = r.request_id;
      v_n := v_n || app.rental_note('renter_offer_waiting', q, q.renter_id, jsonb_build_object('expires_at', r.expires_at));
    end loop;
    -- 4. the second start reminder: a few hours before, or on the morning of a rental by the day. Not when the first one only just went
    v_h := coalesce(app.setting_int('reminder_second_hours'), 0);
    for q in select x.* from app.rent_request x where v_h > 0 and x.status = 'confirmed' and x.handoff <> 'shipping' and x.start_date = v_day and x.reminded_pickup_at < p_now - interval '6 hours'
               and case when x.start_at is null then v_hour < 12 else x.start_at > p_now and x.start_at <= p_now + make_interval(hours => v_h) end
               and not exists (select 1 from app.notice_once z where z.code = 'rental_pickup_today' and z.key = x.id || ':' || x.start_date) limit 50 loop
      continue when not app.notice_first('rental_pickup_today', q.id || ':' || q.start_date, null, p_now);
      v_n := v_n || app.rental_note('rental_pickup_today', q, q.renter_id, jsonb_build_object('role', 'renter') || app.start_facts(q.id, q.renter_id))
                 || app.rental_note('rental_pickup_today', q, q.lister_id, jsonb_build_object('role', 'lister') || app.start_facts(q.id, q.lister_id));
    end loop;
  end if;
  -- 5. a planned commission starts on its day
  for f in select * from app.fee_change where applied_at is null and cancelled_at is null and starts_on <= v_day for update loop
    perform set_config('app.fee_planned', 'on', true);
    if f.scope = 'default' then update app.setting set value = to_jsonb(coalesce(f.bps, 0) / 100) where key = 'lister_commission_percent';
    elsif f.scope = 'category' then update app.category set commission_bps = f.bps where id = f.ref;
    else update app.account set commission_bps = f.bps where id = f.ref::uuid; end if;
    perform set_config('app.fee_planned', '', true);
    update app.fee_change set applied_at = p_now where id = f.id;
    perform app.live_bump(array['listings']);
  end loop;
  -- 6. the listers of a fee change, 50 at a time, ten minutes after it was saved so a slip can be put right. What they read is what they pay: a plan that lowers it counts
  for f in select * from app.fee_change x where x.cancelled_at is null and x.created_at between p_now - interval '3 days' and p_now - interval '10 minutes' and x.bps is distinct from x.before_bps order by x.created_at limit 20 loop
    for r in select l.* from app.fee_change_listers(f) l where app.fee_change_moves(f, l.id) and not exists (select 1 from app.notice_once z where z.code = 'lister_terms_fee_change' and z.key = f.id || ':' || l.id) limit 50 loop
      continue when not app.notice_first('lister_terms_fee_change', f.id || ':' || r.id, null, p_now);
      v_bps := greatest(coalesce(f.bps, app.setting_int('lister_commission_percent') * 100) - coalesce((app.lister_plan(r.id)).commission_off_bps, 0), 0);
      v_n := v_n || jsonb_build_object('code', 'lister_terms_fee_change', 'to', jsonb_build_array(r.email), 'data', jsonb_strip_nulls(jsonb_build_object('first', app.first_name(r.name), 'starts_on', f.starts_on, 'from_today', f.starts_on <= v_day,
        'category', case f.scope when 'category' then (select name from app.category where id = f.ref) end, 'own', f.scope = 'lister' and f.bps is not null, 'dropped', f.scope = 'lister' and f.bps is null,
        'bps', case when not (f.scope = 'lister' and f.bps is null) then v_bps end,
        'before_bps', case when f.before_bps is not null then greatest(f.before_bps - coalesce((app.lister_plan(r.id)).commission_off_bps, 0), 0) end)));
    end loop;
  end loop;
  -- a planned change that was taken back after they read about it
  for r in select f2.starts_on, a.id, a.email, a.name, f2.id as change from app.fee_change f2 join app.notice_once z on z.code = 'lister_terms_fee_change' and z.key like f2.id || ':%' and z.key not like '%:stays' join app.account a on a.id::text = split_part(z.key, ':', 2)
             where f2.taken_back and f2.cancelled_at > p_now - interval '3 days' and a.deleted_at is null and not exists (select 1 from app.notice_once y where y.code = z.code and y.key = z.key || ':stays') limit 50 loop
    continue when not app.notice_first('lister_terms_fee_change', r.change || ':' || r.id || ':stays', null, p_now);
    v_n := v_n || jsonb_build_object('code', 'lister_terms_fee_change', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'starts_on', r.starts_on, 'stays', true));
  end loop;
  -- 7. the listers of a terms notice
  for r in select a.id, a.email, a.name, t.id as notice, t.title, t.summary, t.url, t.starts_on from app.terms_notice t join app.account a on a.lister_status = 'approved' and a.suspended_at is null and a.deleted_at is null and a.created_at < t.published_at
             where t.mail_listers and t.published_at > p_now - interval '3 days' and not exists (select 1 from app.notice_once z where z.code = 'lister_terms_change' and z.key = t.id || ':' || a.id) order by t.id, a.id limit 50 loop
    continue when not app.notice_first('lister_terms_change', r.notice || ':' || r.id, null, p_now);
    v_n := v_n || jsonb_build_object('code', 'lister_terms_change', 'to', jsonb_build_array(r.email), 'data', jsonb_strip_nulls(jsonb_build_object('first', app.first_name(r.name), 'heading', r.title, 'summary', r.summary, 'url', r.url, 'starts_on', r.starts_on)));
  end loop;
  -- 8. while nobody took it: an alert again and again, on the phone too. The one before is read, so each person sees one line
  v_h := coalesce(app.setting_int('untaken_alert_minutes'), 0);
  if v_h > 0 and v_awake then
    for r in select 'request_untaken' as code, x.id, x.created_at + make_interval(mins => coalesce(app.setting_int('request_untaken_minutes'), 120)) as since, 'Nobody took request ' || x.number as title, 'The lister has not answered. Take it, call them or answer for them.' as body, '/staff/requests/' || x.id as url
                 from app.rent_request x where x.status = 'new' and x.answered_at is null and x.assignee_staff_id is null and x.created_at between p_now - interval '2 days' and p_now - make_interval(mins => coalesce(app.setting_int('request_untaken_minutes'), 120))
             union all select 'lead_untaken', l.id, l.created_at + make_interval(mins => v_h), 'Nobody took a new lead: ' || coalesce(l.name, l.phone, l.email, 'no name'), 'They wait for an answer. Take it or contact them.', '/staff/leads/' || l.id
                 from app.lead l where l.status = 'new' and l.owner_id is null and l.claim_until is null and l.last_contact_at is null and l.source <> 'unfinished_form' and l.created_at between p_now - interval '2 days' and p_now - make_interval(mins => v_h) loop
      v_slot := floor(extract(epoch from p_now - r.since) / (v_h * 60));
      select * into v_rule from app.alert_rule where rule = r.code and enabled;
      continue when v_rule.rule is null or not app.notice_first(r.code, r.id || ':' || v_slot, null, p_now);
      update app.alert set read_at = p_now where code = r.code and url = r.url and read_at is null;
      insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, v_rule.rule, v_rule.tier, left(r.title, 200), r.body, r.url, v_rule.grp
        from app.staff s where s.active and s.email not like '%agents.invalid' and (s.role = any (v_rule.who) or (s.owner and 'admin' = any (v_rule.who)));
      perform app.live_bump(array['alerts', v_rule.topic]);
    end loop;
  end if;
  return v_n;
end $$;

-- ---- every quarter of an hour: what is about today or this week
create function app.notice_rounds(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_n jsonb := '[]'; r record; q app.rent_request; v_hour integer := extract(hour from p_now at time zone 'America/Toronto'); v_day date := (p_now at time zone 'America/Toronto')::date;
  v_days integer := coalesce(app.setting_int('balance_chase_days'), 0); v_max integer := coalesce(app.setting_int('balance_chase_max'), 0); v_list jsonb; v_sent integer := 0; v_items jsonb; v_week text := to_char(p_now at time zone 'America/Toronto', 'IYYY-IW');
begin
  perform pg_advisory_xact_lock(hashtextextended('app.notice_rounds', 0));
  -- 1. money owed: the first time it is only written down, since the person was told when it was asked for. Then every few days, with every open amount
  delete from app.rental_chase g where g.what = 'balance' and not exists (select 1 from app.balances_owed() b where b.request_id = g.request_id);
  if v_days > 0 and v_hour between 9 and 19 then
    for r in select b.* from app.balances_owed() b join app.account a on a.id = b.renter_id where not b.sent and a.deleted_at is null loop
      insert into app.rental_chase (request_id, what, n, last_at) values (r.request_id, 'balance', 0, p_now) on conflict (request_id, what) do nothing;
      update app.rental_chase set n = n + 1, last_at = p_now where request_id = r.request_id and what = 'balance' and n < v_max and last_at <= p_now - make_interval(days => v_days);
      continue when not found;
      select * into q from app.rent_request where id = r.request_id;
      v_n := v_n || app.rental_note('renter_balance_reminder', q, q.renter_id, jsonb_build_object('owed', r.rows, 'owed_cents', r.cents));
    end loop;
  end if;
  if v_hour between coalesce(app.setting_int('digest_hour'), 8) and coalesce(app.setting_int('digest_hour'), 8) + 3 then
    v_list := app.balances_list();
    if v_list <> '[]'::jsonb and app.notice_first('staff_balances_digest', v_day::text, null, p_now) then
      v_n := v_n || jsonb_build_object('code', 'staff_balances_digest', 'to', coalesce(nullif(app.staff_emails('finance'), '[]'::jsonb), app.staff_emails('admin')), 'data', jsonb_build_object('balances', (select jsonb_agg(e - 'rows' - 'name') from (select e from jsonb_array_elements(v_list) e limit 30) x),
        'count', jsonb_array_length(v_list), 'owed_cents', (select sum((e ->> 'cents')::bigint) from jsonb_array_elements(v_list) e)));
    end if;
  end if;
  -- 2. a payout without a bank account. Most go by e-Transfer and wait for nothing: a lister hears once that a bank account is possible, while
  --    payouts to banks are on. One that was tried at the bank is never sent by hand, so it waits for the lister: asked now, then weekly, eight times at most
  if v_hour between 9 and 19 then
    for r in select a.id, a.email, a.name, o.request_id is not null as stuck, sum(o.amount_cents)::bigint as cents, min(o.created_at) as since, max(upper(o.currency)) as currency from app.payout o join app.account a on a.id = o.party_id
               where o.status in ('pending', 'failed') and o.created_at < p_now - interval '1 hour' and a.suspended_at is null and a.deleted_at is null and not exists (select 1 from app.payout_bank b where b.party_id = o.party_id and b.is_current)
                 and (o.request_id is not null or (select on_ from app.payout_switch)) group by a.id, a.email, a.name, o.request_id is not null loop
      continue when p_now > r.since + interval '8 weeks' or not app.notice_first('lister_payout_bank_needed', r.id || case when r.stuck then ':' || r.since::date || ':' || floor(extract(epoch from p_now - r.since) / 604800) else ':once' end, null, p_now);
      v_n := v_n || jsonb_build_object('code', 'lister_payout_bank_needed', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'amount_cents', r.cents, 'currency', r.currency, 'needed', r.stuck));
    end loop;
  end if;
  -- 3. Monday morning: a lister's week, when there is something in it
  if app.setting_bool('lister_weekly_on') and extract(isodow from v_day) = 1 and v_hour between 9 and 13 then
    for r in select a.id, a.email, a.name, w.* from app.account a cross join lateral (select count(*) filter (where x.status in ('accepted', 'confirmed') and x.start_date between v_day and v_day + 6) as starts, count(*) filter (where x.status = 'active' and x.end_date between v_day and v_day + 6) as ends,
                 count(*) filter (where x.status in ('new', 'needs_info') and x.end_date >= v_day) as waiting, count(*) filter (where x.status = 'closed' and x.closed_at > p_now - interval '7 days') as done,
                 coalesce(sum(x.lister_earnings_cents) filter (where x.status = 'closed' and x.closed_at > p_now - interval '7 days'), 0)::bigint as earned from app.rent_request x where x.lister_id = a.id) w
               where a.lister_status = 'approved' and a.suspended_at is null and a.deleted_at is null and w.starts + w.ends + w.waiting + w.done > 0
                 and not exists (select 1 from app.notice_once z where z.code = 'lister_weekly_digest' and z.key = a.id || ':' || v_week) order by a.id limit 100 loop
      continue when not app.notice_first('lister_weekly_digest', r.id || ':' || v_week, null, p_now);
      v_n := v_n || jsonb_build_object('code', 'lister_weekly_digest', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'starts', r.starts, 'ends', r.ends, 'waiting', r.waiting, 'done', r.done, 'earned_cents', r.earned, 'currency', app.base_currency(),
        'next', (select coalesce(jsonb_agg(jsonb_build_object('title', l.title, 'start_date', x.start_date) order by x.start_date, x.number), '[]'::jsonb) from (select * from app.rent_request y where y.lister_id = r.id and y.status in ('accepted', 'confirmed') and y.start_date between v_day and v_day + 6 order by y.start_date, y.number limit 5) x join app.listing l on l.id = x.listing_id)));
    end loop;
  end if;
  -- 4. emails that sell something: only behind the switch of Greetings, to people who said yes, and at most one in three days
  if app.offer_mail_on() and v_hour between 10 and 18 then
    v_days := coalesce(app.setting_int('code_remind_days'), 0);
    for r in select c.code, c.email, c.label, c.value, c.kind, c.expires_at, (select l.name from app.game_play g join app.lead l on l.id = g.lead_id where g.code = c.code limit 1) as name from app.promo_code c
               where v_days > 0 and c.email is not null and c.active and c.redeemed_at is null and c.kind = 'fee_percent' and exists (select 1 from app.game_play g where g.code = c.code)
                 and c.expires_at between p_now + interval '12 hours' and p_now + make_interval(days => v_days) and app.offer_mail_may(c.email, p_now)
                 and not exists (select 1 from app.notice_once z where z.code = 'game_code_ending' and z.key = c.code) order by c.expires_at limit 30 loop
      continue when not app.offer_mail_may(r.email, p_now) or not app.notice_first('game_code_ending', r.code, r.email, p_now);
      v_n := v_n || jsonb_build_object('code', 'game_code_ending', 'marketing', true, 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'code', r.code, 'percent', r.value, 'expires_at', r.expires_at));
    end loop;
    v_days := coalesce(app.setting_int('rent_again_days'), 0);
    for r in select x.id, x.closed_at, a.email, a.name, a.id as renter, l.title, l.slug, l.status as listing from app.rent_request x join app.account a on a.id = x.renter_id join app.listing l on l.id = x.listing_id
               where v_days > 0 and x.status = 'closed' and x.closed_at between p_now - make_interval(days => v_days + 7) and p_now - make_interval(days => v_days) and x.store_id is null
                 and not exists (select 1 from app.notice_once z where z.code = 'renter_rent_again' and (z.key = x.id::text or (z.email = a.email and z.at > p_now - interval '30 days')))
                 and not exists (select 1 from app.rent_request y where y.renter_id = a.id and (y.created_at > x.closed_at or y.status in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned', 'disputed')))
                 and not exists (select 1 from app.review v where v.request_id = x.id and v.rating <= 3)
                 and a.email in (select g.email from app.greeting_people() g) and app.offer_mail_may(a.email, p_now) order by x.closed_at limit 30 loop
      continue when not app.offer_mail_may(r.email, p_now) or not app.notice_first('renter_rent_again', r.id::text, r.email, p_now);
      v_n := v_n || jsonb_build_object('code', 'renter_rent_again', 'marketing', true, 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', r.title, 'path', case when r.listing = 'published' then '/listing/' || r.slug else '/rent' end));
    end loop;
    -- Thursday: what is new within 50 km, when there are two or more
    if app.setting_bool('new_listings_weekly_on') and extract(isodow from v_day) = 4 then
      for r in select a.id, a.email, a.name, pl.lat, pl.lng, pl.name as place from app.account a join app.place pl on pl.id = a.place_id and pl.lat is not null
                 where not exists (select 1 from app.notice_once z where z.code = 'member_new_listings' and z.key = a.id || ':' || v_week) and a.email in (select g.email from app.greeting_people() g) and app.offer_mail_may(a.email, p_now) order by a.id limit 40 loop
        continue when not app.notice_first('member_new_listings', r.id || ':' || v_week, null, p_now);
        select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'slug', x.slug, 'price_cents', x.price_day_cents, 'place', x.place)), '[]'::jsonb) into v_items from (
          select l.title, l.slug, l.price_day_cents, p2.name as place from app.listing l join app.place p2 on p2.id = l.place_id and p2.lat is not null where l.status = 'published' and l.published_at > p_now - interval '7 days' and l.account_id <> r.id and l.price_day_cents > 0
            and exists (select 1 from app.listing_photo h where h.listing_id = l.id) and app.km_between(r.lat, r.lng, p2.lat, p2.lng) <= 50 order by l.published_at desc limit 6) x;
        continue when jsonb_array_length(v_items) < 2;
        update app.notice_once set email = r.email where code = 'member_new_listings' and key = r.id || ':' || v_week;
        v_n := v_n || jsonb_build_object('code', 'member_new_listings', 'marketing', true, 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'place', r.place, 'fits', v_items));
      end loop;
    end if;
  end if;
  delete from app.notice_once where at < p_now - interval '400 days';
  return v_n;
end $$;
create function app.api_notice_moments(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select jsonb_build_object('notices', app.notice_moments()) $$;
create function app.api_notice_rounds(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select jsonb_build_object('notices', app.notice_rounds()) $$;

-- ---- who may call what
insert into app.api_allow (name) values ('request_offer_withdraw'), ('notice_moments'), ('notice_rounds');
insert into app.door_allow (call, name) values ('staff_do', 'fee_change_cancel'), ('staff_read', 'balances_owed'), ('staff_read', 'lead_followups'), ('staff_do', 'lead_followup_send');
insert into app.door_area (name, area) values ('fee_change_cancel', 'payments'), ('balances_owed', 'payments'), ('lead_followups', 'users'), ('lead_followup_send', 'users');
insert into app.door_role (name, roles) values ('lead_followups', '{support,marketing}'), ('lead_followup_send', '{support,marketing}');
do $$
declare f regprocedure;
begin
  foreach f in array array['app.notice_first(text, text, text, timestamptz)', 'app.offer_mail_on()', 'app.offer_mail_may(text, timestamptz)', 'app.start_facts(uuid, uuid)', 'app.staff_words_check(text, text[])', 'app.rental_offer_withdraw(uuid, uuid, text)',
    'app.api_request_offer_withdraw(jsonb)', 'app.fee_changed()', 'app.fee_from(jsonb)', 'app.fee_plan(text, text, integer, date)', 'app.d_fee_change_cancel(jsonb)', 'app.fee_change_listers(app.fee_change)', 'app.lead_followups()', 'app.d_lead_followups(jsonb)', 'app.d_lead_followup_send(jsonb)',
    'app.keep_commission(app.rent_request, jsonb)', 'app.fee_change_moves(app.fee_change, uuid)', 'app.lead_came_back(app.lead)', 'app.balances_owed()', 'app.balances_list()', 'app.d_balances_owed(jsonb)', 'app.notice_moments(timestamptz)', 'app.notice_rounds(timestamptz)', 'app.api_notice_moments(jsonb)', 'app.api_notice_rounds(jsonb)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
update app.schema_marker set version = 256, applied_at = now();
