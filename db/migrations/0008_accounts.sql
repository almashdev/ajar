-- Customer accounts: one person can be a lister and a renter (ported from carmacars 0036 sign-in, 0045 one confirmation,
-- 0812 self profile, 0022 application; adapted: listers and renters, no driver or vehicle fields).
-- "Become a lister" asks the fields an Admin chooses (YORENT_PARITY YP-01).
-- To-dos and the activity feed gain the fields the hub contract lists.
alter table app.todo add column kind text not null default 'task', add column detail text, add column role text, add column assignee_staff_id uuid references app.staff (id) on delete set null,
  add column url text, add column subject text;
create unique index todo_subject_open on app.todo (subject) where done_at is null;
create index todo_open on app.todo (created_at desc) where done_at is null;
alter table app.activity add column verb text not null default 'updated', add column object_kind text not null default 'item', add column object_id text not null default '', add column actor_staff_id uuid;

create function app.act(p_kind text, p_summary text, p_url text, p_verb text, p_object_kind text, p_object_id text) returns void
language sql security definer set search_path = app as $$
  insert into app.activity (kind, summary, url, verb, object_kind, object_id, actor, actor_staff_id)
  values (p_kind, p_summary, p_url, p_verb, p_object_kind, p_object_id, nullif(current_setting('app.staff_id', true), ''), nullif(current_setting('app.staff_id', true), '')::uuid) $$;

create function app.is_e164(p text) returns boolean language sql immutable as $$ select p ~ '^\+[1-9][0-9]{7,14}$' $$;

-- Contact masking: emails and phone numbers typed into public or cross-party text are hidden.
create function app.mask_contact(p text) returns text language sql immutable as $$
  select regexp_replace(
           regexp_replace(coalesce(p, ''), '[A-Za-z0-9._%+-]+\s*(@|\(at\)|\[at\])\s*[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[hidden]', 'gi'),
           '(\+?\d[\s().-]{0,2}){9,}\d', '[hidden]', 'g') $$;
create function app.has_contact(p text) returns boolean language sql immutable as $$ select app.mask_contact(p) is distinct from coalesce(p, '') $$;
create function app.first_name(p text) returns text language sql immutable as $$ select coalesce(nullif(split_part(btrim(coalesce(p, '')), ' ', 1), ''), 'Member') $$;

create table app.account (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  email_verified_at timestamptz,
  password_hash text,
  name          text not null check (length(btrim(name)) between 1 and 80),
  phone         text check (phone is null or app.is_e164(phone)),
  phone_verified_at timestamptz,
  place_id      text references app.place (id),
  lister_status text not null default 'none' check (lister_status in ('none', 'pending', 'approved', 'rejected')),
  lister_type   text check (lister_type in ('individual', 'business')),
  lister_answers jsonb not null default '{}'::jsonb,
  lister_decided_at timestamptz,
  bio           text check (bio is null or length(bio) <= 1000),
  marketing_email boolean not null default true,
  suspended_at  timestamptz,
  suspended_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  last_sign_in_at timestamptz
);
create index account_phone on app.account (phone) where phone is not null;
create index account_updated on app.account (updated_at, id);
create index account_lister_status on app.account (lister_status) where lister_status = 'pending';

create table app.account_session (
  token_hash  text primary key,
  account_id  uuid not null references app.account (id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  last_seen_at timestamptz not null default now()
);
create index account_session_account on app.account_session (account_id);

create table app.account_token (
  token_hash  text primary key,
  account_id  uuid not null references app.account (id) on delete cascade,
  kind        text not null check (kind in ('verify', 'reset', 'link')),
  expires_at  timestamptz not null,
  used_at     timestamptz
);
create index account_token_account on app.account_token (account_id, kind);

create function app.touch_updated() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger account_touch before update on app.account for each row execute function app.touch_updated();

-- Register. The password is hashed by the server before it gets here.
create function app.account_register(p_email text, p_password_hash text, p_name text) returns uuid
language plpgsql security definer set search_path = app as $$
declare v uuid; v_email text := lower(btrim(p_email));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then raise exception 'Enter a valid email address.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_name, ''))) = 0 then raise exception 'Enter your name.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.account where email = v_email) then raise exception 'An account with this email address already exists. Sign in instead.' using errcode = 'P0001'; end if;
  insert into app.account (email, password_hash, name) values (v_email, p_password_hash, btrim(p_name)) returning id into v;
  perform app.act('account', 'A new account was created', '/staff/accounts/' || v, 'created', 'account', v::text);
  return v;
end $$;

-- One-time links: verify the email, reset the password, sign in by link. A link works once and only before it expires.
create function app.account_token_use(p_hash text, p_kind text) returns uuid
language plpgsql security definer set search_path = app as $$
declare v uuid;
begin
  update app.account_token set used_at = now() where token_hash = p_hash and kind = p_kind and used_at is null and expires_at > now() returning account_id into v;
  if v is null then raise exception 'This link has expired or was already used. Ask for a new one.' using errcode = 'P0001'; end if;
  -- any link that reached the inbox proves the address
  update app.account set email_verified_at = coalesce(email_verified_at, now()) where id = v;
  return v;
