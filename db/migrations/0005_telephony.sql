-- from @almash/kit src/sql/telephony.sql.tmpl (see packages/kit/VENDORED_FROM)
-- The shared phone line (kit/comms). One number serves every Almash business on the shared line. The line does not guess the
-- business: every call rings everyone, one thread per phone number, and the business is a TAG (brand_id) on leads, jobs,
-- bookings and notes. Run after platform.sql.tmpl and signals.sql.tmpl (it adds the tag column to app.lead and app.visitor_signal).
create table app.brand (
  id          text primary key check (id ~ '^[a-z][a-z0-9-]{1,39}$'),
  name        text not null,
  hours_line  text,
  active      boolean not null default true
);

-- Per-business scripts for the call helper tabs (brand_id null = shared tab 'All businesses').
create table app.call_script (
  id        uuid primary key default gen_random_uuid(),
  brand_id  text references app.brand (id) on delete cascade,
  kind      text not null check (kind in ('situation', 'faq')),
  code      text not null,
  title     text not null,
  body      jsonb not null,                                     -- situation: { steps: [...] }; faq: { a, keywords }
  unique nulls not distinct (brand_id, kind, code)
);

-- ONE thread per phone number. The business is NOT on the thread, the call or the message: it is a tag on a lead, job,
-- booking or note. STOP sets marketing_opt_out for the number, which covers marketing from every business.
create table app.phone_thread (
  id           uuid primary key default gen_random_uuid(),
  phone        text not null unique check (phone ~ '^\+[0-9]{8,15}$'),
  person_id    uuid,                                            -- the business-neutral person, when known
  matched_brands text[] not null default '{}',                  -- businesses whose customer records know this number (looked up on every call/text; default first)
  tagged_brand text references app.brand (id),                  -- the business the number was auto-tagged to (one match, or the default of several); null = new caller
  last_at      timestamptz not null default now(),
  unread       integer not null default 0,
  marketing_opt_out boolean not null default false,
  opted_out_at timestamptz
);

create table app.phone_call (
  id           text primary key,                                -- the provider's call id
  thread_id    uuid not null references app.phone_thread (id) on delete cascade,
  direction    text not null check (direction in ('in', 'out')),
  line         text,
  started_at   timestamptz not null,
  answered_at  timestamptz,
  ended_at     timestamptz,
  missed       boolean not null default false,
  answered_by  uuid references app.staff (id) on delete set null,
  matched_brand text references app.brand (id),                 -- the business tagged when this call came in
  followup_sent_at timestamptz                                  -- the missed-call text: once a day per number
);
create index phone_call_started on app.phone_call (started_at desc);

create table app.phone_message (
  id         text primary key,
  thread_id  uuid not null references app.phone_thread (id) on delete cascade,
  direction  text not null check (direction in ('in', 'out')),
  at         timestamptz not null,
  body       text not null,
  sent_by    uuid references app.staff (id) on delete set null,
  kind       text not null default 'transactional' check (kind in ('transactional', 'marketing', 'reply'))
);
create index phone_message_thread on app.phone_message (thread_id, at);

-- Notes belong to the person (thread) and carry an optional business tag (untagged allowed).
create table app.phone_note (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references app.phone_thread (id) on delete cascade,
  brand_id   text references app.brand (id),
  body       text not null check (length(body) between 1 and 4000),
  author     uuid references app.staff (id) on delete set null,
  from_call  text references app.phone_call (id) on delete set null,
  at         timestamptz not null default now()
);

-- Marketing consent per business and channel (kit/track mayMarket); one brand's consent never covers another.
create table app.contact_consent (
  id        bigint generated always as identity primary key,
  phone     text,
  email     text,
  brand_id  text not null references app.brand (id),
  channel   text not null check (channel in ('email', 'text')),
  status    text not null check (status in ('granted', 'withdrawn', 'none')),
  basis     text not null check (basis in ('express', 'implied', 'transactional')),
  at        timestamptz not null default now()
);
create index contact_consent_phone on app.contact_consent (phone, brand_id, channel, at desc);

-- The lead and signal tables of signals.sql.tmpl gain the brand.
alter table app.lead add column if not exists brand_id text references app.brand (id);
alter table app.visitor_signal add column if not exists brand_id text references app.brand (id);
create index if not exists lead_brand on app.lead (brand_id, status, created_at desc);

-- The one thread for a number, made when missing. The webhook calls this, then inserts the call or message.
create function app.phone_thread_for(p_phone text) returns uuid
language plpgsql security definer set search_path = app as $$
declare v uuid;
begin
  select id into v from app.phone_thread where phone = p_phone;
  if v is null then insert into app.phone_thread (phone) values (p_phone) on conflict (phone) do nothing; select id into v from app.phone_thread where phone = p_phone; end if;
  return v;
end $$;

-- STOP opts the number out of all marketing texts from every business; START lifts it. Transactional texts about an open
-- job or booking are not affected.
create function app.phone_keyword(p_phone text, p_stop boolean) returns void
language sql security definer set search_path = app as $$
  update app.phone_thread set marketing_opt_out = p_stop, opted_out_at = case when p_stop then now() end where phone = p_phone $$;

do $$
declare t text;
begin
  foreach t in array array['brand', 'call_script', 'phone_thread', 'phone_call', 'phone_message', 'phone_note', 'contact_consent'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on function app.phone_thread_for(text), app.phone_keyword(text, boolean) from public, anon, authenticated;
update app.schema_marker set version = 5, applied_at = now();
