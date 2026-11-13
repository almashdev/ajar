-- R1A, the iOS and Android apps (ported from carmacars 0300 push notifications, 0390 native apps, 0463 customer push
-- topics; adapted: phone alerts through Firebase only (browser push is a later release), Ajar's topics, one account
-- that is lister and renter, staff devices keyed by the hub's staff id, and the in-app account deletion request the
-- stores require).

-- ------------------------------------------------------------------ devices, choices, the outbox
create table app.push_device (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid references app.account (id) on delete cascade,
  staff_id     uuid references app.staff (id) on delete cascade,
  platform     text not null check (platform in ('ios', 'android')),
  token        text not null unique check (length(token) between 20 and 4096),
  device       text not null default 'Phone' check (length(device) <= 80),
  topics       text[],
  fails        integer not null default 0,
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz,
  check ((account_id is null) <> (staff_id is null))
);
create index push_device_account on app.push_device (account_id) where account_id is not null;
create index push_device_staff on app.push_device (staff_id) where staff_id is not null;
-- A person's own choice of topics (null row: the defaults for what they are).
create table app.push_pref (
  who     text primary key check (who ~ '^[as]:[0-9a-f-]{36}$'),
  topics  text[] not null,
  updated_at timestamptz not null default now()
);
create table app.push_outbox (
  id         bigint generated always as identity primary key,
  device_id  uuid not null references app.push_device (id) on delete cascade,
  topic      text not null,
  urgent     boolean not null default false,
  payload    jsonb not null,
  status     text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'gone')),
  attempts   integer not null default 0,
  send_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  error      text
);
create index push_outbox_due on app.push_outbox (send_after) where status = 'queued';
create index push_outbox_device on app.push_outbox (device_id);

create function app.push_topics_all(p_staff boolean) returns text[] language sql immutable as $$
  select case when p_staff then array['requests', 'leads', 'alerts', 'visitors'] else array['requests', 'offers', 'bookings', 'reminders', 'messages', 'payouts'] end $$;
create function app.push_path(p_url text) returns text language sql immutable as $$
  select case when p_url ~ '^/[^\\\s]*$' and p_url !~ '^//' then left(p_url, 500) else '/' end $$;
-- Queue one alert for every device of a person that has the topic on. Words never carry a phone number or an email.
create function app.push_notify(p_account uuid, p_staff uuid, p_topic text, p_title text, p_body text, p_url text, p_tag text default null, p_urgent boolean default false) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_who text := case when p_account is not null then 'a:' || p_account else 's:' || p_staff end; v_mine text[]; n integer;
begin
  if p_account is null and p_staff is null then return 0; end if;
  select topics into v_mine from app.push_pref where who = v_who;
  v_mine := coalesce(v_mine, app.push_topics_all(p_staff is not null));
  insert into app.push_outbox (device_id, topic, urgent, payload)
    select d.id, p_topic, p_urgent, jsonb_build_object('title', left(app.mask_contact(p_title), 120), 'body', left(app.mask_contact(coalesce(p_body, '')), 240), 'url', app.push_path(p_url), 'tag', left(coalesce(p_tag, p_topic), 64), 'code', p_topic)
    from app.push_device d where (d.account_id = p_account or d.staff_id = p_staff) and p_topic = any (coalesce(d.topics, v_mine));
  get diagnostics n = row_count;
  return n;
end $$;

