-- 0250 Every email a customer sends is answered like a form, and a new request or lead is taken in a minute (REQ-142).
-- The kit's sql/inbound-mail and mail-answer.sql.tmpl, then this business's own tables.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzz_emails_answered.sql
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


-- Emails file themselves (REQ-112, reference platform REQ-1380): every email a business receives is kept and tied to the customer and the
-- order or booking it is about. AJ[ -]?[0-9]{3,} as in bank-receipts.sql.tmpl. Apply after platform.sql.tmpl, then write the hooks.
-- Filed by itself only when it is certain: the exact address of one customer, or one number of ours in the subject. Anything else
-- waits in a list where a person files it. An email from an address we do not know shows as such, also when it names a number.
create table app.inbound_mail (
  id           uuid primary key default gen_random_uuid(),
  message_id   text not null unique check (length(message_id) between 3 and 300),
  from_address text not null check (length(from_address) <= 254),
  from_name    text check (length(from_name) <= 120),
  to_address   text not null,
  subject      text not null default '' check (length(subject) <= 500),
  body         text not null default '' check (length(body) <= 20000),
  received_at  timestamptz not null,
  proven       boolean not null default false,
  known        boolean not null default false,
  status       text not null check (status in ('waiting', 'filed', 'system', 'set aside')),
  person       text,
  item         text,
  how          text check (how in ('address', 'number', 'by a person')),
  filed_by     uuid,
  filed_at     timestamptz,
  created_at   timestamptz not null default now()
);
create index inbound_mail_waiting on app.inbound_mail (received_at desc) where status = 'waiting';
create index inbound_mail_item on app.inbound_mail (item, received_at desc) where item is not null;
create index inbound_mail_person on app.inbound_mail (person, received_at desc) where person is not null;
alter table app.inbound_mail enable row level security;
revoke all on app.inbound_mail from public, anon, authenticated;
grant select on app.inbound_mail to service_role;

-- ---- the business writes these again with its own tables (same signatures)
-- the customers with exactly this address (small letters). person is any key the business reads back, for instance customer:<id>
create function app._mail_people(p_address text) returns table (person text, label text)
language sql stable set search_path = app, pg_temp as $$ select null::text, null::text where false $$;
-- the orders or bookings: with this number (letters and digits only), or with this key. person: whose it is
create function app._mail_items(p_number text, p_item text) returns table (item text, number text, person text, url text)
language sql stable set search_path = app, pg_temp as $$ select null::text, null::text, null::text, null::text where false $$;

create or replace function app._mail_numbers(p_text text) returns text[]
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(array_agg(distinct regexp_replace(m[1], '[^A-Z0-9]', '', 'g')), '{}')
    from regexp_matches(upper(left(coalesce(p_text, ''), 4000)), '(?:^|[^A-Z0-9])(AJ[ -]?[0-9]{3,})(?![A-Z0-9])', 'g') m $$;

-- An email arrived. p: message_id, from, name, to, subject, body, received_at, proven, automated.
create function app.inbound_mail_take(p jsonb) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare m app.inbound_mail; v_people text[]; v_nums text[]; v_n int; v_owner text;
begin
  m.from_address := lower(btrim(p ->> 'from'));
  select array_agg(distinct x.person) into v_people from app._mail_people(m.from_address) x where x.person is not null;
  m.known := coalesce(cardinality(v_people), 0) > 0;
  v_nums := app._mail_numbers(p ->> 'subject');
  if cardinality(v_nums) = 1 then
    select count(*), min(x.item), min(x.person) into v_n, m.item, v_owner from app._mail_items(v_nums[1], null) x;
    if v_n > 1 then m.item := null; v_owner := null; end if;
  end if;
  if cardinality(v_people) = 1 then m.person := v_people[1]; end if;
  -- a customer who names somebody else's order: a person looks at it
  if m.item is not null and m.known and v_owner is not null and not v_owner = any (v_people) then m.item := null; m.person := null; m.status := 'waiting';
  elsif m.item is not null then m.status := 'filed'; m.how := 'number'; m.person := coalesce(case when v_owner = any (v_people) then v_owner end, m.person);
  elsif m.person is not null then m.status := 'filed'; m.how := 'address';
  else m.status := case when (p ->> 'automated')::boolean then 'system' else 'waiting' end;
  end if;
  insert into app.inbound_mail (message_id, from_address, from_name, to_address, subject, body, received_at, proven, known, status, person, item, how, filed_at)
  values (left(p ->> 'message_id', 300), left(m.from_address, 254), nullif(left(btrim(p ->> 'name'), 120), ''), lower(p ->> 'to'), left(coalesce(p ->> 'subject', ''), 500), left(coalesce(p ->> 'body', ''), 20000),
    least((p ->> 'received_at')::timestamptz, now()), coalesce((p ->> 'proven')::boolean, false), m.known, m.status, m.person, m.item, m.how, case when m.status = 'filed' then now() end)
  on conflict (message_id) do nothing;
  if not found then return 'repeat'; end if;
  return m.status;
