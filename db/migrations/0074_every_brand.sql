-- The every-business port list (owner 2026-11-20), the parts that live in the database:
--   notification preferences for every member (type by channel, quiet hours, instant, daily or weekly), with security,
--   legal, money and booking notices locked on; comms fallbacks (a failed text and stopped phone alerts become a notice
--   on the account, the email always goes); the one-click "We've updated our terms" notice, logged, for members and
--   staff; data checks (name, phone, ID, pickup address, lister details, payout account) as blocking or warning;
--   a $25 birthday credit; the monthly social content plan with an approval queue (nothing is marked posted
--   unapproved); where a lead came from and merging duplicate leads.
-- New build: no source row covers it, see docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('notify_digest_hour', '8', 'Notices: hour (Toronto time) the daily and weekly summaries go out', 'notices', false),
  ('birthday_credit_on', 'true', 'Rewards: give members wallet credit on their birthday', 'marketing', true),
  ('birthday_credit_cents', '2500', 'Rewards: birthday credit, in cents', 'marketing', true),
  ('social_on', 'true', 'Social: write next month''s content plan for approval', 'marketing', false),
  ('social_channels', '["instagram", "tiktok", "facebook"]', 'Social: the channels a plan is written for', 'marketing', false),
  ('social_posts_per_channel', '12', 'Social: posts per channel each month', 'marketing', false);
update app.setting set value = value || '["renter_charge_approved", "lister_extension_asked", "renter_extension_declined", "renter_extension_failed"]'::jsonb where key = 'texts_urgent_codes';

-- ------------------------------------------------------------------ notification preferences
create table app.notify_type (
  code     text primary key check (code ~ '^[a-z]{3,20}$'),
  label    text not null check (length(label) between 3 and 60),
  help     text not null check (length(help) between 10 and 200),
  audience text not null default 'member' check (audience in ('member', 'lister')),
  locked   boolean not null default false,
  sort     integer not null
);
insert into app.notify_type (code, label, help, audience, locked, sort) values
  ('security', 'Security', 'Sign-in links, codes, password and email changes.', 'member', true, 10),
  ('legal', 'Terms and agreements', 'Rental terms to sign, signed copies, ID checks and privacy requests.', 'member', true, 20),
  ('money', 'Charges, fees and receipts', 'Receipts, deposits, refunds, charges, payouts and failed payments.', 'member', true, 30),
  ('booking', 'Booking confirmations', 'A rental is booked, changed or cancelled.', 'member', true, 40),
  ('requests', 'Requests, offers and extensions', 'New rent requests, answers, offers and asks to extend.', 'member', false, 50),
  ('reminders', 'Pickup and return reminders', 'The day before a pickup and when a return is due. A late return is always sent.', 'member', false, 60),
  ('messages', 'Messages', 'A message about a request, a rental or an order.', 'member', false, 70),
  ('reviews', 'Reviews and tips', 'Review requests, reviews you received and tips.', 'member', false, 80),
  ('listings', 'Your listings', 'Listing reviews, low stock, calendars, plans and promotions.', 'lister', false, 90),
  ('news', 'Saved items, rewards and news', 'Price drops on saved listings, rewards, your birthday credit.', 'member', false, 100);

-- which type a notice code belongs to. A code no rule knows is a booking notice: locked on, so nothing is ever
-- dropped by accident; a new code gets its rule in the migration that adds it.
create function app.notify_type_of(p_code text) returns text language sql immutable as $$
  select case
    when p_code ~ '^account_(created|password|sign_in|deletion)|^game_code$|security' then 'security'
    when p_code ~ 'privacy|agreement|^id_check|terms' then 'legal'
    when p_code ~ '^listing_' then 'listings'
    when p_code ~ 'late_return' then 'booking'
    when p_code ~ 'saved_|reward|birthday|digest|in_collection' then 'news'
    when p_code ~ 'review' then 'reviews'
    when p_code ~ 'message|request_reply|rfq_reply' then 'messages'
    when p_code ~ 'pickup_soon|return_due|handover|instalment_soon|sale_handover_due|invoice_soon' then 'reminders'
    when p_code ~ 'receipt|refund|payment|payout|deposit|charge|claim|damage|wallet|instalment|balance|cash_|invoice|_paid|tip_received|extension_(confirmed|failed)|on_hold|sale_(refunded|returned)' then 'money'
    when p_code ~ 'booking|booked|confirmed|cancel|shipped|sale_(new|handed|final)|rental_completed|company_(invite|approved)' then 'booking'
    when p_code ~ 'request|offer|extension|rfq|quote' then 'requests'
    when p_code ~ '^(listing_|lister_(welcome|approved|low_units|feature|promo|plan|store|price_rule|currency|ical|catalog|ad_))' then 'listings'
    else 'booking' end $$;

create table app.notify_pref (
  account_id uuid not null references app.account (id) on delete cascade,
  type       text not null references app.notify_type (code) on delete cascade,
  email      boolean not null default true,
  push       boolean not null default true,
  text       boolean not null default true,
  primary key (account_id, type)
);
create index notify_pref_type on app.notify_pref (type);
create table app.notify_setting (
  account_id     uuid primary key references app.account (id) on delete cascade,
  frequency      text not null default 'instant' check (frequency in ('instant', 'daily', 'weekly')),
  quiet_on       boolean not null default false,
  quiet_from     time not null default '22:00',
  quiet_until    time not null default '07:00',
  digest_sent_at timestamptz,
  updated_at     timestamptz not null default now()
);
create table app.notify_digest_item (
  id         bigint generated always as identity primary key,
  account_id uuid not null references app.account (id) on delete cascade,
  type       text not null,
  subject    text not null,
  link       text,
  created_at timestamptz not null default now()
);
create index notify_digest_item_account on app.notify_digest_item (account_id, created_at);