-- ------------------------------------------------------------------ what raises an alert
create function app.push_on_request() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v_title text := (select title from app.listing where id = new.listing_id);
begin
  if tg_op = 'INSERT' then
    perform app.push_notify(new.lister_id, null, 'requests', 'New rent request', 'Someone wants to rent ' || v_title || '. Answer from the app.', '/account/requests/' || new.id, 'request-' || new.number);
  elsif new.status is distinct from old.status then
    if new.status = 'accepted' then perform app.push_notify(new.renter_id, null, 'offers', 'Your request was accepted', v_title || ': the lister said yes. We confirm the next step with you.', '/account/requests/' || new.id, 'request-' || new.number);
    elsif new.status = 'declined' then perform app.push_notify(new.renter_id, null, 'offers', 'Your request was declined', v_title || ': these days did not work. Try other dates or a similar item.', '/account/requests/' || new.id, 'request-' || new.number);
    elsif new.status = 'confirmed' then
      perform app.push_notify(new.renter_id, null, 'bookings', 'Your rental is confirmed', v_title || ', ' || to_char(new.start_date, 'FMMon FMDD') || ' to ' || to_char(new.end_date, 'FMMon FMDD') || '.', '/account/requests/' || new.id, 'request-' || new.number);
      perform app.push_notify(new.lister_id, null, 'bookings', 'A rental is confirmed', v_title || ', ' || to_char(new.start_date, 'FMMon FMDD') || ' to ' || to_char(new.end_date, 'FMMon FMDD') || '.', '/account/requests/' || new.id, 'request-' || new.number);
    elsif new.status = 'cancelled' then perform app.push_notify(new.lister_id, null, 'bookings', 'A request was cancelled', v_title || ': the renter cancelled.', '/account/requests/' || new.id, 'request-' || new.number);
    end if;
  end if;
  return new;
end $$;
create trigger rent_request_push after insert or update of status on app.rent_request for each row execute function app.push_on_request();
create function app.push_on_message() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request;
begin
  if new.staff_only or new.from_role = 'system' then return new; end if;
  select * into q from app.rent_request where id = new.request_id;
  -- the first message travels with the request itself
  if new.from_role = 'renter' and q.created_at > now() - interval '2 seconds' then return new; end if;
  if new.from_role in ('renter', 'staff') then perform app.push_notify(q.lister_id, null, 'messages', 'New message about ' || q.number, 'Open the request to read and answer.', '/account/requests/' || q.id, 'message-' || q.number); end if;
  if new.from_role in ('lister', 'staff') then perform app.push_notify(q.renter_id, null, 'messages', 'New message about ' || q.number, 'Open the request to read and answer.', '/account/requests/' || q.id, 'message-' || q.number); end if;
  return new;
end $$;
create trigger rent_request_message_push after insert on app.rent_request_message for each row execute function app.push_on_message();
create function app.push_on_alert() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.push_notify(null, new.staff_id, case when new.tier = 'urgent' then 'alerts' when new.grp in ('requests', 'leads', 'visitors') then new.grp else 'alerts' end, new.title, new.body, new.url, new.code, new.tier = 'urgent');
  return new;
end $$;
create trigger alert_push after insert on app.alert for each row when (new.tier <> 'digest') execute function app.push_on_alert();

-- ------------------------------------------------------------------ the app's calls (the server passes the verified person)
create function app.push_who(p jsonb) returns text language sql immutable as $$
  select case when app.uuid_of(p, 'account_id') is not null then 'a:' || app.uuid_of(p, 'account_id') when app.uuid_of(p, 'staff_id') is not null then 's:' || app.uuid_of(p, 'staff_id') end $$;
create function app.api_push_state(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_who text := app.push_who(p); v_staff boolean := v_who like 's:%'; v_all text[] := app.push_topics_all(v_who like 's:%'); v_mine text[];
begin
  if v_who is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  select topics into v_mine from app.push_pref where who = v_who;
  return jsonb_build_object('role', case when v_staff then 'staff' else 'customer' end, 'all', to_jsonb(v_all), 'topics', to_jsonb(coalesce(v_mine, v_all)), 'chosen', v_mine is not null,
    'this_device', exists (select 1 from app.push_device where token = p ->> 'token' and (account_id = app.uuid_of(p, 'account_id') or staff_id = app.uuid_of(p, 'staff_id'))),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'device', device, 'platform', platform, 'created_at', created_at, 'last_sent_at', last_sent_at, 'this', token = p ->> 'token') order by created_at desc), '[]'::jsonb)
                from app.push_device where account_id = app.uuid_of(p, 'account_id') or staff_id = app.uuid_of(p, 'staff_id')));