end $$;

-- A person files one. p: id, do = file (number) or aside.
create function app.inbound_mail_file(p jsonb, p_staff uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_item text; v_person text; v_num text := regexp_replace(upper(coalesce(p ->> 'number', '')), '[^A-Z0-9]', '', 'g');
begin
  if not exists (select 1 from app.staff where id = p_staff and active) then raise exception 'You do not have access.' using errcode = '42501'; end if;
  if p ->> 'do' = 'file' then
    select x.item, x.person into v_item, v_person from app._mail_items(v_num, null) x limit 1;
    if v_num = '' or v_item is null then raise exception 'There is nothing with that number.' using errcode = '22023'; end if;
    update app.inbound_mail set status = 'filed', item = v_item, person = v_person, how = 'by a person', filed_by = p_staff, filed_at = now() where id = (p ->> 'id')::uuid;
  elsif p ->> 'do' = 'aside' then
    update app.inbound_mail set status = 'set aside', item = null, person = null, how = 'by a person', filed_by = p_staff, filed_at = now() where id = (p ->> 'id')::uuid;
  else raise exception 'Choose what to do.' using errcode = '22023';
  end if;
  if not found then raise exception 'There is no such email.' using errcode = 'P0002'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'mail.' || (p ->> 'do'), p ->> 'id', jsonb_build_object('item', v_item));
  return jsonb_build_object('ok', true);
end $$;

create function app._mail_row(m app.inbound_mail) returns jsonb
language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('id', m.id, 'from', m.from_address, 'name', m.from_name, 'to', m.to_address, 'subject', m.subject, 'body', m.body, 'at', m.received_at, 'proven', m.proven, 'known', m.known, 'status', m.status,
    'number', i.number, 'url', i.url) from (select 1) one left join lateral (select x.number, x.url from app._mail_items(null, m.item) x where m.item is not null limit 1) i on true $$;
-- the list a person works through, and the emails of one order or one customer
create function app.inbound_mail_list(p_status text default 'waiting', p_before timestamptz default null) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('waiting', (select count(*) from app.inbound_mail where status = 'waiting'), 'rows', (select coalesce(jsonb_agg(app._mail_row(m) order by m.received_at desc), '[]')
    from (select * from app.inbound_mail where status = p_status and (p_before is null or received_at < p_before) order by received_at desc limit 50) m)) $$;
create function app.inbound_mail_of(p_item text, p_person text default null) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(app._mail_row(m) order by m.received_at desc), '[]')
    from (select * from app.inbound_mail where status = 'filed' and (item = p_item or person = p_person) order by received_at desc limit 50) m $$;