-- when the quiet hours of a member end, if they are in them now (Toronto time); null when not quiet
create function app.notify_quiet_until(s app.notify_setting) returns timestamptz language sql stable as $$
  select case when s.quiet_on is not true or s.quiet_from = s.quiet_until then null
    when s.quiet_from < s.quiet_until then case when t.now_t >= s.quiet_from and t.now_t < s.quiet_until then (t.today + s.quiet_until) at time zone 'America/Toronto' end
    when t.now_t >= s.quiet_from then (t.today + 1 + s.quiet_until) at time zone 'America/Toronto'
    when t.now_t < s.quiet_until then (t.today + s.quiet_until) at time zone 'America/Toronto' end
  from (select (now() at time zone 'America/Toronto')::time as now_t, (now() at time zone 'America/Toronto')::date as today) t $$;

-- what happens to one notice for one member: which channels, held until when, or kept for the summary. Locked types
-- always go at once on every channel.
create function app.notify_plan(p_account uuid, p_code text) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_type text := app.notify_type_of(p_code); t app.notify_type; f app.notify_pref; s app.notify_setting; v_hold timestamptz;
begin
  select * into t from app.notify_type where code = v_type;
  if t.locked or p_account is null then return jsonb_build_object('type', v_type, 'locked', true, 'email', true, 'push', true, 'text', true, 'digest', false, 'hold_until', null); end if;
  select * into f from app.notify_pref where account_id = p_account and type = v_type;
  select * into s from app.notify_setting where account_id = p_account;
  v_hold := app.notify_quiet_until(s);
  return jsonb_build_object('type', v_type, 'locked', false, 'email', coalesce(f.email, true), 'push', coalesce(f.push, true), 'text', coalesce(f.text, true),
    'digest', coalesce(s.frequency, 'instant') <> 'instant' and p_code <> 'account_digest', 'hold_until', v_hold);
end $$;

-- the gateway every notice goes through, now reading the member's preferences. The update on the account page is
-- always written, so a notice whose email is off or waiting is never lost.
create or replace function app.api_notify(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r jsonb; a app.account; n integer := 0; u integer := 0; t integer := 0; g integer := 0; v_urgent jsonb := coalesce(app.setting('texts_urgent_codes'), '[]'::jsonb); v_plan jsonb; v_tx boolean; v_hold timestamptz;
begin
  for r in select * from jsonb_array_elements(coalesce(p -> 'rows', '[]'::jsonb)) loop
    continue when coalesce(r ->> 'to', '') !~ '^[^@\s]+@[^@\s]+$';
    v_tx := coalesce(r ->> 'category', 'transactional') = 'transactional';
    a := null;
    if v_tx then select * into a from app.account where email = lower(r ->> 'to'); end if;
    v_plan := app.notify_plan(a.id, coalesce(r ->> 'code', 'notice'));
    v_hold := (v_plan ->> 'hold_until')::timestamptz;
    if (v_plan ->> 'email')::boolean and (v_plan ->> 'digest')::boolean then
      insert into app.notify_digest_item (account_id, type, subject, link) values (a.id, v_plan ->> 'type', left(r ->> 'subject', 200), case when r ->> 'link' ~ '^/' then left(r ->> 'link', 500) end);
      g := g + 1;
    elsif (v_plan ->> 'email')::boolean then
      insert into app.notification_outbox (to_address, subject, html, body_text, category, unsubscribe_url, from_name, send_after)
        values (lower(r ->> 'to'), r ->> 'subject', r ->> 'html', r ->> 'text', coalesce(r ->> 'category', 'transactional'), r ->> 'unsubscribe_url', nullif(left(regexp_replace(coalesce(r ->> 'from_name', ''), '[<>"@,;]', '', 'g'), 80), ''), coalesce(v_hold, now()));
      n := n + 1;
    end if;
    continue when not v_tx;
    continue when a.id is null;
    insert into app.account_update (account_id, code, title, body, url) values (a.id, coalesce(r ->> 'code', 'notice'), left(r ->> 'subject', 200), nullif(left(r ->> 'note', 400), ''), case when r ->> 'link' ~ '^/' then left(r ->> 'link', 500) end);
    u := u + 1;
    -- a text is for now: one that would land in quiet hours is not sent later (the email and the update carry it)
    if app.setting_bool('texts_urgent_on') and v_urgent ? (r ->> 'code') and app.is_e164(a.phone) and length(coalesce(r ->> 'sms', '')) > 0 and (v_plan ->> 'text')::boolean and v_hold is null then
      insert into app.text_outbox (account_id, to_phone, code, body) select a.id, a.phone, r ->> 'code', left(r ->> 'sms', 480)
        where not exists (select 1 from app.text_outbox x where x.account_id = a.id and x.code = r ->> 'code' and x.body = left(r ->> 'sms', 480) and x.created_at > now() - interval '1 day');
      t := t + 1;
    end if;
  end loop;
  return jsonb_build_object('queued', n, 'updates', u, 'texts', t, 'digest', g);
end $$;

-- phone alerts follow the same preferences: off for a type means no alert, quiet hours hold it
select pg_temp.patch_fn('app.push_notify(uuid,uuid,text,text,text,text,text,boolean)'::regprocedure, $o$  if p_account is null and p_staff is null then return 0; end if;$o$,
  $n$  if p_account is null and p_staff is null then return 0; end if;
  if p_account is not null and not (app.notify_plan(p_account, 'push_' || p_topic) ->> 'push')::boolean then return 0; end if;$n$);
select pg_temp.patch_fn('app.push_notify(uuid,uuid,text,text,text,text,text,boolean)'::regprocedure, $o$insert into app.push_outbox (device_id, topic, urgent, payload)$o$, $n$insert into app.push_outbox (device_id, topic, urgent, payload, send_after)$n$);
select pg_temp.patch_fn('app.push_notify(uuid,uuid,text,text,text,text,text,boolean)'::regprocedure, $o$'code', p_topic)
    from app.push_device d$o$, $n$'code', p_topic), coalesce(case when p_account is not null then (app.notify_plan(p_account, 'push_' || p_topic) ->> 'hold_until')::timestamptz end, now())
    from app.push_device d$n$);