end $$;

-- Suspending a person ends access at once.
create function app.account_suspend(p_account uuid, p_reason text, p_on boolean default true) returns void
language plpgsql security definer set search_path = app as $$
begin
  if p_on and length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why this account is suspended.' using errcode = 'P0001'; end if;
  update app.account set suspended_at = case when p_on then now() end, suspended_reason = case when p_on then btrim(p_reason) end where id = p_account;
  if not found then raise exception 'That account was not found.' using errcode = 'P0001'; end if;
  if p_on then delete from app.account_session where account_id = p_account; end if;
end $$;

-- YP-01: the fields "Become a lister" asks, per lister type. state: required, optional or hidden.
create table app.lister_field (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  label       text not null,
  help        text,
  kind        text not null default 'text' check (kind in ('text', 'textarea', 'phone', 'categories')),
  lister_type text not null default 'all' check (lister_type in ('all', 'individual', 'business')),
  state       text not null default 'optional' check (state in ('required', 'optional', 'hidden')),
  sort        integer not null default 100
);
insert into app.lister_field (key, label, help, kind, lister_type, state, sort) values
  ('phone', 'Mobile number', 'Only our team sees it. Renters never do.', 'phone', 'all', 'required', 10),
  ('business_name', 'Business name', null, 'text', 'business', 'required', 20),
  ('tax_number', 'Tax number', 'Your GST or HST number, if you have one.', 'text', 'business', 'optional', 30),
  ('categories', 'What will you list?', null, 'categories', 'all', 'optional', 40),
  ('bio', 'About you', 'A line or two renters will see on your listings.', 'textarea', 'all', 'optional', 50);

create function app.lister_fields_for(p_type text) returns setof app.lister_field language sql stable security definer set search_path = app as $$
  select * from app.lister_field where state <> 'hidden' and lister_type in ('all', p_type) order by sort, key $$;

-- Become a lister. Required answers are enforced here; hidden or unknown fields are dropped.
create function app.lister_apply(p_account uuid, p_type text, p_answers jsonb) returns text
language plpgsql security definer set search_path = app as $$
declare
  f app.lister_field; v_missing text[] := '{}'; v_clean jsonb := '{}'::jsonb; v_val text; v_phone text; v_status text; a app.account;
begin
  select * into a from app.account where id = p_account for update;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if a.suspended_at is not null then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  if p_type not in ('individual', 'business') then raise exception 'Choose individual or business.' using errcode = 'P0001'; end if;
  for f in select * from app.lister_fields_for(p_type) loop
    v_val := nullif(btrim(coalesce(p_answers ->> f.key, '')), '');
    if v_val is null and f.state = 'required' then v_missing := v_missing || f.label; continue; end if;
    if v_val is null then continue; end if;
    if f.kind = 'phone' then
      if not app.is_e164(v_val) then raise exception 'Enter the mobile number with its country code, for example +1 416 555 0100.' using errcode = 'P0001'; end if;
      v_phone := v_val;
    else
      v_clean := v_clean || jsonb_build_object(f.key, left(v_val, 1000));
    end if;
  end loop;
  if array_length(v_missing, 1) > 0 then raise exception 'Missing: %', array_to_string(v_missing, ', ') using errcode = 'P0001'; end if;
  v_status := case when a.lister_status = 'approved' then 'approved' when app.setting_bool('require_lister_approval') then 'pending' else 'approved' end;
  update app.account set lister_type = p_type, lister_answers = v_clean, phone = coalesce(v_phone, phone), bio = coalesce(v_clean ->> 'bio', bio),
    lister_status = v_status, lister_decided_at = case when v_status = 'approved' then coalesce(lister_decided_at, now()) end where id = p_account;
  if v_status = 'pending' then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Review a new lister profile', 2, 'lister', 'lister_review', 'support', '/staff/listers', 'lister:' || p_account)
    on conflict (subject) where done_at is null do nothing;
  end if;

  perform app.act('lister', 'A lister profile was sent in', '/staff/listers', 'applied', 'account', p_account::text);
  perform app.live_bump(array['listers']);
  return v_status;
end $$;

do $$
declare t text;
begin
  foreach t in array array['account', 'account_session', 'account_token', 'lister_field'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on function app.act(text, text, text, text, text, text), app.is_e164(text), app.mask_contact(text), app.has_contact(text), app.first_name(text), app.account_register(text, text, text), app.account_token_use(text, text), app.account_suspend(uuid, text, boolean), app.lister_fields_for(text), app.lister_apply(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function app.account_register(text, text, text), app.account_token_use(text, text), app.account_suspend(uuid, text, boolean), app.lister_fields_for(text), app.lister_apply(uuid, text, jsonb) to service_role;
update app.schema_marker set version = 8, applied_at = now();