end $$;
-- A phone registers its token. A token moves with the phone: it belongs to whoever signed in on it last.
create function app.api_push_register(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_who text := app.push_who(p); v_id uuid;
begin
  if v_who is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if p ->> 'platform' not in ('ios', 'android') or length(coalesce(p ->> 'token', '')) < 20 then raise exception 'This phone could not be set up for alerts. Update the app and try again.' using errcode = 'P0001'; end if;
  if (select count(*) from app.push_device where account_id = app.uuid_of(p, 'account_id') or staff_id = app.uuid_of(p, 'staff_id')) >= 10 then
    delete from app.push_device where id = (select id from app.push_device where account_id = app.uuid_of(p, 'account_id') or staff_id = app.uuid_of(p, 'staff_id') order by coalesce(last_sent_at, created_at) limit 1);
  end if;
  insert into app.push_device as d (account_id, staff_id, platform, token, device) values (app.uuid_of(p, 'account_id'), case when app.uuid_of(p, 'account_id') is null then app.uuid_of(p, 'staff_id') end, p ->> 'platform', p ->> 'token', coalesce(nullif(left(btrim(coalesce(p ->> 'device', '')), 80), ''), 'Phone'))
  on conflict (token) do update set account_id = excluded.account_id, staff_id = excluded.staff_id, platform = excluded.platform, device = excluded.device, fails = 0, topics = case when d.account_id is not distinct from excluded.account_id and d.staff_id is not distinct from excluded.staff_id then d.topics end
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end $$;
create function app.api_push_unregister(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with d as (delete from app.push_device where (account_id = app.uuid_of(p, 'account_id') or staff_id = app.uuid_of(p, 'staff_id')) and (token = p ->> 'token' or id = app.uuid_of(p, 'id')) returning 1)
  select jsonb_build_object('n', (select count(*) from d)) $$;
create function app.api_push_set_topics(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_who text := app.push_who(p); v text[] := array(select jsonb_array_elements_text(coalesce(p -> 'topics', '[]'::jsonb)));
begin
  if v_who is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if not v <@ app.push_topics_all(v_who like 's:%') then raise exception 'Choose topics from the list.' using errcode = 'P0001'; end if;
  insert into app.push_pref (who, topics) values (v_who, v) on conflict (who) do update set topics = excluded.topics, updated_at = now();
  return jsonb_build_object('topics', to_jsonb(v));
end $$;
create function app.api_push_test(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with x as (insert into app.push_outbox (device_id, topic, payload)
    select id, 'test', jsonb_build_object('title', 'Ajar alerts are on', 'body', 'This is how a rent request or a message will reach you.', 'url', '/account', 'tag', 'test', 'code', 'test')
    from app.push_device where account_id = app.uuid_of(p, 'account_id') or staff_id = app.uuid_of(p, 'staff_id') returning 1)
  select jsonb_build_object('n', (select count(*) from x)) $$;
-- the sender's side (the minute tick)
create function app.api_push_due(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with due as (select o.id from app.push_outbox o where o.status = 'queued' and o.send_after <= now() order by o.id limit least(greatest(coalesce((p ->> 'limit')::integer, 50), 1), 200) for update skip locked),
       u as (update app.push_outbox o set attempts = o.attempts + 1, send_after = now() + interval '5 minutes' from due where o.id = due.id returning o.id, o.device_id, o.urgent, o.payload)
  select jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'token', d.token, 'platform', d.platform, 'urgent', u.urgent, 'payload', u.payload) order by u.id), '[]'::jsonb) from u join app.push_device d on d.id = u.device_id)) $$;