-- once a day: automated mail is kept 30 days, mail that belongs to nobody 180 days
create function app.inbound_mail_clean() returns integer
language sql security definer set search_path = app, pg_temp as $$
  with d as (delete from app.inbound_mail where status = 'system' and received_at < now() - interval '30 days' or status in ('waiting', 'set aside') and received_at < now() - interval '180 days' returning 1) select count(*)::int from d $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and (p.proname like '\_mail\_%' or p.proname like 'inbound\_mail\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Every email a customer sends is answered like a form (REQ-142): it becomes a lead, and code, the website's AI, an agent and then a person
-- answer it. app.lead as in signals.sql.tmpl. Apply after inbound-mail, role-agents and agents-always-answer, with pg_temp.patch_fn (patch-fn.sql.tmpl) in front. Then write
-- app._mail_lead again with the brand's own lead table. The door (src/mail-in/route.ts) says what they wrote now ("words") and why an email
-- needs no answer ("why": a newsletter, a receipt, a pitch).
-- Each email is its own lead: words added to one that an agent is answering would be missed. The answer goes to the address of the lead, so
-- somebody who pretends to be a customer never reads it. An order named from another address is kept from the answer.
alter table app.inbound_mail add column lead_id uuid references app.lead (id) on delete cascade, add column why text check (length(why) <= 40);
create index inbound_mail_lead on app.inbound_mail (lead_id);
create index inbound_mail_from on app.inbound_mail (from_address, created_at desc);

-- the business writes this again: a new lead that nobody has answered, from an email. note: which order or booking of theirs it names, for the desk
create function app._mail_lead(p_from text, p_name text, p_words text, p_note text) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$ begin raise exception 'write app._mail_lead for this business'; end $$;

-- the lead holds the words and the mailbox the email itself: a copy is not kept longer than half a year, and goes with its lead
create or replace function app.inbound_mail_clean() returns integer
language sql security definer set search_path = app, pg_temp as $$
  with d as (delete from app.inbound_mail where created_at < now() - case status when 'system' then interval '30 days' else interval '180 days' end returning 1) select count(*)::int from d $$;

create function app._mail_desk(p_message text, p jsonb) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare m app.inbound_mail; v_why text := nullif(btrim(p ->> 'why'), ''); v_today integer; v_note text; v_item text; v_other boolean; v_words text := btrim(coalesce(nullif(btrim(p ->> 'words'), ''), p ->> 'body', ''));
begin
  select * into m from app.inbound_mail where message_id = p_message for update;
  perform app.inbound_mail_clean();
  -- a customer we know is answered whatever words they use; a machine never is
  if v_why is not null and (not m.known or v_why in ('automatic', 'code', 'bank')) then
    update app.inbound_mail set status = case when v_why = 'automatic' then 'system' else 'set aside' end, why = v_why, person = null, item = null, how = null, filed_at = null where id = m.id;
    return case when v_why = 'automatic' then 'system' else 'set aside' end;
  end if;
  select count(*) into v_today from app.inbound_mail where from_address = m.from_address and lead_id is not null and created_at > now() - interval '1 day';
  -- two machines that answer each other
  if v_today >= 20 then update app.inbound_mail set status = 'set aside', why = 'too many' where id = m.id; return 'set aside'; end if;
  -- which of our numbers they name, in the subject or in their words: theirs is opened first, somebody else's is kept from them
  with t as (select array_agg(q.person) as people from app._mail_people(m.from_address) q),
  n as (select x.item, x.number, x.person = any (t.people) or exists (select 1 from unnest(t.people) u(person), app._mail_open(u.person) o where o.number = x.number) as theirs
          from t, unnest(app._mail_numbers(m.subject || ' ' || v_words)) k(number), app._mail_items(k.number, null) x)
  select concat_ws(' ', case when bool_or(theirs is not true) then 'They name a number of ours, but their address is not the one on it: tell them nothing about it and ask them to write from the address they gave us.' end,
      'They name ' || string_agg(number, ' and ' order by number) filter (where theirs) || '. Open it first.'), min(item) filter (where theirs), bool_or(theirs is not true)
    into v_note, v_item, v_other from n;
  if v_item is null and not coalesce(v_other, false) and m.person is not null then
    select 'We know this address.' || coalesce(' Theirs: ' || string_agg(x.number, ', ') || '.', '') into v_note from app._mail_open(m.person) x;
  end if;
  m.lead_id := app._mail_lead(m.from_address, m.from_name, left(case when m.subject <> '' and m.subject !~* '^\s*(re|aw|fwd?|tr)\s*:' then m.subject || E'\n\n' else '' end || v_words, 4000), concat_ws(' ', 'This came by email. An address is no proof of who wrote: answer, and change nothing that was agreed.', nullif(v_note, '')));
  update app.inbound_mail set lead_id = m.lead_id, item = v_item, status = 'filed', how = coalesce(how, 'address'), filed_at = coalesce(filed_at, now()) where id = m.id;
  -- more than eight in one day: a person reads on
  if v_today >= 8 then insert into app.agent_person_only (conv) values ('lead:' || m.lead_id) on conflict do nothing; end if;
  return 'filed';
end $$;

-- the business writes this again: the open orders or bookings of one customer (the keys of app._mail_people), newest first, five at most
create function app._mail_open(p_person text) returns table (number text)
language sql stable set search_path = app, pg_temp as $$ select null::text where false $$;

select pg_temp.patch_fn('app.inbound_mail_take(jsonb)'::regprocedure, '  return m.status;', $n$  return app._mail_desk(left(p ->> 'message_id', 300), p);$n$);

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('_mail_lead', '_mail_desk', '_mail_open') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ---- this business's own tables
create or replace function app._mail_people(p_address text) returns table (person text, label text)
language sql stable set search_path = app, pg_temp as $$ select a.id::text, a.name from app.account a where a.email = p_address and a.deleted_at is null $$;
create or replace function app._mail_items(p_number text, p_item text) returns table (item text, number text, person text, url text)
language sql stable set search_path = app, pg_temp as $$ select q.id::text, q.number, q.renter_id::text, '/staff/requests/' || q.id from app.rent_request q where replace(q.number, '-', '') = p_number or q.id::text = p_item $$;
create or replace function app._mail_open(p_person text) returns table (number text)
language sql stable set search_path = app, pg_temp as $$ select q.number from app.rent_request q where p_person in (q.renter_id::text, q.lister_id::text) and q.status not in ('declined', 'expired', 'cancelled') and q.created_at > now() - interval '180 days' order by q.created_at desc limit 5 $$;
create or replace function app._mail_lead(p_from text, p_name text, p_words text, p_note text) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid;
begin
  -- no consent to marketing comes with an email
  insert into app.lead (name, email, message, source, form, brand_id, account_id)
  values (nullif(left(btrim(coalesce(p_name, '')), 80), ''), p_from, p_words, 'email', 'email', 'ajar', (select id from app.account where email = p_from and deleted_at is null)) returning id into v;
  perform app.lead_say(v, null, p_note);
  perform app.act('lead', 'An email came in', '/staff/leads/' || v, 'created', 'lead', v::text);
  perform app.live_bump(array['leads']);
  return v;
end $$;

-- a new lead waits one minute for an agent, not ten
select pg_temp.patch_fn('app._agent_inbox(text, timestamptz)'::regprocedure, $o$d.created_at < p_now - interval '10 minutes'$o$, $n$d.created_at < p_now - interval '1 minute'$n$);
-- a lister who does not answer a request: we step in after 4 hours, or after one when it is for tomorrow. It was the whole answer window (48 hours), or two
select pg_temp.patch_fn('app._agent_inbox(text, timestamptz)'::regprocedure, $o$q.created_at < p_now - make_interval(hours => coalesce(app.setting_int('request_expiry_hours'), 48))$o$, $n$q.created_at < p_now - interval '4 hours'$n$);
select pg_temp.patch_fn('app._agent_inbox(text, timestamptz)'::regprocedure, $o$q.created_at < p_now - interval '2 hours'$o$, $n$q.created_at < p_now - interval '1 hour'$n$);

update app.schema_marker set version = 250, applied_at = now();