create function app.api_notify_prefs(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('frequency', coalesce(s.frequency, 'instant'), 'quiet_on', coalesce(s.quiet_on, false), 'quiet_from', to_char(coalesce(s.quiet_from, '22:00'), 'HH24:MI'), 'quiet_until', to_char(coalesce(s.quiet_until, '07:00'), 'HH24:MI'),
    'has_phone', a.phone is not null, 'has_app', exists (select 1 from app.push_device d where d.account_id = a.id),
    'types', (select jsonb_agg(jsonb_build_object('code', t.code, 'label', t.label, 'help', t.help, 'locked', t.locked, 'email', t.locked or coalesce(f.email, true), 'push', t.locked or coalesce(f.push, true), 'text', t.locked or coalesce(f.text, true)) order by t.sort)
      from app.notify_type t left join app.notify_pref f on f.type = t.code and f.account_id = a.id where t.audience = 'member' or a.lister_status <> 'none'))
  from app.account a left join app.notify_setting s on s.account_id = a.id where a.id = app.uuid_of(p, 'account_id') $$;

create function app.api_notify_prefs_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid := app.uuid_of(p, 'account_id'); t app.notify_type; v_freq text := coalesce(nullif(p ->> 'frequency', ''), 'instant'); v_from time; v_until time;
begin
  if not exists (select 1 from app.account where id = v) then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if v_freq not in ('instant', 'daily', 'weekly') then raise exception 'Choose how often: at once, daily or weekly.' using errcode = 'P0001'; end if;
  begin v_from := coalesce(nullif(p ->> 'quiet_from', ''), '22:00')::time; v_until := coalesce(nullif(p ->> 'quiet_until', ''), '07:00')::time;
  exception when others then raise exception 'Write quiet hours as times, like 22:00 and 07:00.' using errcode = 'P0001'; end;
  insert into app.notify_setting (account_id, frequency, quiet_on, quiet_from, quiet_until) values (v, v_freq, coalesce((p ->> 'quiet_on')::boolean, false), v_from, v_until)
    on conflict (account_id) do update set frequency = excluded.frequency, quiet_on = excluded.quiet_on, quiet_from = excluded.quiet_from, quiet_until = excluded.quiet_until, updated_at = now();
  -- a locked type cannot be switched off, whatever the form sends
  for t in select * from app.notify_type where not locked loop
    insert into app.notify_pref (account_id, type, email, push, text)
      values (v, t.code, coalesce((p -> 'types' -> t.code ->> 'email')::boolean, false), coalesce((p -> 'types' -> t.code ->> 'push')::boolean, false), coalesce((p -> 'types' -> t.code ->> 'text')::boolean, false))
      on conflict (account_id, type) do update set email = excluded.email, push = excluded.push, text = excluded.text;
  end loop;
  if v_freq = 'instant' then  -- going back to "at once": what waited goes out in one last summary at the next run
    update app.notify_setting set digest_sent_at = null where account_id = v;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (v::text, 'notify.prefs', v::text, jsonb_build_object('frequency', v_freq, 'quiet_on', coalesce((p ->> 'quiet_on')::boolean, false)));
  return jsonb_build_object('ok', true);
end $$;

-- the summary: daily after the set hour, weekly on Mondays; one email with everything that waited
create function app.api_notify_digest_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_now timestamp := now() at time zone 'America/Toronto'; r record; v_items jsonb; v_notices jsonb := '[]';
begin
  if extract(hour from v_now) < coalesce(app.setting_int('notify_digest_hour'), 8) then return jsonb_build_object('notices', v_notices); end if;
  for r in select a.id, a.email, a.name, coalesce(s.frequency, 'instant') as frequency from app.account a left join app.notify_setting s on s.account_id = a.id
            where exists (select 1 from app.notify_digest_item i where i.account_id = a.id) and a.deleted_at is null
              and (coalesce(s.frequency, 'instant') = 'instant' or s.digest_sent_at is null or (s.digest_sent_at at time zone 'America/Toronto')::date < v_now::date)
              and (coalesce(s.frequency, 'instant') <> 'weekly' or extract(isodow from v_now) = 1 or s.digest_sent_at is null or s.digest_sent_at < now() - interval '7 days') limit 200 loop
    with d as (delete from app.notify_digest_item where account_id = r.id returning subject, link, created_at)
      select jsonb_agg(jsonb_build_object('subject', subject, 'link', link) order by created_at) into v_items from d;
    update app.notify_setting set digest_sent_at = now() where account_id = r.id;
    v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'account_digest', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'updates', v_items, 'count', jsonb_array_length(v_items), 'weekly', r.frequency = 'weekly')));
  end loop;
  return jsonb_build_object('notices', v_notices);
end $$;