create function app.api_push_result(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare r jsonb; o app.push_outbox; n integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p -> 'results', '[]'::jsonb)) loop
    select * into o from app.push_outbox where id = (r ->> 'id')::bigint and status = 'queued';
    continue when o.id is null;
    if r ->> 'outcome' = 'sent' then
      update app.push_outbox set status = 'sent', sent_at = now(), error = null where id = o.id;
      update app.push_device set last_sent_at = now(), fails = 0 where id = o.device_id;
    elsif r ->> 'outcome' = 'gone' then
      delete from app.push_device where id = o.device_id;    -- the app was removed: its queue goes with it
    elsif r ->> 'outcome' = 'refused' then
      update app.push_outbox set status = 'failed', error = left(r ->> 'error', 300) where id = o.id;
      update app.push_device set fails = fails + 1 where id = o.device_id;
      delete from app.push_device where id = o.device_id and fails >= 3;
    else
      update app.push_outbox set status = case when o.attempts >= 5 then 'failed' else 'queued' end, error = left(r ->> 'error', 300) where id = o.id;
    end if;
    n := n + 1;
  end loop;
  delete from app.push_outbox where created_at < now() - interval '14 days';
  return jsonb_build_object('n', n);
end $$;

-- ------------------------------------------------------------------ account deletion asked from the app (the stores require it)
create table app.account_deletion_request (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references app.account (id) on delete cascade,
  reason      text check (reason is null or length(reason) <= 500),
  status      text not null default 'requested' check (status in ('requested', 'withdrawn', 'done')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz
);
create unique index account_deletion_open on app.account_deletion_request (account_id) where status = 'requested';
create index account_deletion_account on app.account_deletion_request (account_id);
create function app.api_account_deletion_state(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('requested_at', (select created_at from app.account_deletion_request where account_id = app.uuid_of(p, 'account_id') and status = 'requested'),
    'open_rentals', (select count(*) from app.rent_request q where app.uuid_of(p, 'account_id') in (q.renter_id, q.lister_id) and q.status in ('accepted', 'confirmed'))) $$;
create function app.api_account_deletion_request(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; v uuid;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  insert into app.account_deletion_request (account_id, reason) values (a.id, nullif(left(app.mask_contact(btrim(coalesce(p ->> 'reason', ''))), 500), ''))
    on conflict (account_id) where status = 'requested' do nothing returning id into v;
  if v is not null then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Account deletion asked: review and delete within 30 days', 2, 'account', 'account_deletion', 'support', '/staff/accounts/' || a.id, 'deletion:' || a.id)
      on conflict (subject) where done_at is null do nothing;
    perform app.act('account', 'An account asked to be deleted', '/staff/accounts/' || a.id, 'requested', 'account', a.id::text);
  end if;
  return jsonb_build_object('ok', true, 'email', a.email, 'first', app.first_name(a.name), 'new', v is not null);
end $$;
create function app.api_account_deletion_withdraw(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.account_deletion_request set status = 'withdrawn', decided_at = now() where account_id = app.uuid_of(p, 'account_id') and status = 'requested';
  update app.todo set done_at = now() where subject = 'deletion:' || (p ->> 'account_id') and done_at is null;
  return jsonb_build_object('ok', true);
end $$;

insert into app.api_allow (name) select unnest(array['push_state', 'push_register', 'push_unregister', 'push_set_topics', 'push_test', 'push_due', 'push_result', 'account_deletion_state', 'account_deletion_request', 'account_deletion_withdraw']);
insert into app.owner_step (code, title, how, sort) values
  ('apple_developer', 'Apple Developer account for the iPhone app', 'Enroll Almash Corp in the Apple Developer Program (or add Ajar to the existing account), then add the team id and the App Store Connect API key as GitHub secrets (docs/apps/publish.md lists the names).', 130),
  ('google_play', 'Google Play Console for the Android app', 'Create the app rent.ajar.app in the Play Console and add the upload key and the service account JSON as GitHub secrets (docs/apps/publish.md).', 140),
  ('firebase', 'Firebase project for phone alerts', 'Create a Firebase project for Ajar, add the iOS and Android apps (rent.ajar.app), upload the APNs key, and put the service account JSON in the server env file as FCM_SERVICE_ACCOUNT.', 150);

select app.posture(array['push_device', 'push_pref', 'push_outbox', 'account_deletion_request']);
update app.schema_marker set version = 17, applied_at = now();
