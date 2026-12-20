-- 0113: Data checks as a registry (REQ-029, REQ-035; kit 0.42.0 data-checks). The account banner (0074) already told a
-- member what to fix; staff saw nothing. Now each of its checks is a row in app.data_check with its app.dc_<key>(uuid),
-- reading the same rules (app.api_data_checks stays the one implementation), so the staff account page shows them in the
-- kit pop-up, a warning can be put off or marked correct with a reason, /staff/data-checks lists every open one, and
-- staff email the member what to fix (account_fix_details, once a day at most). Two new checks: the payout bank account
-- in another name, and a pickup postal code in another province than the listing's place. A warning staff marked
-- correct leaves the member's banner too. New tables: row-level security on, no policy, no grant (the door reaches them).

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

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;


-- ------------------------------------------------------------------ the kit template (data-checks.sql.tmpl, kit 0.42.0)
create table app.data_check (
  key      text primary key check (key ~ '^[a-z][a-z0-9_]{2,40}$'),
  subject  text not null check (subject ~ '^[a-z][a-z_]{1,30}$'),
  severity text not null check (severity in ('blocking', 'warning')),
  label    text not null check (char_length(label) between 3 and 120),
  sort     integer not null default 0,
  active   boolean not null default true
);
create table app.data_check_answer (
  key         text not null references app.data_check (key) on delete cascade,
  subject_id  uuid not null,
  answer      text not null check (answer in ('later', 'correct')),
  reason      text check (char_length(reason) <= 300),
  fingerprint text not null,
  until       timestamptz,
  by_staff    uuid references app.staff (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (key, subject_id)
);
create index data_check_answer_by on app.data_check_answer (by_staff);
create table app.data_check_reminder (
  subject     text not null,
  subject_id  uuid not null,
  sent_at     timestamptz not null default now(),
  by_staff    uuid references app.staff (id) on delete set null,
  primary key (subject, subject_id)
);
create index data_check_reminder_by on app.data_check_reminder (by_staff);
alter table app.data_check enable row level security;
alter table app.data_check_answer enable row level security;
alter table app.data_check_reminder enable row level security;
revoke all on app.data_check, app.data_check_answer, app.data_check_reminder from public, anon, authenticated;
grant select on app.data_check, app.data_check_answer, app.data_check_reminder to service_role;

-- Helpers for the business's checks.
-- The issue a check returns: the message, the fix, and a fingerprint of the value (an answer holds until it changes).
create function app.dc_issue(p_message text, p_fix text, p_value text) returns jsonb language sql immutable set search_path = app, pg_temp as $$
  select jsonb_build_object('message', p_message, 'fix', p_fix, 'fingerprint', md5(coalesce(p_value, '')))
$$;
-- The province or territory of a Canadian postal code (its first letter), or null when it is not one.
create function app.dc_postal_province(p_postal text) returns text language sql immutable set search_path = app, pg_temp as $$
  select case when upper(regexp_replace(coalesce(p_postal, ''), '\s', '', 'g')) ~ '^[ABCEGHJ-NPRSTVXY][0-9][A-Z][0-9][A-Z][0-9]$' then
    case left(upper(btrim(p_postal)), 1)
      when 'A' then 'NL' when 'B' then 'NS' when 'C' then 'PE' when 'E' then 'NB' when 'G' then 'QC' when 'H' then 'QC' when 'J' then 'QC'
      when 'K' then 'ON' when 'L' then 'ON' when 'M' then 'ON' when 'N' then 'ON' when 'P' then 'ON' when 'R' then 'MB' when 'S' then 'SK'
      when 'T' then 'AB' when 'V' then 'BC' when 'X' then 'NT' when 'Y' then 'YT' end end
$$;
-- A North American phone number with its area code (10 digits, or 11 with the leading 1; E.164 +1 is fine).
create function app.dc_phone_ok(p_phone text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select coalesce(regexp_replace(regexp_replace(p_phone, '[^0-9]', '', 'g'), '^1(?=[0-9]{10}$)', '') ~ '^[2-9][0-9]{2}[2-9][0-9]{6}$', false)
$$;
-- Two names belong to the same person when they share a word of two letters or more (case, accents and marks ignored
-- by keeping letters only). Lenient on purpose: "Sam K. Lee" and "LEE SAM" match; "Sam Lee" and "Ana Diaz" do not.
create function app.dc_same_name(p_a text, p_b text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select exists (
    select 1 from regexp_split_to_table(lower(regexp_replace(coalesce(p_a, ''), '[^[:alpha:] ]', ' ', 'g')), '\s+') a
     where char_length(a) >= 2
       and a in (select b from regexp_split_to_table(lower(regexp_replace(coalesce(p_b, ''), '[^[:alpha:] ]', ' ', 'g')), '\s+') b))
$$;

-- Every open issue on one record. An answered warning stays closed until its time runs out or the value changes.
create function app.data_issues_of(p_subject text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare k app.data_check; v jsonb; out jsonb := '[]'::jsonb; a app.data_check_answer;
begin
  if p_id is null then return out; end if;
  for k in select * from app.data_check where subject = p_subject and active order by sort, key loop
    continue when to_regprocedure(format('app.%I(uuid)', 'dc_' || k.key)) is null;   -- a row with no function: app.data_check_unwired()
    execute format('select app.%I($1)', 'dc_' || k.key) into v using p_id;
    continue when v is null;
    a := null;
    select * into a from app.data_check_answer where key = k.key and subject_id = p_id;
    continue when a.key is not null and k.severity = 'warning' and a.fingerprint = v ->> 'fingerprint' and (a.answer = 'correct' or a.until > now());
    out := out || jsonb_build_object('key', k.key, 'severity', k.severity, 'label', k.label, 'message', v ->> 'message', 'fix', v ->> 'fix', 'fingerprint', v ->> 'fingerprint');
  end loop;
  return out;
end $$;

-- Registry rows with no app.dc_<key>(uuid) function: skipped by the pop-up, so a business's DB test asserts none.
create function app.data_check_unwired() returns setof text language sql stable security definer set search_path = app, pg_temp as $$
  select k.key from app.data_check k where to_regprocedure(format('app.%I(uuid)', 'dc_' || k.key)) is null order by k.key
$$;

-- Answer a warning: later (for p_later_hours) or correct (with the reason, until the value changes). p_staff is null when
-- the person answers in their own portal (only "later" is theirs).
create function app.data_check_answer_do(p_key text, p_subject uuid, p_answer text, p_reason text, p_staff uuid, p_later_hours integer default 24)
returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare k app.data_check; v jsonb;
begin
  select * into k from app.data_check where key = p_key and active;
  if k.key is null then raise exception 'That check was not found.' using errcode = 'P0001'; end if;
  if k.severity = 'blocking' then raise exception 'This one cannot be put off: it has to be fixed.' using errcode = 'P0001'; end if;
  if p_answer is null or p_answer not in ('later', 'correct') then raise exception 'Choose Remind me later or It is correct.' using errcode = 'P0001'; end if;
  if p_answer = 'correct' and p_staff is null then raise exception 'Only staff can confirm a detail is correct.' using errcode = 'P0001'; end if;
  if p_answer = 'correct' and char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why it is correct, in a few words.' using errcode = 'P0001'; end if;
  if to_regprocedure(format('app.%I(uuid)', 'dc_' || k.key)) is null then return; end if;
  execute format('select app.%I($1)', 'dc_' || k.key) into v using p_subject;
  if v is null then return; end if;
  insert into app.data_check_answer (key, subject_id, answer, reason, fingerprint, until, by_staff)
  values (k.key, p_subject, p_answer, nullif(left(btrim(coalesce(p_reason, '')), 300), ''), v ->> 'fingerprint',
          case when p_answer = 'later' then now() + make_interval(hours => greatest(coalesce(p_later_hours, 24), 1)) end, p_staff)
  on conflict (key, subject_id) do update set answer = excluded.answer, reason = excluded.reason, fingerprint = excluded.fingerprint,
    until = excluded.until, by_staff = excluded.by_staff, created_at = now();
end $$;

-- Before staff email a person what to fix: refuses a second reminder inside 20 hours, reopens every "later" answer on
-- the record (the reminder is the moment to look again) and returns the open issues (the business sends its email).
create function app.data_check_reminder_ok(p_subject text, p_id uuid, p_staff uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb; last timestamptz;
begin
  select sent_at into last from app.data_check_reminder where subject = p_subject and subject_id = p_id;
  if last > now() - interval '20 hours' then raise exception 'A reminder went out in the last day. Try again tomorrow.' using errcode = 'P0001'; end if;
  delete from app.data_check_answer a using app.data_check k where a.key = k.key and k.subject = p_subject and a.subject_id = p_id and a.answer = 'later';
  v := app.data_issues_of(p_subject, p_id);
  if jsonb_array_length(v) = 0 then raise exception 'Nothing is open on this record.' using errcode = 'P0001'; end if;
  insert into app.data_check_reminder (subject, subject_id, sent_at, by_staff) values (p_subject, p_id, now(), p_staff)
  on conflict (subject, subject_id) do update set sent_at = excluded.sent_at, by_staff = excluded.by_staff;
  return v;
end $$;

do $$ declare f text; begin
  foreach f in array array['app.dc_issue(text, text, text)', 'app.dc_postal_province(text)', 'app.dc_phone_ok(text)', 'app.dc_same_name(text, text)',
                           'app.data_issues_of(text, uuid)', 'app.data_check_unwired()', 'app.data_check_answer_do(text, uuid, text, text, uuid, integer)', 'app.data_check_reminder_ok(text, uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
-- this platform: the server role works through app.api and app.door only
revoke all on app.data_check, app.data_check_answer, app.data_check_reminder from service_role;
do $$ declare f text; begin
  foreach f in array array['app.dc_issue(text, text, text)', 'app.dc_postal_province(text)', 'app.dc_phone_ok(text)', 'app.dc_same_name(text, text)',
                           'app.data_issues_of(text, uuid)', 'app.data_check_unwired()', 'app.data_check_answer_do(text, uuid, text, text, uuid, integer)', 'app.data_check_reminder_ok(text, uuid, uuid)'] loop
    execute format('revoke all on function %s from service_role', f);
  end loop;
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('data_check_later_hours', '24', 'Data checks: hours a warning stays closed after Remind me later', 'notices', false);

-- ------------------------------------------------------------------ two new rules in the member banner
select pg_temp.patch_fn('app.api_data_checks(jsonb)'::regprocedure,
  $o$
  return jsonb_build_object('checks', v);$o$,
  $n$
  -- the payout bank account is in another name than the member's or the business's
  if exists (select 1 from app.payout_bank b where b.party_id = a.id and b.is_current and not app.dc_same_name(b.account_holder, a.name)
             and not app.dc_same_name(b.account_holder, coalesce(a.lister_answers ->> 'business_name', ''))) then
    v := v || jsonb_build_object('code', 'payout_name', 'level', 'warn', 'title', 'Check the name on your bank account',
      'body', 'Your payouts go to an account in the name "' || (select left(b.account_holder, 120) from app.payout_bank b where b.party_id = a.id and b.is_current) || '". It should be your name or your business name.',
      'fix_url', '/account/payouts', 'fix_label', 'Check my bank account');
  end if;
  -- a pickup postal code in another province than the listing's place
  select x.id, x.title, x.pickup_postal, p.name as place, p.region into l from app.listing x join app.place p on p.id = x.place_id
   where x.account_id = a.id and x.status = 'published' and app.dc_postal_province(x.pickup_postal) is distinct from p.region and app.dc_postal_province(x.pickup_postal) is not null
   order by x.created_at limit 1;
  if l.id is not null then
    v := v || jsonb_build_object('code', 'pickup_province', 'level', 'warn', 'title', 'A pickup address is in another province',
      'body', 'The postal code of "' || left(l.title, 80) || '" is in ' || app.dc_postal_province(l.pickup_postal) || ', but the listing is in ' || l.place || ' (' || l.region || '). Renters search by place.',
      'fix_url', '/account/listings/' || l.id, 'fix_label', 'Fix the address');
  end if;
  -- a warning staff marked correct (the same words) is closed for the member too
  v := coalesce((select jsonb_agg(c) from jsonb_array_elements(v) c where not (c ->> 'level' = 'warn' and exists (select 1 from app.data_check_answer w
         where w.key = 'account_' || (c ->> 'code') and w.subject_id = a.id and w.answer = 'correct' and w.fingerprint = md5(c ->> 'body')))), '[]'::jsonb);
  return jsonb_build_object('checks', v);$n$);

-- ------------------------------------------------------------------ the registry: one row and one function per check
-- app.dc_account_pick reads one check of the banner at one level, so the rule lives once.
create function app.dc_account_pick(p_id uuid, p_code text, p_level text) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.dc_issue(c ->> 'body', 'The member can fix it: ' || (c ->> 'fix_label') || ' (' || (c ->> 'fix_url') || ').', c ->> 'body')
    from jsonb_array_elements(app.api_data_checks(jsonb_build_object('account_id', p_id)) -> 'checks') c
   where c ->> 'code' = p_code and c ->> 'level' = p_level limit 1 $$;
insert into app.data_check (key, subject, severity, label, sort) values
  ('account_lister_fields', 'account', 'blocking', 'Lister details incomplete', 10),
  ('account_name_block', 'account', 'blocking', 'Lister with one name only', 20),
  ('account_name', 'account', 'warning', 'One name only', 21),
  ('account_id_expired', 'account', 'blocking', 'ID expired', 30),
  ('account_id_expiring', 'account', 'warning', 'ID expires soon', 31),
  ('account_id_missing', 'account', 'warning', 'ID check not done for a rental', 32),
  ('account_address_region_block', 'account', 'blocking', 'Pickup address not in Canada', 40),
  ('account_address_region', 'account', 'warning', 'Pickup address with no Canadian postal code', 41),
  ('account_pickup_province', 'account', 'warning', 'Pickup postal code in another province', 42),
  ('account_payout_account', 'account', 'warning', 'Earnings waiting, no payout account', 50),
  ('account_payout_name', 'account', 'warning', 'Bank account in another name', 51),
  ('account_phone', 'account', 'warning', 'No phone number', 60);
create function app.dc_account_lister_fields(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'lister_fields', 'block') $$;
create function app.dc_account_name_block(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'name', 'block') $$;
create function app.dc_account_name(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'name', 'warn') $$;
create function app.dc_account_id_expired(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'id_expired', 'block') $$;
create function app.dc_account_id_expiring(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'id_expiring', 'warn') $$;
create function app.dc_account_id_missing(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'id_missing', 'warn') $$;
create function app.dc_account_address_region_block(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'address_region', 'block') $$;
create function app.dc_account_address_region(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'address_region', 'warn') $$;
create function app.dc_account_pickup_province(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'pickup_province', 'warn') $$;
create function app.dc_account_payout_account(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'payout_account', 'warn') $$;
create function app.dc_account_payout_name(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'payout_name', 'warn') $$;
create function app.dc_account_phone(p uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.dc_account_pick(p, 'phone', 'warn') $$;

-- ------------------------------------------------------------------ the door: read, answer, remind
-- One account (id), or every listed, pending or renting member with something open, newest first.
create function app.d_data_checks(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if app.uuid_of(p, 'id') is not null then return jsonb_build_object('issues', app.data_issues_of('account', app.uuid_of(p, 'id'))); end if;
  return jsonb_build_object('accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'lister_status', a.lister_status, 'issues', x.i,
      'reminded_at', (select r.sent_at from app.data_check_reminder r where r.subject = 'account' and r.subject_id = a.id)) order by a.created_at desc), '[]'::jsonb)
    from app.account a cross join lateral (select app.data_issues_of('account', a.id) i) x
   where a.suspended_at is null and (a.lister_status in ('approved', 'pending')
          or exists (select 1 from app.rent_request q where q.renter_id = a.id and q.status in ('new', 'offered', 'accepted', 'confirmed', 'active')))
     and jsonb_array_length(x.i) > 0));
end $$;
create function app.d_data_check_answer(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.account where id = app.uuid_of(p, 'id')) then raise exception 'That account was not found.' using errcode = 'P0001'; end if;
  perform app.data_check_answer_do(p ->> 'key', app.uuid_of(p, 'id'), p ->> 'answer', p ->> 'reason', app.me(), app.setting_int('data_check_later_hours'));
  return jsonb_build_object('ok', true);
end $$;
-- The email to the member: what is open, and where to fix it (sent by the server action that called the door).
create function app.d_data_check_remind(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; v jsonb;
begin
  select * into a from app.account where id = app.uuid_of(p, 'id');
  if a.id is null then raise exception 'That account was not found.' using errcode = 'P0001'; end if;
  if a.suspended_at is not null then raise exception 'This account is suspended.' using errcode = 'P0001'; end if;
  v := app.data_check_reminder_ok('account', a.id, app.me());
  return jsonb_build_object('ok', true, 'n', jsonb_array_length(v), 'notices', jsonb_build_array(jsonb_build_object('code', 'account_fix_details', 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('first', split_part(a.name, ' ', 1), 'items', (select jsonb_agg(i ->> 'message' order by n) from jsonb_array_elements(v) with ordinality as t(i, n))))));
end $$;
insert into app.door_allow (call, name) values ('staff_read', 'data_checks'), ('staff_do', 'data_check_answer'), ('staff_do', 'data_check_remind');
insert into app.door_area (name, area) select n, 'users' from unnest(array['data_checks', 'data_check_answer', 'data_check_remind']) n;

do $$ declare f text; begin
  foreach f in array array['app.dc_account_pick(uuid, text, text)', 'app.d_data_checks(jsonb)', 'app.d_data_check_answer(jsonb)', 'app.d_data_check_remind(jsonb)',
    'app.dc_account_lister_fields(uuid)', 'app.dc_account_name_block(uuid)', 'app.dc_account_name(uuid)', 'app.dc_account_id_expired(uuid)', 'app.dc_account_id_expiring(uuid)',
    'app.dc_account_id_missing(uuid)', 'app.dc_account_address_region_block(uuid)', 'app.dc_account_address_region(uuid)', 'app.dc_account_pickup_province(uuid)',
    'app.dc_account_payout_account(uuid)', 'app.dc_account_payout_name(uuid)', 'app.dc_account_phone(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 113, applied_at = now();