-- ------------------------------------------------------------------ comms fallbacks
-- A text that failed for good: the email already went; the member sees why on their account (once a week at most).
select pg_temp.patch_fn('app.api_text_result(jsonb)'::regprocedure, $o$where t.id = (o ->> 'id')::uuid and t.status = 'sending' returning 1)$o$,
  $n$where t.id = (o ->> 'id')::uuid and t.status = 'sending' returning t.account_id, t.status),
  w as (insert into app.account_update (account_id, code, title, body, url)
    select distinct f.account_id, 'text_failed', 'We could not text you', 'A text to your phone did not go through, so we emailed you instead. Check the number on your profile.', '/account/profile'
    from u f where f.status = 'failed' and f.account_id is not null
      and not exists (select 1 from app.account_update x where x.account_id = f.account_id and x.code = 'text_failed' and x.created_at > now() - interval '7 days') returning 1)$n$);
-- A text older than a day is dropped, never sent late: the claim skipped no stale row before, so one could still go out.
select pg_temp.patch_fn('app.api_text_due(jsonb)'::regprocedure, $o$(select id from app.text_outbox where status = 'queued' order by created_at limit 20 for update skip locked)$o$,
  $n$(select id from app.text_outbox where status = 'queued' and created_at >= now() - interval '1 day' order by created_at limit 20 for update skip locked)$n$);
-- Phone alerts that stopped (the phone refused three times): the member is told on their account, staff by an alert.
select pg_temp.patch_fn('app.api_push_result(jsonb)'::regprocedure, $o$      delete from app.push_device where id = o.device_id and fails >= 3;$o$,
  $n$      if exists (select 1 from app.push_device where id = o.device_id and fails >= 3) then
        insert into app.account_update (account_id, code, title, body, url) select d.account_id, 'push_stopped', 'Alerts stopped on your phone', 'Your phone stopped accepting alerts from Ajar. Open the app and turn alerts on again. Until then we email you.', '/account/notifications'
          from app.push_device d where d.id = o.device_id and d.account_id is not null;
        insert into app.alert (staff_id, code, tier, title, body, url, grp) select d.staff_id, 'push_stopped', 'normal', 'Alerts stopped on your phone', 'Open the app and turn alerts on again. Until then alerts show here and by email.', '/staff/alerts', 'general'
          from app.push_device d where d.id = o.device_id and d.staff_id is not null;
        delete from app.push_device where id = o.device_id;
      end if;$n$);

-- ------------------------------------------------------------------ "We've updated our terms": one click, logged
create table app.terms_notice (
  id           integer generated always as identity primary key,
  audience     text not null check (audience in ('member', 'staff', 'all')),
  title        text not null check (length(title) between 5 and 120),
  summary      text not null check (length(summary) between 20 and 1000),
  url          text not null check (url ~ '^/[a-z0-9/_-]*$'),
  published_at timestamptz not null default now(),
  published_by uuid references app.staff (id) on delete set null
);
create index terms_notice_staff on app.terms_notice (published_by);
create table app.terms_ack (
  notice_id integer not null references app.terms_notice (id) on delete cascade,
  who       text not null check (who ~ '^[as]:[0-9a-f-]{36}$'),
  at        timestamptz not null default now(),
  primary key (notice_id, who)
);
create function app.terms_pending(p_who text, p_since timestamptz) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', n.id, 'title', n.title, 'summary', n.summary, 'url', n.url, 'published_at', n.published_at) from app.terms_notice n
  where n.audience in (case when p_who like 'a:%' then 'member' else 'staff' end, 'all') and n.published_at > p_since and not exists (select 1 from app.terms_ack k where k.notice_id = n.id and k.who = p_who)
  order by n.published_at limit 1 $$;
create function app.terms_ack_put(p_who text, p_id integer) returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.terms_notice n where n.id = p_id and n.audience in (case when p_who like 'a:%' then 'member' else 'staff' end, 'all')) then raise exception 'That notice was not found.' using errcode = 'P0001'; end if;
  insert into app.terms_ack (notice_id, who) values (p_id, p_who) on conflict do nothing;
  if found then insert into app.audit_log (actor, action, subject, detail) values (substr(p_who, 3), 'terms.acknowledged', p_id::text, jsonb_build_object('who', left(p_who, 1))); end if;
end $$;
create function app.api_terms_pending(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('notice', app.terms_pending('a:' || a.id, a.created_at)) from app.account a where a.id = app.uuid_of(p, 'account_id') $$;
create function app.api_terms_ack(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.account where id = app.uuid_of(p, 'account_id')) then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  perform app.terms_ack_put('a:' || app.uuid_of(p, 'account_id'), (p ->> 'id')::integer);
  return jsonb_build_object('ok', true);
end $$;
create function app.d_terms_pending(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('notice', app.terms_pending('s:' || app.me(), (select created_at from app.staff where id = app.me()))) $$;
create function app.d_terms_ack(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin perform app.terms_ack_put('s:' || app.me(), (p ->> 'id')::integer); return jsonb_build_object('ok', true); end $$;
create function app.d_terms_notices(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin');
  return jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'audience', n.audience, 'title', n.title, 'summary', n.summary, 'url', n.url, 'published_at', n.published_at,
    'by', (select name from app.staff where id = n.published_by), 'acks', (select count(*) from app.terms_ack k where k.notice_id = n.id)) order by n.published_at desc), '[]'::jsonb) from app.terms_notice n));
