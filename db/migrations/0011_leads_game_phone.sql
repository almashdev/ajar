-- Leads, the prize game, marketing consent and the shared phone line's Ajar tab (ported from carmacars 0090 contact
-- capture, 0069 and 0100 discount games (the prize is drawn by the database), 0094 consents; adapted to the shared line:
-- greetings never name a business, the number is the shared one, STOP covers every business).
alter table app.lead drop constraint lead_status_check;
alter table app.lead add constraint lead_status_check check (status in ('new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'spam'));
alter table app.lead add column form text not null default 'contact', add column consent_marketing boolean not null default false, add column last_contact_at timestamptz,
  add column next_step text, add column hold_until timestamptz, add column account_id uuid references app.account (id) on delete set null,
  add column dedupe text, add column alerted_at timestamptz, add column updated_at timestamptz not null default now(),
  add constraint lead_phone_e164 check (phone is null or app.is_e164(phone));
create unique index lead_dedupe on app.lead (dedupe) where dedupe is not null;
create index lead_phone on app.lead (phone) where phone is not null;
create index lead_created on app.lead (created_at desc, id);
create table app.lead_note (
  id       bigint generated always as identity primary key,
  lead_id  uuid not null references app.lead (id) on delete cascade,
  body     text not null check (length(body) between 1 and 2000),
  author   uuid references app.staff (id) on delete set null,
  at       timestamptz not null default now()
);
create index lead_note_lead on app.lead_note (lead_id, at);

insert into app.brand (id, name, hours_line) values ('ajar', 'Ajar', 'Every day, 9 am to 9 pm Eastern');

-- A lead from a form, a missed call or the game. The same person on the same form on the same day is one lead.
create function app.lead_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v uuid; v_new boolean := false; v_email text := nullif(lower(btrim(coalesce(p ->> 'email', ''))), ''); v_phone text := nullif(p ->> 'phone', '');
begin
  if v_email is null and v_phone is null then raise exception 'Leave an email address or a phone number so we can reply.' using errcode = 'P0001'; end if;
  select id into v from app.lead where dedupe = p ->> 'dedupe';
  if v is null then
    insert into app.lead (name, email, phone, message, source, path, visitor, form, consent_marketing, dedupe, brand_id, account_id)
    values (nullif(left(btrim(coalesce(p ->> 'name', '')), 80), ''), v_email, v_phone, nullif(left(btrim(coalesce(p ->> 'message', '')), 2000), ''), coalesce(nullif(p ->> 'source', ''), 'website'),
            nullif(p ->> 'path', ''), nullif(p ->> 'visitor', ''), coalesce(nullif(p ->> 'form', ''), 'contact'), coalesce((p ->> 'consent_marketing')::boolean, false), nullif(p ->> 'dedupe', ''), 'ajar',
            (select id from app.account where email = v_email))
    on conflict (dedupe) where dedupe is not null do nothing returning id into v;
    v_new := v is not null;
    if v is null then select id into v from app.lead where dedupe = p ->> 'dedupe'; end if;
  end if;
  if v_new then
    -- implied consent for this business only; one business's consent never covers another
    if v_email is not null then insert into app.contact_consent (email, brand_id, channel, status, basis) values (v_email, 'ajar', 'email', 'granted', case when coalesce((p ->> 'consent_marketing')::boolean, false) then 'express' else 'implied' end); end if;
    perform app.act('lead', 'A new lead came in from the ' || coalesce(nullif(p ->> 'form', ''), 'contact') || ' form', '/staff/leads/' || v, 'created', 'lead', v::text);
    perform app.live_bump(array['leads']);
  end if;
  return jsonb_build_object('id', v, 'new', v_new);
end $$;

-- One-click unsubscribe: marketing email for this business stops at once. Transactional email is separate.
create function app.unsubscribe(p_email text) returns void
language plpgsql security definer set search_path = app as $$
declare v text := lower(btrim(p_email));
begin
  insert into app.email_suppression (address, reason) values (v, 'unsubscribe') on conflict (address) do nothing;
  insert into app.contact_consent (email, brand_id, channel, status, basis) values (v, 'ajar', 'email', 'withdrawn', 'express');
  update app.account set marketing_email = false where email = v;
  update app.notification_outbox set status = 'suppressed' where to_address = v and category = 'marketing' and status = 'queued';
end $$;

-- The prize game. The database draws the prize; nothing in the browser can change it.
create table app.game_prize (
  id      text primary key check (id ~ '^[a-z][a-z0-9_]{1,29}$'),
  label   text not null,
  kind    text not null check (kind in ('fee_percent', 'replay')),
  value   integer not null default 0 check (value between 0 and 100),
  weight  integer not null check (weight >= 0),
  active  boolean not null default true
);
insert into app.game_prize (id, label, kind, value, weight) values
  ('fee_25', '25% off the service fee on your first rental', 'fee_percent', 25, 50),
  ('fee_50', '50% off the service fee on your first rental', 'fee_percent', 50, 30),
  ('fee_100', 'No service fee on your first rental', 'fee_percent', 100, 8),
  ('again', 'another go', 'replay', 0, 12);
create table app.game_play (
  id         uuid primary key default gen_random_uuid(),
  visitor    text not null,
  prize_id   text not null references app.game_prize (id),
  drawn_at   timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_at timestamptz,
  code       text unique,
  lead_id    uuid references app.lead (id) on delete set null
);
create index game_play_visitor on app.game_play (visitor, drawn_at desc);
-- Codes won in the game, kept for the payments release to honour at checkout.
create table app.promo_code (
  code        text primary key,
  kind        text not null check (kind in ('fee_percent')),
  value       integer not null check (value between 1 and 100),
  email       text,
  expires_at  timestamptz not null,
  redeemed_at timestamptz,
  created_at  timestamptz not null default now()
);

create function app.game_draw(p_visitor text) returns jsonb
language plpgsql security definer set search_path = app as $$
declare cfg jsonb := app.setting('game_cfg'); g app.game_play; pz app.game_prize; v_roll numeric; v_total integer; v_today integer; v_replay boolean := false;
begin
  if not coalesce((cfg ->> 'on')::boolean, false) then return jsonb_build_object('state', 'off'); end if;
  if length(coalesce(p_visitor, '')) < 8 then return jsonb_build_object('state', 'off'); end if;
  if exists (select 1 from app.game_play where visitor = p_visitor and claimed_at is not null and claimed_at > now() - make_interval(days => coalesce((cfg ->> 'claim_days')::integer, 30))) then
    return jsonb_build_object('state', 'claimed');
  end if;
  -- a prize won and not claimed yet is kept: the same prize comes back, never a second draw to fish for a better one
  select p.* into g from app.game_play p join app.game_prize z on z.id = p.prize_id where p.visitor = p_visitor and p.claimed_at is null and p.expires_at > now() and z.kind <> 'replay' order by p.drawn_at desc limit 1;
  if g.id is not null then
    select * into pz from app.game_prize where id = g.prize_id;
    return jsonb_build_object('state', 'saved', 'play', g.id, 'prize', pz.id, 'label', pz.label, 'replay', false);
  end if;
  select count(*) into v_today from app.game_play where visitor = p_visitor and drawn_at > now() - interval '1 day';
  if v_today >= coalesce((cfg ->> 'per_day')::integer, 2) + 1 then return jsonb_build_object('state', 'later'); end if;
  v_replay := exists (select 1 from app.game_play p join app.game_prize z on z.id = p.prize_id where p.visitor = p_visitor and z.kind = 'replay' and p.drawn_at > now() - interval '1 day');
  select coalesce(sum(weight), 0) into v_total from app.game_prize where active and (not v_replay or kind <> 'replay');
  if v_total = 0 then return jsonb_build_object('state', 'off'); end if;
  v_roll := random() * v_total;
  select z.* into pz from (select *, sum(weight) over (order by id) as upto from app.game_prize where active and (not v_replay or kind <> 'replay')) z where z.upto > v_roll order by z.upto limit 1;
  insert into app.game_play (visitor, prize_id, expires_at) values (p_visitor, pz.id, now() + interval '14 days') returning * into g;
  return jsonb_build_object('state', 'won', 'play', g.id, 'prize', pz.id, 'label', pz.label, 'replay', pz.kind = 'replay',
    'slices', (select jsonb_agg(jsonb_build_object('id', id, 'label', label) order by id) from app.game_prize where active));
end $$;

create function app.game_claim(p_visitor text, p_name text, p_email text, p_phone text, p_path text) returns jsonb
language plpgsql security definer set search_path = app as $$
declare g app.game_play; pz app.game_prize; v_code text; v_lead jsonb; v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
begin
  select p.* into g from app.game_play p join app.game_prize z on z.id = p.prize_id where p.visitor = p_visitor and p.claimed_at is null and p.expires_at > now() and z.kind <> 'replay' order by p.drawn_at desc limit 1 for update of p;
  if g.id is null then raise exception 'There is no prize waiting. Play the game first.' using errcode = 'P0001'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then raise exception 'Enter your email address so we can send your code.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.promo_code where email = v_email and redeemed_at is null and expires_at > now()) then raise exception 'A code was already sent to this email address. Check your inbox.' using errcode = 'P0001'; end if;
  select * into pz from app.game_prize where id = g.prize_id;
  v_code := 'AJAR-' || upper(left(replace(gen_random_uuid()::text, '-', ''), 8));
  v_lead := app.lead_create(jsonb_build_object('name', p_name, 'email', v_email, 'phone', p_phone, 'source', 'game', 'form', 'game', 'path', p_path, 'visitor', p_visitor,
    'message', 'Won in the game: ' || pz.label, 'dedupe', 'game:' || v_email));
  insert into app.promo_code (code, kind, value, email, expires_at) values (v_code, 'fee_percent', pz.value, v_email, now() + interval '90 days');
  update app.game_play set claimed_at = now(), code = v_code, lead_id = (v_lead ->> 'id')::uuid where id = g.id;
  return jsonb_build_object('code', v_code, 'label', pz.label, 'email', v_email, 'name', app.first_name(p_name), 'expires_at', now() + interval '90 days');
end $$;

-- The Ajar tab of the call helper. Greetings carry the staff member's own name and no business name; numbers are
-- settings tokens ({{renter_fee_percent}}), never typed.
insert into app.call_script (brand_id, kind, code, title, body) values
  ('ajar', 'situation', 'how_it_works', 'How renting works', '{"steps": ["Greet with your own name only.", "Ask what they want to rent or list, and where.", "Explain: browse, send a rent request with dates, the lister answers, we confirm.", "Say the service fee is {{renter_fee_percent}} percent of the rental; nothing is charged for sending a request.", "Offer to text the link to the category page."]}'),
  ('ajar', 'situation', 'rent_request', 'A rent request', '{"steps": ["Find the request by its number or the caller''s phone.", "Read the status aloud in plain words.", "If it waits on the lister: say listers have {{request_expiry_hours}} hours to answer, then we step in.", "If accepted: confirm the dates and send the payment link.", "Add a note on the request."]}'),
  ('ajar', 'situation', 'lister_questions', 'Lister questions (listing, payouts)', '{"steps": ["Find the lister by phone.", "Listing not live: read the missing items or the review reason from the listing.", "Commission is {{lister_commission_percent}} percent of the rental subtotal.", "Payout timing and method: read the payouts setting; do not promise a date.", "Add a note."]}'),
  ('ajar', 'situation', 'pickup_return', 'Pickup or return', '{"steps": ["Trust and Safety lane. Find the confirmed rental.", "Confirm the day, the area and who is meeting.", "Never read out the other side''s phone or email; offer to pass a message.", "Late return: note the time and tell both sides what happens next.", "Add a note."]}'),
  ('ajar', 'situation', 'damage_dispute', 'Damage or dispute', '{"steps": ["Trust and Safety lane. Stay calm and collect facts only.", "Ask for photos through the request page, not by text.", "Do not decide fault on the call.", "Open a to-do for Trust and Safety with the request number.", "Tell the caller when they will hear back."]}'),
  ('ajar', 'situation', 'account_id', 'Account or ID check', '{"steps": ["Confirm the caller by the email on the account, never by reading it to them.", "Sign-in trouble: send a sign-in link.", "Suspended account: say the team will review, open a to-do.", "ID questions: ID checks start with paid rentals; nothing is needed to browse or send a request."]}'),
  ('ajar', 'faq', 'fees', 'What does it cost?', '{"a": "Listing is free. Renters pay a service fee of {{renter_fee_percent}} percent of the rental. Listers keep the rental price less a commission of {{lister_commission_percent}} percent.", "keywords": ["fee", "cost", "price", "commission"]}'),
  ('ajar', 'faq', 'deposit', 'Is there a deposit?', '{"a": "Some categories carry a refundable deposit hold. The amount is shown on the listing before you send a request.", "keywords": ["deposit", "hold"]}'),
  ('ajar', 'faq', 'contact', 'Can I get the other person''s number?', '{"a": "Messages go through the request page so both sides stay protected. We pass urgent messages on for you.", "keywords": ["phone", "number", "contact", "email"]}'),
  ('ajar', 'faq', 'answer_time', 'How long until the lister answers?', '{"a": "Listers have {{request_expiry_hours}} hours. After that our team follows up for you.", "keywords": ["wait", "answer", "how long"]}');

do $$
declare t text;
begin
  foreach t in array array['lead_note', 'game_prize', 'game_play', 'promo_code'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
update app.schema_marker set version = 11, applied_at = now();
