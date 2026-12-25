-- 0160 REQ-123: unfinished forms and the phone box become leads, with one set of follow-up rules (kit leads 0.63.0).
-- 1. the switches and times, in Admin > Settings > Leads;
-- 2. what the kit asks of Ajar: who counts as the same person, who has sent it after all, who never gets an email;
-- 3. the kit's part, as it ships (packages/kit/src/sql/leads.sql.tmpl);
-- 4. the calls of the site, the desk (take, give back, outcome) and the filters of the Leads list.
-- No account is opened for a typed address, and no marketing consent is written for it.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('lead_capture_on', 'true', 'Keep a contact typed into a form that is not sent', 'leads', false),
  ('lead_capture_minutes', '10', 'Minutes before an unsent form becomes a lead', 'leads', false),
  ('lead_finish_on', 'true', 'Send one email with a link to finish the form', 'leads', false),
  ('lead_finish_minutes', '60', 'Minutes before the email to finish the form', 'leads', false),
  ('lead_follow_minutes', '30', 'Minutes before a new lead that nobody contacted becomes a To do', 'leads', false),
  ('lead_claim_minutes', '15', 'Minutes to make contact after taking a lead, then it is free again (0: no limit)', 'leads', false),
  ('lead_keep_days', '180', 'Days to keep what was typed into an unsent form', 'leads', false),
  ('phone_box_photos', 'true', 'Ask for a phone number on the photos', 'leads', true),
  ('phone_box_dates', 'true', 'Ask for a phone number on the full calendar', 'leads', true),
  ('phone_box_free', '4', 'Photos anyone sees before the phone box', 'leads', true),
  ('phone_box_skip', 'true', 'Offer "Skip for now" in the phone box', 'leads', true);

-- 2. what the kit asks of Ajar
create type app.lead_who as (name text, email text, phone text, account_id uuid, form text, since timestamptz);
create function app.lead_opt(p_key text) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select case when jsonb_typeof(value) = 'boolean' then (value = 'true'::jsonb)::int else (value #>> '{}')::int end from app.setting where key = 'lead_' || p_key $$;
create function app.lead_account(p_account uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('name', name, 'email', email, 'phone', case when app.is_e164(phone) then phone end) from app.account where id = p_account and suspended_at is null and deleted_at is null $$;
-- a request, a question to a shop, a wanted request, a note about a shop or any sent form since: the person did it
create function app.lead_sent_since(p app.lead_who) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  with who as (select a.id, a.created_at from app.account a where a.id = p.account_id or lower(a.email) = p.email)
  select exists (select 1 from app.rent_request q join who w on w.id = q.renter_id where q.created_at >= p.since)
      or exists (select 1 from app.item_ask q join who w on w.id = q.renter_id where q.created_at >= p.since)
      or exists (select 1 from app.quote_request q where q.created_at >= p.since and (q.renter_id in (select id from who) or lower(q.contact_email) = p.email))
      or exists (select 1 from app.shop_note n where n.created_at >= p.since and lower(n.email) = p.email)
      or exists (select 1 from app.lead l where l.created_at >= p.since and l.source not in ('unfinished_form', 'phone_box') and l.status <> 'spam' and (l.email = p.email or l.phone = p.phone))
      or p.form = 'signup' and exists (select 1 from who) $$;
-- never an email: said no, switched it off, or an address that belongs to a shop we only found on a map
create function app.lead_quiet(p app.lead_who) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select c.status = 'withdrawn' from app.contact_consent c where lower(c.email) = p.email and c.brand_id = 'ajar' and c.channel = 'email' order by c.at desc, c.id desc limit 1), false)
      or exists (select 1 from app.account a where lower(a.email) = p.email and (not a.marketing_email or a.suspended_at is not null or a.deleted_at is not null))
      or exists (select 1 from app.source_business b where lower(b.email) = p.email and (b.claimed_at is null or b.opted_out_at is not null)) $$;