end $$;
create function app.d_terms_publish(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v integer;
begin
  perform app.need_role('admin');
  if length(btrim(coalesce(p ->> 'title', ''))) < 5 then raise exception 'Write a title (at least 5 characters).' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'summary', ''))) < 20 then raise exception 'Say what changed in a sentence or two (at least 20 characters).' using errcode = 'P0001'; end if;
  insert into app.terms_notice (audience, title, summary, url, published_by) values (coalesce(nullif(p ->> 'audience', ''), 'all'), left(btrim(p ->> 'title'), 120), left(btrim(p ->> 'summary'), 1000), coalesce(nullif(p ->> 'url', ''), '/terms'), app.me()) returning id into v;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'terms.published', v::text, jsonb_build_object('audience', p ->> 'audience', 'title', p ->> 'title'));
  return jsonb_build_object('ok', true, 'id', v);
exception when check_violation then raise exception 'Choose who it is for, and give a page on this site (like /terms).' using errcode = 'P0001';
end $$;

-- ------------------------------------------------------------------ data checks: what is missing or wrong, blocking or warning
alter table app.account add column birth_month smallint check (birth_month between 1 and 12), add column birth_day smallint check (birth_day between 1 and 31),
  add column birthday_set_at timestamptz, add column birthday_credit_year integer;
create function app.api_data_checks(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare a app.account; v jsonb := '[]'; i app.id_check; l record; v_missing text;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null then return jsonb_build_object('checks', v); end if;
  if btrim(a.name) !~ '\S+\s+\S+' then
    v := v || jsonb_build_object('code', 'name', 'level', case when a.lister_status = 'approved' then 'block' else 'warn' end, 'title', 'Add your full name', 'body', 'Your account has one name only. Rental terms and ID checks need your first and last name, as on your ID.', 'fix_url', '/account/profile', 'fix_label', 'Fix my name', 'inline', 'name');
  end if;
  if a.phone is null then
    v := v || jsonb_build_object('code', 'phone', 'level', 'warn', 'title', 'Add a phone number', 'body', 'Without one we cannot text you about a pickup, a return or a problem with a payment.', 'fix_url', '/account/profile', 'fix_label', 'Add my number');
  end if;
  select * into i from app.id_check where account_id = a.id order by created_at desc limit 1;
  if i.id is not null and i.status = 'approved' and i.expires_on is not null and i.expires_on < (now() at time zone 'America/Toronto')::date then
    v := v || jsonb_build_object('code', 'id_expired', 'level', 'block', 'title', 'Your ID has expired', 'body', 'The ID on your account expired on ' || to_char(i.expires_on, 'FMMonth FMDD, YYYY') || '. Upload a current one before your next rental.', 'fix_url', '/account/id', 'fix_label', 'Upload my ID');
  elsif i.id is not null and i.status = 'approved' and i.expires_on is not null and i.expires_on < (now() at time zone 'America/Toronto')::date + 30 then
    v := v || jsonb_build_object('code', 'id_expiring', 'level', 'warn', 'title', 'Your ID expires soon', 'body', 'The ID on your account expires on ' || to_char(i.expires_on, 'FMMonth FMDD, YYYY') || '. Upload the new one when you have it.', 'fix_url', '/account/id', 'fix_label', 'Upload my ID');
  elsif i.id is null and app.setting_bool('id_check_on') and exists (select 1 from app.rent_request q where q.renter_id = a.id and q.status in ('new', 'offered', 'accepted', 'confirmed')) then
    v := v || jsonb_build_object('code', 'id_missing', 'level', 'warn', 'title', 'Your ID check is not done', 'body', 'A rental you asked for needs an ID check before pickup.', 'fix_url', '/account/id', 'fix_label', 'Do the ID check');
  end if;
  -- a pickup address outside Canada, or with no postal code, on a live listing
  select x.id, x.title, x.pickup_postal into l from app.listing x where x.account_id = a.id and x.status = 'published' and x.rent_mode is distinct from 'none'
    and (x.pickup_postal is null or upper(replace(x.pickup_postal, ' ', '')) !~ '^[ABCEGHJ-NPRSTVXY][0-9][ABCEGHJ-NPRSTV-Z][0-9][ABCEGHJ-NPRSTV-Z][0-9]$') order by x.created_at limit 1;
  if l.id is not null then
    v := v || jsonb_build_object('code', 'address_region', 'level', case when l.pickup_postal ~ '^[0-9]{5}' then 'block' else 'warn' end, 'title', case when l.pickup_postal is null then 'A listing has no postal code' else 'A pickup address is not in Canada' end,
      'body', 'Check the pickup address of "' || left(l.title, 80) || '". Ajar rentals are picked up in Canada, and renters search by distance from the postal code.', 'fix_url', '/account/listings/' || l.id, 'fix_label', 'Fix the address');
  end if;
  if a.lister_status in ('approved', 'pending') then
    select string_agg(f.label, ', ' order by f.sort) into v_missing from app.lister_field f where f.state = 'required' and f.lister_type in ('all', coalesce(a.lister_type, 'all')) and coalesce(btrim(a.lister_answers ->> f.key), '') = '';
    if v_missing is not null then
      v := v || jsonb_build_object('code', 'lister_fields', 'level', 'block', 'title', 'Your lister details are incomplete', 'body', 'Still needed: ' || left(v_missing, 300) || '. Your rental agreements use these details.', 'fix_url', '/become-a-lister', 'fix_label', 'Complete my details');
    end if;
    if exists (select 1 from app.rent_request q where q.lister_id = a.id and q.status in ('confirmed', 'active', 'returned', 'closed') and q.payout_id is null and coalesce(q.lister_earnings_cents, 0) > 0)
       and not exists (select 1 from app.connect_account c where c.party_id = a.id and c.payouts_enabled) then
      v := v || jsonb_build_object('code', 'payout_account', 'level', 'warn', 'title', 'Set up your payouts', 'body', 'You have earnings waiting and no payout account yet.', 'fix_url', '/account/payouts', 'fix_label', 'Set up payouts');
    end if;
  end if;
  return jsonb_build_object('checks', v);
end $$;

-- ------------------------------------------------------------------ the birthday credit
create function app.api_birthday_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; m integer; d integer;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id') for update;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  begin m := (p ->> 'month')::integer; d := (p ->> 'day')::integer; exception when others then m := null; end;
  if m is null or d is null or m not between 1 and 12 or d not between 1 and extract(day from (make_date(2024, m, 1) + interval '1 month - 1 day'))::integer then raise exception 'Choose the month and the day of your birthday.' using errcode = 'P0001'; end if;
  if a.birthday_set_at is not null and a.birthday_set_at > now() - interval '365 days' and (a.birth_month, a.birth_day) is distinct from (m, d) then raise exception 'Your birthday can be changed once a year. Ask our team if it is wrong.' using errcode = 'P0001'; end if;
  update app.account set birth_month = m, birth_day = d, birthday_set_at = coalesce(case when (birth_month, birth_day) is not distinct from (m, d) then birthday_set_at end, now()) where id = a.id;
  return jsonb_build_object('ok', true);
end $$;
-- once a year, on the day: wallet credit for members with a confirmed email whose birthday was on file a month ahead
create function app.api_birthday_credits(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_today date := (now() at time zone 'America/Toronto')::date; r record; v_cents integer := coalesce(app.setting_int('birthday_credit_cents'), 0); v_notices jsonb := '[]';
begin
  if not app.setting_bool('birthday_credit_on') or v_cents <= 0 then return jsonb_build_object('notices', v_notices); end if;
  for r in update app.account a set birthday_credit_year = extract(year from v_today)::integer
     where a.birth_month = extract(month from v_today) and a.birth_day = extract(day from v_today) and a.birthday_credit_year is distinct from extract(year from v_today)::integer
       and a.email_verified_at is not null and a.suspended_at is null and a.deleted_at is null and a.birthday_set_at < now() - interval '30 days'
     returning a.id, a.email, a.name loop
    perform app.wallet_add(r.id, v_cents, 'gift', 'Birthday credit from Ajar');
    v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'account_birthday_credit', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'cents', v_cents, 'currency', app.base_currency())));
  end loop;
  return jsonb_build_object('notices', v_notices);
end $$;

-- ------------------------------------------------------------------ the social content plan
create table app.social_post (
  id         uuid primary key default gen_random_uuid(),
  month      date not null check (extract(day from month) = 1),
  channel    text not null check (channel in ('instagram', 'tiktok', 'facebook', 'x', 'linkedin')),
  day        date not null,
  theme      text not null check (length(theme) between 3 and 80),
  caption    text not null check (length(caption) between 10 and 2200),
  path       text check (path ~ '^/'),
  status     text not null default 'draft' check (status in ('draft', 'approved', 'rejected', 'posted')),
  decided_by uuid references app.staff (id) on delete set null,
  decided_at timestamptz,
  posted_at  timestamptz,
  posted_url text check (posted_url ~ '^https://' and length(posted_url) <= 300),
  created_at timestamptz not null default now(),
  unique (month, channel, day)
);
create index social_post_status on app.social_post (status, day);
create index social_post_staff on app.social_post (decided_by);
-- nothing is marked posted that was not approved first
create function app.social_post_guard() returns trigger language plpgsql as $$
begin
  if new.status = 'posted' and old.status is distinct from 'approved' then raise exception 'Approve this post before it is marked as posted.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger social_post_guard before update on app.social_post for each row execute function app.social_post_guard();

-- writes one month's drafts for every channel that has none: themes rotate over live categories, places and the
-- how-to pages, spread evenly over the month. Runs from the minute job on and after the 20th for the next month.
create function app.api_social_generate(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_today date := (now() at time zone 'America/Toronto')::date; v_month date; v_n integer := least(greatest(coalesce(app.setting_int('social_posts_per_channel'), 12), 1), 31); c text; i integer; v_made integer := 0;
  v_days integer; v_cats jsonb; v_places jsonb; x jsonb; v_theme text; v_cap text; v_path text; v_tag text;
begin
  begin v_month := date_trunc('month', coalesce(nullif(p ->> 'month', '')::date, case when extract(day from v_today) >= 20 then v_today + interval '1 month' else null end))::date;
  exception when others then raise exception 'Choose a month.' using errcode = 'P0001'; end;
  if v_month is null or not app.setting_bool('social_on') then return jsonb_build_object('created', 0, 'notices', '[]'::jsonb); end if;
  v_days := extract(day from (v_month + interval '1 month - 1 day'))::integer;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'examples', examples) order by sort), '[]') into v_cats from app.category where active;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by population desc nulls last), '[]') into v_places from (select * from app.place where active and tier = 'single' order by population desc nulls last limit 12) z;
  for c in select jsonb_array_elements_text(coalesce(app.setting('social_channels'), '[]'::jsonb)) loop
    continue when exists (select 1 from app.social_post where month = v_month and channel = c);
    v_tag := case c when 'instagram' then E'\n\n#rentdontbuy #sharingeconomy #ajar' when 'tiktok' then ' #rentdontbuy #ajar' else '' end;
    for i in 0 .. v_n - 1 loop
      case i % 4
        when 0 then x := v_cats -> ((i / 4 + extract(month from v_month)::integer) % greatest(jsonb_array_length(v_cats), 1));
          v_theme := 'Category: ' || coalesce(x ->> 'name', 'Rent anything'); v_path := case when x is null then '/rent' else '/rent/' || (x ->> 'id') end;
          v_cap := 'Need it for a weekend, not forever? Rent ' || lower(coalesce(x ->> 'name', 'almost anything')) || ' from people near you' || coalesce(' (' || lower(x ->> 'examples') || ')', '') || '. Verified people, a deposit hold, photos at pickup and return.';
        when 1 then x := v_places -> ((i / 4 + extract(month from v_month)::integer) % greatest(jsonb_array_length(v_places), 1));
          v_theme := 'City: ' || coalesce(x ->> 'name', 'Near you'); v_path := case when x is null then '/rent' else '/in/' || (x ->> 'id') end;
          v_cap := coalesce(x ->> 'name', 'Your city') || ': tools, cameras, party gear and more to rent from your neighbours. See what is listed this week.';
        when 2 then v_theme := 'Listers: earn from what you own'; v_path := '/list-your-items';
          v_cap := 'That pressure washer, tent or camera sits unused most of the year. List it on Ajar in a few minutes, choose your price and your days, and get paid after each rental.';
        else v_theme := case (i / 4) % 3 when 0 then 'How it works' when 1 then 'Trust and safety' else 'Tips: a smooth pickup' end;
          v_path := case (i / 4) % 3 when 0 then '/how-it-works' when 1 then '/trust-and-safety' else '/guide' end;
          v_cap := case (i / 4) % 3 when 0 then 'How renting on Ajar works: find it, ask for your days, pay once the lister says yes, pick it up. The deposit hold is let go after the return.'
            when 1 then 'Both sides check the item with photos at pickup and at return, so there is a clear record if something goes wrong. That is how strangers rent with confidence.'
            else 'Pickup tip: go through the checklist together and take the photos it asks for. Two minutes at pickup saves a long talk at the return.' end;
      end case;
      insert into app.social_post (month, channel, day, theme, caption, path) values (v_month, c, v_month + least(((i * v_days) / v_n), v_days - 1), v_theme, v_cap || v_tag, v_path) on conflict do nothing;
      if found then v_made := v_made + 1; end if;
    end loop;
  end loop;
  if v_made > 0 then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('The social plan for ' || to_char(v_month, 'FMMonth YYYY') || ' is ready: approve or edit ' || v_made || ' posts', 2, 'system', 'social_plan', 'marketing', '/staff/social?month=' || v_month, 'social:' || v_month)
      on conflict (subject) where done_at is null do nothing;
  end if;
  return jsonb_build_object('created', v_made, 'month', v_month, 'notices', case when v_made > 0 then jsonb_build_array(jsonb_build_object('code', 'staff_social_plan_ready', 'to', coalesce(nullif(app.staff_emails('marketing'), '[]'::jsonb), app.staff_emails('admin')),
    'data', jsonb_build_object('month', to_char(v_month, 'FMMonth YYYY'), 'month_date', v_month, 'count', v_made))) else '[]'::jsonb end);