create function app.lead_open(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid; v_new boolean := false; v_email text := nullif(p ->> 'email', ''); v_phone text := nullif(p ->> 'phone', ''); v_account uuid := nullif(p ->> 'account_id', '')::uuid; v_offers boolean := coalesce((p ->> 'offers')::boolean, false) and v_phone is not null;
  v_what text := case when p ->> 'source' = 'phone_box' then 'Left a number in the phone box' else 'Started a form and did not send it' end || coalesce(', on ' || nullif(p ->> 'about', ''), '') || '.'; a app.account;
begin
  if v_account is not null then select * into a from app.account where id = v_account and suspended_at is null; end if;
  -- a tick in the box never undoes a STOP: only a START from that phone does
  v_offers := v_offers and coalesce((select c.status from app.contact_consent c where c.phone = v_phone and c.brand_id = 'ajar' and c.channel = 'text' order by c.at desc, c.id desc limit 1), '') <> 'withdrawn';
  perform pg_advisory_xact_lock(hashtextextended('lead_open:' || coalesce(v_phone, v_email), 0));
  select id into v from app.lead where status in ('new', 'contacted', 'qualified', 'quoted') and merged_into is null and created_at > now() - interval '60 days'
     and (email = v_email or phone = v_phone or account_id = a.id) order by created_at desc limit 1;
  if v is not null then
    update app.lead set name = coalesce(name, nullif(p ->> 'name', ''), a.name), email = coalesce(email, v_email, a.email), phone = coalesce(phone, v_phone), consent_marketing = consent_marketing or v_offers, updated_at = now() where id = v;
    insert into app.lead_note (lead_id, body) values (v, v_what);
  else
    insert into app.lead (name, email, phone, source, path, visitor, form, consent_marketing, brand_id, account_id)
    values (coalesce(nullif(p ->> 'name', ''), a.name), coalesce(v_email, a.email), v_phone, p ->> 'source', nullif(p ->> 'about', ''), nullif(p ->> 'visitor', ''), p ->> 'form', v_offers, 'ajar', a.id) returning id into v;
    v_new := true;
    perform app.act('lead', 'A new lead: ' || lower(left(v_what, 1)) || substr(v_what, 2), '/staff/leads/' || v, 'created', 'lead', v::text);
  end if;
  if v_offers then insert into app.contact_consent (phone, brand_id, channel, status, basis) values (v_phone, 'ajar', 'text', 'granted', 'express'); end if;
  perform app.live_bump(array['leads']);
  return jsonb_build_object('id', v, 'new', v_new);
end $$;
create function app.lead_say(p_lead uuid, p_staff uuid, p_text text) returns void language sql security definer set search_path = app, pg_temp as $$
  insert into app.lead_note (lead_id, body, author) values (p_lead, left(p_text, 2000), p_staff) $$;
-- one open To do for a lead: for its owner, or for Support when nobody has it
create function app.lead_todo(p_lead uuid, p_title text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare o app.staff;
begin
  if not exists (select 1 from app.lead where id = p_lead) then delete from app.todo where subject = 'lead:' || p_lead; return; end if;
  if p_title is null then update app.todo set done_at = now() where subject = 'lead:' || p_lead and done_at is null; return; end if;
  select s.* into o from app.staff s join app.lead l on l.owner_id = s.id where l.id = p_lead and s.active;
  insert into app.todo (title, priority, source, kind, role, url, subject, assignee_staff_id) values (left(p_title, 160), 1, 'system', 'lead', coalesce(nullif(o.role, 'admin'), 'support'), '/staff/leads/' || p_lead, 'lead:' || p_lead, o.id)
  on conflict (subject) where done_at is null do update set title = excluded.title, assignee_staff_id = excluded.assignee_staff_id, role = excluded.role;
  perform app.live_bump(array['todos']);
end $$;
-- the same rule as the rest of the Leads list: Sales works the leads it holds
create function app.lead_may(p_staff uuid, p_lead uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.lead l, app.staff s where l.id = p_lead and s.id = p_staff and s.active and (s.role in ('admin', 'support') or s.role = 'marketing' and l.owner_id = s.id)) $$;
create function app.lead_form_sent(p_lead uuid, p_form text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.lead_note (lead_id, body) values (p_lead, 'They sent the form after all.');
  perform app.live_bump(array['leads']);
end $$;

-- 3. the kit's part
-- Leads from unfinished forms and from the phone box, with the rules to follow them up (kit leads, REQ-123).
-- Apply after platform, signals, alerts and lead-dashboard (app.dash_wins closes a lead as won).
-- The brand writes BEFORE this file, over its own tables (tests/fixtures/leads-brand.sql is a whole example):
--   create type app.lead_who as (name text, email text, phone text, account_id uuid, form text, since timestamptz);
--   app.lead_opt(p_key text) returns integer       its settings; switches are 1 or 0: capture_on, capture_minutes (typed and not
--       sent for so long: a lead), finish_on, finish_minutes (the one "finish your request" email), follow_minutes (a To do for a
--       lead nobody contacted), claim_minutes (a claim without contact ends; 0: never), keep_days
--   app.lead_account(p_account uuid) returns jsonb            name, email and phone of a signed-in person
--   app.lead_sent_since(p app.lead_who) returns boolean       did this person send the form, or anything like it, since p.since?
--   app.lead_quiet(p app.lead_who) returns boolean            true: never an email about it (unsubscribed, said no, not ours to write to)
--   app.lead_open(p jsonb) returns jsonb                      {id, new}: the open lead of this person, or a new one. p: name, email,
--       phone, source (unfinished_form or phone_box), form, about, visitor, account_id, offers (true: agreed to offers by text)
--   app.lead_say(p_lead uuid, p_staff uuid, p_text text) returns void       a line on the lead's history
--   app.lead_todo(p_lead uuid, p_title text) returns void     opens the one follow-up To do of a lead; a null title closes it, and
--       deletes every To do of a lead that is gone (its title may name the person)
--   app.lead_may(p_staff uuid, p_lead uuid) returns boolean   may this person work this lead?
--   app.lead_form_sent(p_lead uuid, p_form text) returns void the form of an unfinished lead was sent after all
create table app.lead_capture (
  id         uuid primary key default gen_random_uuid(),
  browser    uuid not null,
  form       text not null check (form ~ '^[a-z][a-z0-9_]{1,39}$'),
  about      text check (length(about) <= 200),
  name       text check (length(name) <= 80),
  email      text check (email ~ '^[^@[:space:]]+@[^@[:space:]]+$' and length(email) <= 254),
  phone      text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  visitor    text,
  account_id uuid,
  finish     boolean not null default true,
  lead_id    uuid references app.lead (id) on delete set null,
  created_at timestamptz not null default now(),
  typed_at   timestamptz not null default now(),
  sent_at    timestamptz,
  asked_at   timestamptz,
  check (email is not null or phone is not null)
);
create unique index lead_capture_open on app.lead_capture (browser, form) where sent_at is null;
create index lead_capture_waiting on app.lead_capture (typed_at) where sent_at is null;
create index lead_capture_lead on app.lead_capture (lead_id);
create index lead_capture_email on app.lead_capture (email);
create index lead_capture_account on app.lead_capture (account_id);
create table app.lead_box_day (
  day date not null, kind text not null check (kind in ('photos', 'dates')),
  shown integer not null default 0, given integer not null default 0, skipped integer not null default 0, closed integer not null default 0,
  primary key (day, kind)
);
alter table app.lead_capture enable row level security;
alter table app.lead_box_day enable row level security;
revoke all on app.lead_capture, app.lead_box_day from public, anon, authenticated;
grant select on app.lead_capture, app.lead_box_day to service_role;
alter table app.lead add column if not exists last_contact_at timestamptz, add column if not exists claim_until timestamptz, add column if not exists follow_up_at timestamptz, add column if not exists lost_why text;
create index if not exists lead_follow_up on app.lead (follow_up_at) where follow_up_at is not null;
create index if not exists lead_claim_until on app.lead (claim_until) where claim_until is not null;

-- what a person left in a form, as soon as they leave the field. One open row for each browser and form.
create function app.lead_typed(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare
  v_browser uuid := (p ->> 'browser')::uuid; v_account uuid := nullif(p ->> 'account_id', '')::uuid; v jsonb := '{}'; c app.lead_capture; o app.lead_capture; v_other boolean := false; v_over boolean := false;
  v_name text := nullif(p ->> 'name', ''); v_email text := lower(nullif(p ->> 'email', '')); v_phone text := nullif(p ->> 'phone', '');
begin
  if app.lead_opt('capture_on') is distinct from 1 then return jsonb_build_object('ok', false); end if;
  if v_account is not null then v := coalesce(app.lead_account(v_account), '{}'); end if;
  v_name := coalesce(v_name, v ->> 'name'); v_email := coalesce(v_email, v ->> 'email'); v_phone := coalesce(v_phone, v ->> 'phone');
  if v_email is null and v_phone is null then
    -- a form with no contact fields: the number or address this browser left before
    select x.name, x.email, x.phone into v_name, v_email, v_phone from app.lead_capture x where x.browser = v_browser and x.typed_at > now() - interval '90 days' order by x.typed_at desc limit 1;
    if v_email is null and v_phone is null then return jsonb_build_object('ok', false); end if;
  end if;
  -- another email, or another phone with no email that matches: another person, whose contact never mixes with the one before.
  -- A lead that is over is not opened again: the row starts anew.
  select * into o from app.lead_capture where browser = v_browser and form = p ->> 'form' and sent_at is null for update;
  if o.id is not null then
    v_other := case when v_email is not null and o.email is not null then v_email <> o.email else coalesce(v_phone <> o.phone, false) end;
    v_over := exists (select 1 from app.lead l where l.id = o.lead_id and l.status in ('won', 'lost', 'spam', 'merged'));
  end if;
  insert into app.lead_capture as t (browser, form, about, name, email, phone, visitor, account_id, finish)
  values (v_browser, p ->> 'form', left(p ->> 'about', 200), left(v_name, 80), v_email, v_phone, p ->> 'visitor', v_account, coalesce((p ->> 'finish')::boolean, true))
  on conflict (browser, form) where sent_at is null do update set about = coalesce(excluded.about, t.about),
    name = case when v_other then excluded.name else coalesce(excluded.name, t.name) end, email = case when v_other then excluded.email else coalesce(excluded.email, t.email) end,
    phone = case when v_other then excluded.phone else coalesce(excluded.phone, t.phone) end, account_id = case when v_other then excluded.account_id else coalesce(excluded.account_id, t.account_id) end,
    lead_id = case when v_other or v_over then null else t.lead_id end, asked_at = case when v_other then null else t.asked_at end, created_at = case when v_other or v_over then now() else t.created_at end,
    visitor = excluded.visitor, typed_at = now()
  returning * into c;
  -- already a lead: a corrected or added contact goes on it while nobody has used the old one
  if c.lead_id is not null then
    update app.lead set name = coalesce(c.name, name), email = coalesce(c.email, email), phone = coalesce(c.phone, phone) where id = c.lead_id and source = 'unfinished_form' and status = 'new' and last_contact_at is null;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- the form went through: nobody follows up on it any more
create function app.lead_form_done(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.lead_capture;
begin
  update app.lead_capture set sent_at = now() where browser = (p ->> 'browser')::uuid and form = p ->> 'form' and sent_at is null returning * into c;
  if c.lead_id is not null then
    perform app.lead_form_sent(c.lead_id, c.form);
    update app.lead set follow_up_at = null where id = c.lead_id and last_contact_at is null;
    perform app.lead_todo(c.lead_id, null);
  end if;
  return jsonb_build_object('ok', c.id is not null);
end $$;

-- the visitor chose the least: what this browser typed and did not send is deleted
create function app.lead_forget(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  delete from app.lead_capture where browser = (p ->> 'browser')::uuid and sent_at is null;
  return jsonb_build_object('ok', true);
end $$;

create function app.lead_box_count(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.lead_box_day as d (day, kind, shown, given, skipped, closed)
  values ((now() at time zone 'America/Toronto')::date, p ->> 'kind', (p ->> 'e' = 'shown')::int, (p ->> 'e' = 'given')::int, (p ->> 'e' = 'skipped')::int, (p ->> 'e' = 'closed')::int)
  on conflict (day, kind) do update set shown = d.shown + excluded.shown, given = d.given + excluded.given, skipped = d.skipped + excluded.skipped, closed = d.closed + excluded.closed;
  return jsonb_build_object('ok', true);
end $$;

-- a number given to the phone box: a lead at once, because the person gave it on purpose
create function app.lead_phone(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb; v_form text := case when p ->> 'kind' = 'dates' then 'dates_box' else 'photo_box' end; v_account uuid := nullif(p ->> 'account_id', '')::uuid;
begin
  v := app.lead_open(jsonb_build_object('phone', p ->> 'phone', 'source', 'phone_box', 'form', v_form, 'about', p ->> 'about', 'visitor', p ->> 'visitor', 'account_id', v_account, 'offers', coalesce((p ->> 'offers')::boolean, false)));
  insert into app.lead_capture (browser, form, about, phone, visitor, account_id, finish, lead_id, sent_at)
  values ((p ->> 'browser')::uuid, v_form, left(p ->> 'about', 200), p ->> 'phone', p ->> 'visitor', v_account, false, (v ->> 'id')::uuid, now());
  if (v ->> 'new')::boolean then update app.lead set follow_up_at = now() + make_interval(mins => app.lead_opt('follow_minutes')) where id = (v ->> 'id')::uuid; end if;
  perform app.lead_box_count(jsonb_build_object('kind', case when v_form = 'dates_box' then 'dates' else 'photos' end, 'e', 'given'));
  return v;
end $$;

-- Taking a lead. With an id that one; without, the next free one: today's first, then the oldest. A claim that leads to no contact
-- within claim_minutes ends by itself.
create function app.lead_take(p_staff uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := nullif(p ->> 'id', '')::uuid; v_owner uuid; v_mins integer := coalesce(app.lead_opt('claim_minutes'), 0); v_next boolean := nullif(p ->> 'id', '') is null;
begin
  if p_staff is null then raise exception 'Sign in first.' using errcode = 'P0001'; end if;
  if v_next then
    select l.id into v_id from app.lead l where l.owner_id is null and l.status in ('new', 'contacted') and (l.email is not null or l.phone is not null)
     order by (l.created_at > now() - interval '24 hours') desc, l.created_at limit 1 for update skip locked;
    if v_id is null then raise exception 'No lead is waiting. Well done.' using errcode = 'P0001'; end if;
  end if;
  select l.owner_id into v_owner from app.lead l where l.id = v_id for update;
  if not found or not (v_next or app.lead_may(p_staff, v_id)) then raise exception 'That lead was not found.' using errcode = 'P0001'; end if;
  if v_owner is not null and v_owner <> p_staff then raise exception 'Somebody took this lead just before you.' using errcode = 'P0001'; end if;
  update app.lead set owner_id = p_staff, claim_until = case when v_mins > 0 and last_contact_at is null then now() + make_interval(mins => v_mins) end where id = v_id;
  if v_owner is null then perform app.lead_say(v_id, p_staff, 'Took this lead.'); end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;
create function app.lead_give_back(p_staff uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := (p ->> 'id')::uuid;
begin
  update app.lead set owner_id = null, claim_until = null where id = v_id and owner_id = p_staff;
  if not found then raise exception 'This lead is not yours to give back.' using errcode = 'P0001'; end if;
  perform app.lead_say(v_id, p_staff, 'Gave this lead back.');
  return jsonb_build_object('ok', true);
end $$;
-- What came of a call, a text, an email or a visit: the history, the state, the owner, and when to try again.
create function app.lead_outcome(p_staff uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare
  l app.lead; v_how text := coalesce(p ->> 'how', ''); v_result text := coalesce(p ->> 'result', ''); v_note text := left(btrim(coalesce(p ->> 'note', '')), 1500); v_why text := nullif(p ->> 'lost_why', '');
  v_again integer := nullif(p ->> 'again', '')::integer;
begin
  select * into l from app.lead where id = (p ->> 'id')::uuid for update;
  if l.id is null or p_staff is null or not app.lead_may(p_staff, l.id) then raise exception 'That lead was not found.' using errcode = 'P0001'; end if;
  if l.status not in ('new', 'contacted', 'qualified', 'quoted', 'won', 'lost') then raise exception 'This lead is closed.' using errcode = 'P0001'; end if;
  if v_how not in ('call', 'text', 'email', 'visit') then raise exception 'Say how you contacted them.' using errcode = 'P0001'; end if;
  if v_result not in ('reached', 'no_answer', 'left_message', 'later', 'won', 'lost') then raise exception 'Say what came of it.' using errcode = 'P0001'; end if;
  if v_result = 'lost' and coalesce(v_why, '') not in ('price', 'dates', 'elsewhere', 'no_need', 'no_reply', 'wrong_contact', 'other') then raise exception 'Say why this lead is lost.' using errcode = 'P0001'; end if;
  if v_result = 'later' and v_again is null then raise exception 'Choose when to contact them again.' using errcode = 'P0001'; end if;
  if v_again is not null and v_again not between 5 and 129600 then raise exception 'Choose a time within 90 days.' using errcode = 'P0001'; end if;
  update app.lead set status = case when v_result in ('won', 'lost') then v_result when status in ('new', 'won', 'lost') then 'contacted' else status end, owner_id = coalesce(owner_id, p_staff), last_contact_at = now(), claim_until = null,
    lost_why = case when v_result = 'lost' then v_why end, follow_up_at = case when v_result in ('won', 'lost') or v_again is null then null else now() + make_interval(mins => v_again) end where id = l.id;
  perform app.lead_say(l.id, p_staff, (case v_how when 'call' then 'Called' when 'text' then 'Texted' when 'email' then 'Emailed' else 'Met them' end) || ': '
    || (case v_result when 'reached' then 'we talked' when 'no_answer' then 'no answer' when 'left_message' then 'left a message' when 'later' then 'come back later' when 'won' then 'won'
        else 'lost, ' || (case v_why when 'price' then 'too dear' when 'dates' then 'not free on their dates' when 'elsewhere' then 'went somewhere else' when 'no_need' then 'no longer needs it' when 'no_reply' then 'never answered' when 'wrong_contact' then 'wrong number or address' else 'another reason' end) end) || '.' || coalesce(E'\n' || nullif(v_note, ''), ''));
  perform app.lead_todo(l.id, null);
  return jsonb_build_object('ok', true);
end $$;

-- The job, every few minutes. Returns the new leads (for the alert to the team) and the "finish your request" emails to send.
create function app.lead_follow(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.lead_capture; l app.lead; v jsonb; w app.lead_who; v_new jsonb := '[]'; v_mail jsonb := '[]'; v_todos integer := 0; v_back integer := 0; v_won integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('app.lead_follow', 0));
  -- 1. typed, left alone and not sent: a lead, unless the person did it another way
  for c in select * from app.lead_capture where sent_at is null and lead_id is null and typed_at < p_now - make_interval(mins => app.lead_opt('capture_minutes')) order by typed_at limit 200 loop
    w := row(c.name, c.email, c.phone, c.account_id, c.form, c.created_at)::app.lead_who;
    if app.lead_sent_since(w) then update app.lead_capture set sent_at = p_now where id = c.id; continue; end if;
    v := app.lead_open(jsonb_build_object('name', c.name, 'email', c.email, 'phone', c.phone, 'source', 'unfinished_form', 'form', c.form, 'about', c.about, 'visitor', c.visitor, 'account_id', c.account_id, 'offers', false));
    update app.lead_capture set lead_id = (v ->> 'id')::uuid where id = c.id;
    if (v ->> 'new')::boolean then
      update app.lead set follow_up_at = p_now + make_interval(mins => app.lead_opt('follow_minutes')) where id = (v ->> 'id')::uuid;
      v_new := v_new || jsonb_build_object('id', v ->> 'id', 'form', c.form);
    end if;
  end loop;
  -- 2. one email in all to a person about an unfinished form, within two days, and at most 100 an hour from the whole site. Not
  -- to someone quiet, and not while a person on the team is already talking to them. It carries no name: anyone can type one.
  if app.lead_opt('finish_on') = 1 then
    for c in select * from app.lead_capture x where x.sent_at is null and x.finish and x.lead_id is not null and x.email is not null and x.asked_at is null
               and x.typed_at between p_now - interval '2 days' and p_now - make_interval(mins => app.lead_opt('finish_minutes'))
               and not exists (select 1 from app.lead_capture y where y.email = x.email and y.asked_at is not null)
               and exists (select 1 from app.lead y where y.id = x.lead_id and y.last_contact_at is null and y.status = 'new')
               and app.email_may_send(x.email, 'marketing') and not app.lead_quiet(row(x.name, x.email, x.phone, x.account_id, x.form, x.created_at)::app.lead_who) order by x.typed_at limit 50 loop
      w := row(c.name, c.email, c.phone, c.account_id, c.form, c.created_at)::app.lead_who;
      -- two forms of one person in this run
      continue when exists (select 1 from app.lead_capture x where x.email = c.email and x.asked_at is not null);
      if app.lead_sent_since(w) then update app.lead_capture set sent_at = p_now where id = c.id; continue; end if;
      exit when not app.rate_check('lead-finish', 100, '1 hour');
      update app.lead_capture set asked_at = p_now where id = c.id;
      perform app.lead_say(c.lead_id, null, 'We sent one email with a link to finish the form.');
      v_mail := v_mail || jsonb_build_object('to', c.email, 'form', c.form, 'about', c.about);
    end loop;
  end if;
  -- 3. a claim that led to no contact ends
  for l in update app.lead set owner_id = null, claim_until = null where claim_until < p_now and last_contact_at is null returning * loop
    perform app.lead_say(l.id, null, 'Nobody made contact in time, so this lead is free again.'); v_back := v_back + 1;
  end loop;
  -- 4. the follow-up is due: one open To do
  for l in update app.lead set follow_up_at = null where follow_up_at <= p_now and status in ('new', 'contacted', 'qualified', 'quoted') returning * loop
    perform app.lead_todo(l.id, left(case when l.last_contact_at is null then 'Contact a new lead: ' else 'Contact this lead again: ' end || coalesce(l.name, l.phone, l.email, 'no name'), 160)); v_todos := v_todos + 1;
  end loop;
  -- 5. the person booked: the lead is won, for whoever holds it
  for l in update app.lead x set status = 'won', claim_until = null, follow_up_at = null from (select s.lead_id, lower(s.email) as email, right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 10) as phone, s.at from app.dash_wins(p_now - interval '60 days') s where s.booked) s
            where x.status in ('new', 'contacted', 'qualified', 'quoted') and s.at >= x.created_at and (s.lead_id = x.id::text or s.email = lower(x.email) or (s.phone <> '' and s.phone = right(regexp_replace(coalesce(x.phone, ''), '\D', '', 'g'), 10))) returning x.* loop
    perform app.lead_say(l.id, null, 'Won: they booked.'); perform app.lead_todo(l.id, null); v_won := v_won + 1;
  end loop;
  -- 6. nothing typed is kept longer than it is needed
  delete from app.lead_capture where typed_at < p_now - make_interval(days => app.lead_opt('keep_days'));
  -- and a lead made of it that nobody contacted goes with it, with its To do
  for l in delete from app.lead x where x.source = 'unfinished_form' and x.created_at < p_now - make_interval(days => app.lead_opt('keep_days')) and x.last_contact_at is null
            and x.status in ('new', 'lost', 'spam', 'merged') and not exists (select 1 from app.lead_capture y where y.lead_id = x.id) returning x.* loop
    perform app.lead_todo(l.id, null);
  end loop;
  return jsonb_build_object('new', v_new, 'finish', v_mail, 'todos', v_todos, 'freed', v_back, 'won', v_won);
end $$;
-- what a person typed into forms, for the lead's page
create function app.lead_typed_of(p_lead uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('form', form, 'about', about, 'at', typed_at, 'sent', sent_at is not null and form not in ('photo_box', 'dates_box'), 'asked_at', asked_at) order by typed_at desc), '[]'::jsonb) from app.lead_capture where lead_id = p_lead $$;
create function app.lead_box_report(p_days integer default 30) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', day, 'gate', kind, 'shown', shown, 'given', given, 'skipped', skipped, 'closed', closed) order by day desc, kind), '[]'::jsonb) from app.lead_box_day where day > (now() at time zone 'America/Toronto')::date - p_days $$;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('lead_typed', 'lead_form_done', 'lead_forget', 'lead_box_count', 'lead_phone', 'lead_take', 'lead_give_back', 'lead_outcome', 'lead_follow', 'lead_typed_of', 'lead_box_report',
    'lead_opt', 'lead_account', 'lead_sent_since', 'lead_quiet', 'lead_open', 'lead_say', 'lead_todo', 'lead_may', 'lead_form_sent') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 4. the calls of the site and of the desk
create index if not exists lead_email on app.lead (email) where email is not null;
create function app.api_lead_typed(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.lead_typed(p) $$;
create function app.api_lead_form_done(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.lead_form_done(p) $$;
create function app.api_lead_forget(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.lead_forget(p) $$;
create function app.api_lead_box_count(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.lead_box_count(p) $$;
create function app.api_lead_phone(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.lead_phone(p) || jsonb_build_object('staff', app.staff_emails('admin', 'support', 'marketing')) $$;
create function app.api_lead_follow(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.lead_follow() || jsonb_build_object('staff', app.staff_emails('admin', 'support', 'marketing')) $$;
insert into app.api_allow (name) values ('lead_typed'), ('lead_form_done'), ('lead_forget'), ('lead_box_count'), ('lead_phone'), ('lead_follow');

create function app.d_lead_take(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r jsonb;
begin
  perform app.need_role('admin', 'support', 'marketing');
  r := app.lead_take(app.me(), p);
  update app.alert set read_at = now() where code = 'lead_unassigned' and url = '/staff/leads/' || (r ->> 'id') and read_at is null;
  perform app.live_bump(array['leads', 'alerts']);
  return r;
end $$;
create function app.d_lead_give_back(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'support', 'marketing');
  perform app.lead_give_back(app.me(), p); perform app.live_bump(array['leads']);
  return jsonb_build_object('ok', true);
end $$;
create function app.d_lead_outcome(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'support', 'marketing');
  perform app.lead_outcome(app.me(), p); perform app.live_bump(array['leads', 'todos']);
  return jsonb_build_object('ok', true);
end $$;
-- how the phone box does, and how many leads wait for somebody (Sales sees the count, not the people)
create function app.d_lead_box(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('days', app.lead_box_report(30), 'waiting', (select count(*) from app.lead where owner_id is null and status in ('new', 'contacted') and (email is not null or phone is not null))) $$;
insert into app.door_allow (call, name) values ('staff_do', 'lead_take'), ('staff_do', 'lead_give_back'), ('staff_do', 'lead_outcome'), ('staff_read', 'lead_box');
insert into app.door_area (name, area) values ('lead_take', 'users'), ('lead_give_back', 'users'), ('lead_outcome', 'users'), ('lead_box', 'users');
insert into app.door_role (name, roles) values ('lead_take', '{support,marketing}'), ('lead_give_back', '{support,marketing}'), ('lead_outcome', '{support,marketing}'), ('lead_box', '{support,marketing}');

-- the list, with its filters: state, how it came in, a word, whose, age, and the order
create or replace function app.d_leads(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'created_at', created_at, 'status', status, 'source', source, 'form', form, 'name', name, 'email', email, 'phone', phone, 'message', message, 'owner_id', owner_id, 'path', path,
    'owner', (select name from app.staff s where s.id = l.owner_id), 'next_step', next_step, 'last_contact_at', last_contact_at, 'claim_until', claim_until, 'follow_up_at', follow_up_at, 'lost_why', lost_why)
    order by case when p ->> 'sort' = 'due' then follow_up_at end nulls last, case when p ->> 'sort' = 'old' then created_at end, created_at desc), '[]'::jsonb)
  from (select * from app.lead where ((nullif(p ->> 'status', '') is null and status in ('new', 'contacted', 'qualified', 'quoted')) or status = p ->> 'status') and app.lead_seen(owner_id)
        and case nullif(p ->> 'source', '') when 'sent' then source not in ('unfinished_form', 'phone_box', 'missed_call') when 'unfinished_form' then source = 'unfinished_form' when 'phone_box' then source = 'phone_box' when 'missed_call' then source = 'missed_call' else true end
        and case p ->> 'owner' when 'mine' then owner_id = app.me() when 'free' then owner_id is null when 'due' then follow_up_at is not null and follow_up_at <= now() + interval '1 day' else true end
        and (coalesce(p ->> 'days', '') !~ '^[0-9]{1,3}$' or created_at > now() - make_interval(days => (p ->> 'days')::integer))
        and (coalesce(btrim(p ->> 'q'), '') = '' or strpos(lower(concat_ws(' ', name, email, phone, message, path)), lower(btrim(p ->> 'q'))) > 0
             or length(regexp_replace(p ->> 'q', '\D', '', 'g')) >= 4 and strpos(coalesce(phone, ''), regexp_replace(p ->> 'q', '\D', '', 'g')) > 0)
        order by case when p ->> 'sort' = 'due' then follow_up_at end nulls last, case when p ->> 'sort' = 'old' then created_at end, created_at desc limit 200) l $$;
select pg_temp.patch_fn('app.d_lead(jsonb)'::regprocedure, $a$ || jsonb_build_object('notes',$a$, $b$ || jsonb_build_object('typed', app.lead_typed_of(l.id), 'owner', (select name from app.staff s where s.id = l.owner_id), 'notes',$b$);
-- a lead given to somebody else, closed or written to: the timers of the old state end
select pg_temp.patch_fn('app.d_lead_assign(jsonb)'::regprocedure, $a$set owner_id = v, updated_at$a$, $b$set owner_id = v, claim_until = null, updated_at$b$);
select pg_temp.patch_fn('app.d_lead_status(jsonb)'::regprocedure, $a$  perform app.live_bump(array['leads']);$a$, $b$  if p ->> 'status' <> 'new' then
    update app.lead set claim_until = null, follow_up_at = null where id = app.uuid_of(p, 'id'); perform app.lead_todo(app.uuid_of(p, 'id'), null);
  end if;
  perform app.live_bump(array['leads']);$b$);
select pg_temp.patch_fn('app.lead_email_done(uuid, text, text, text)'::regprocedure, $a$last_contact_at = now(), updated_at$a$, $b$last_contact_at = now(), claim_until = null, follow_up_at = null, updated_at$b$);
select pg_temp.patch_fn('app.lead_email_done(uuid, text, text, text)'::regprocedure, $a$  perform app.live_bump($a$, $b$  perform app.lead_todo(p_id::uuid, null);
  perform app.live_bump($b$);
select pg_temp.patch_fn('app.dash_leads(timestamp with time zone)'::regprocedure, $a$when d.form like '%game%'$a$, $b$when d.source = 'unfinished_form' then 'Unfinished forms' when d.source = 'phone_box' then 'Phone box' when d.form like '%game%'$b$);

-- a member's copy of their data names what was kept of unsent forms; a deleted account takes it away
select pg_temp.patch_fn('app.privacy_export(uuid)'::regprocedure, $a$    'made_at', now())$a$, $b$    'unsent_forms', (select coalesce(jsonb_agg(jsonb_build_object('form', c.form, 'page', c.about, 'name', c.name, 'email', c.email, 'phone', c.phone, 'at', c.typed_at) order by c.typed_at), '[]'::jsonb) from app.lead_capture c, app.account a
       where a.id = p_account and (c.account_id = a.id or c.email = lower(a.email))),
    'made_at', now())$b$);
select pg_temp.patch_fn('app.account_erase(uuid)'::regprocedure, $a$  delete from app.saved_listing where$a$, $b$  delete from app.todo t using app.lead l, app.account a where a.id = p_account and t.subject = 'lead:' || l.id and l.source in ('unfinished_form', 'phone_box') and (l.account_id = a.id or l.email = lower(a.email) or l.phone = a.phone);
  delete from app.lead_capture c using app.account a where a.id = p_account and (c.account_id = a.id or c.email = lower(a.email) or c.phone = a.phone);
  delete from app.lead l using app.account a where a.id = p_account and l.source in ('unfinished_form', 'phone_box') and (l.account_id = a.id or l.email = lower(a.email) or l.phone = a.phone);
  delete from app.saved_listing where$b$);

revoke select on app.lead_capture, app.lead_box_day from service_role;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('lead_typed', 'lead_form_done', 'lead_forget', 'lead_box_count', 'lead_phone', 'lead_take', 'lead_give_back', 'lead_outcome', 'lead_follow', 'lead_typed_of', 'lead_box_report',
    'lead_opt', 'lead_account', 'lead_sent_since', 'lead_quiet', 'lead_open', 'lead_say', 'lead_todo', 'lead_may', 'lead_form_sent', 'api_lead_typed', 'api_lead_form_done', 'api_lead_forget', 'api_lead_box_count', 'api_lead_phone', 'api_lead_follow',
    'd_lead_take', 'd_lead_give_back', 'd_lead_outcome', 'd_lead_box') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    if f::text ~ '^app\.(api|d)_' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
update app.schema_marker set version = 160, applied_at = now();