end $$;
create function app.d_social(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_month date := date_trunc('month', coalesce(nullif(p ->> 'month', '')::date, (now() at time zone 'America/Toronto')::date))::date;
begin
  perform app.need_role('admin', 'marketing');
  return jsonb_build_object('month', v_month, 'months', (select coalesce(jsonb_agg(m order by m desc), '[]'::jsonb) from (select distinct month m from app.social_post) z),
    'counts', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from app.social_post where month = v_month group by 1) z),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'channel', s.channel, 'day', s.day, 'theme', s.theme, 'caption', s.caption, 'path', s.path, 'status', s.status, 'by', (select name from app.staff where id = s.decided_by), 'posted_url', s.posted_url)
      order by s.day, s.channel), '[]'::jsonb) from app.social_post s where s.month = v_month));
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Choose a month.' using errcode = 'P0001';
end $$;
create function app.d_social_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.social_post; v_do text := coalesce(p ->> 'do', '');
begin
  perform app.need_role('admin', 'marketing');
  select * into s from app.social_post where id = app.uuid_of(p, 'id') for update;
  if s.id is null then raise exception 'That post was not found.' using errcode = 'P0001'; end if;
  if v_do = 'save' then
    if s.status = 'posted' then raise exception 'A posted item cannot be changed.' using errcode = 'P0001'; end if;
    if length(btrim(coalesce(p ->> 'caption', ''))) < 10 then raise exception 'Write the caption (at least 10 characters).' using errcode = 'P0001'; end if;
    -- an edited post goes back to draft: the words that go out are the words that were approved
    update app.social_post set caption = left(btrim(p ->> 'caption'), 2200), status = 'draft', decided_by = null, decided_at = null where id = s.id;
  elsif v_do in ('approve', 'reject') then
    if s.status = 'posted' then raise exception 'This post is already out.' using errcode = 'P0001'; end if;
    update app.social_post set status = case v_do when 'approve' then 'approved' else 'rejected' end, decided_by = app.me(), decided_at = now() where id = s.id;
  elsif v_do = 'posted' then
    if coalesce(p ->> 'url', '') <> '' and p ->> 'url' !~ '^https://' then raise exception 'Paste the link to the post, starting with https://' using errcode = 'P0001'; end if;
    update app.social_post set status = 'posted', posted_at = now(), posted_url = nullif(left(p ->> 'url', 300), '') where id = s.id;
  elsif v_do = 'approve_all' then
    update app.social_post set status = 'approved', decided_by = app.me(), decided_at = now() where month = s.month and status = 'draft';
  else raise exception 'Choose what to do with the post.' using errcode = 'P0001';
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'social.' || v_do, s.id::text, jsonb_build_object('channel', s.channel, 'day', s.day));
  if not exists (select 1 from app.social_post where month = s.month and status = 'draft') then update app.todo set done_at = now() where subject = 'social:' || s.month and done_at is null; end if;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------ leads: where each came from, and merging duplicates
alter table app.lead add column origin jsonb not null default '{}' check (jsonb_typeof(origin) = 'object'), add column merged_into uuid references app.lead (id) on delete set null;
create index lead_merged_into on app.lead (merged_into);
alter table app.lead drop constraint lead_status_check;
alter table app.lead add constraint lead_status_check check (status in ('new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'spam', 'merged'));
-- only the known keys, short, so a crafted link cannot fill the table
create function app.lead_origin(p jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, left(v, 120)), '{}'::jsonb) from jsonb_each_text(case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end) e (k, v)
  where k in ('utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'referrer', 'landing', 'gclid', 'fbclid') and length(v) > 0 $$;
select pg_temp.patch_fn('app.lead_create(jsonb)'::regprocedure, $o$insert into app.lead (name, email, phone, message, source, path, visitor, form, consent_marketing, dedupe, brand_id, account_id)$o$, $n$insert into app.lead (origin, name, email, phone, message, source, path, visitor, form, consent_marketing, dedupe, brand_id, account_id)$n$);
select pg_temp.patch_fn('app.lead_create(jsonb)'::regprocedure, $o$    values (nullif(left(btrim(coalesce(p ->> 'name', '')), 80), ''), v_email, v_phone, nullif(left(btrim(coalesce(p ->> 'message', '')), 2000), ''), coalesce(nullif(p ->> 'source', ''), 'website'),$o$,
  $n$    values (app.lead_origin(p -> 'origin'), nullif(left(btrim(coalesce(p ->> 'name', '')), 80), ''), v_email, v_phone, nullif(left(btrim(coalesce(p ->> 'message', '')), 2000), ''),
            coalesce(nullif(p ->> 'source', ''), nullif(app.lead_origin(p -> 'origin') ->> 'utm_source', ''), case when app.lead_origin(p -> 'origin') ? 'gclid' then 'google_ads' when app.lead_origin(p -> 'origin') ? 'fbclid' then 'meta_ads' end, 'website'),$n$);
create function app.d_lead_duplicates(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'support', 'marketing');
  return jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('keep', jsonb_build_object('id', a.id, 'name', a.name, 'email', a.email, 'phone', a.phone, 'source', a.source, 'created_at', a.created_at),
      'other', jsonb_build_object('id', b.id, 'name', b.name, 'email', b.email, 'phone', b.phone, 'source', b.source, 'created_at', b.created_at), 'same', case when a.email = b.email then 'email' else 'phone' end) order by b.created_at desc), '[]'::jsonb)
    from app.lead a join app.lead b on b.created_at > a.created_at and b.id <> a.id and ((a.email is not null and a.email = b.email) or (a.phone is not null and a.phone = b.phone))
    where a.status not in ('merged', 'spam') and b.status not in ('merged', 'spam')
      and not exists (select 1 from app.lead c where c.created_at < a.created_at and c.status not in ('merged', 'spam') and ((c.email is not null and c.email = a.email) or (c.phone is not null and c.phone = a.phone)))));
end $$;
create function app.d_lead_merge(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare k app.lead; o app.lead;
begin
  perform app.need_role('admin', 'support', 'marketing');
  select * into k from app.lead where id = app.uuid_of(p, 'keep') and status not in ('merged', 'spam') for update;
  select * into o from app.lead where id = app.uuid_of(p, 'other') and status <> 'merged' for update;
  if k.id is null or o.id is null or k.id = o.id then raise exception 'Choose two different leads.' using errcode = 'P0001'; end if;
  if not ((k.email is not null and k.email = o.email) or (k.phone is not null and k.phone = o.phone)) then raise exception 'These leads do not share an email or a phone number.' using errcode = 'P0001'; end if;
  update app.lead_note set lead_id = k.id where lead_id = o.id;
  insert into app.lead_note (lead_id, body, author) values (k.id, left('Merged with a later lead from ' || o.source || coalesce(' (' || nullif(o.origin ->> 'utm_campaign', '') || ')', '') || coalesce(': ' || o.message, ''), 2000), app.me());
  update app.lead set name = coalesce(name, o.name), email = coalesce(email, o.email), phone = coalesce(phone, o.phone), account_id = coalesce(account_id, o.account_id), consent_marketing = consent_marketing or o.consent_marketing,
    origin = o.origin || origin, updated_at = now() where id = k.id;
  update app.lead set status = 'merged', merged_into = k.id, dedupe = null, updated_at = now() where id = o.id;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'lead.merged', k.id::text, jsonb_build_object('other', o.id));
  return jsonb_build_object('ok', true, 'id', k.id);
end $$;

insert into app.api_allow (name) values ('notify_prefs'), ('notify_prefs_save'), ('notify_digest_due'), ('terms_pending'), ('terms_ack'), ('data_checks'), ('birthday_set'), ('birthday_credits'), ('social_generate');
insert into app.door_allow (call, name) values ('staff_read', 'terms_pending'), ('staff_do', 'terms_ack'), ('admin_read', 'terms_notices'), ('admin_do', 'terms_publish'), ('staff_read', 'social'), ('staff_do', 'social_decide'), ('staff_read', 'lead_duplicates'), ('staff_do', 'lead_merge');
insert into app.door_area (name, area) values ('terms_notices', 'settings'), ('terms_publish', 'settings'), ('social', 'content'), ('social_decide', 'content'), ('lead_duplicates', 'users'), ('lead_merge', 'users');
select app.posture(array['notify_type', 'notify_pref', 'notify_setting', 'notify_digest_item', 'terms_notice', 'terms_ack', 'social_post']);
update app.schema_marker set version = 74, applied_at = now();
