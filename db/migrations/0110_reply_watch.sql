-- 0110 REQ-108: reply watch from the kit (sql/reply-watch.sql.tmpl, kit 0.37.1): a message with no reply in 10 minutes opens one To do.
-- Channels: the live chat. Admin > Reply channels reads app.reply_channel_matrix() through the door (entry reply_channels).
-- Reply watch (Almash REQ-108): every inbound message on a channel (text, email, chat, WhatsApp, ...) is
-- recorded; the reply (a fixed code answer, the assistant or a person) closes it. A message nobody answered within the channel's
-- window (default 10 minutes) opens one To do. A brand adds its channels as rows of app.reply_channel and calls app.reply_in and
-- app.reply_out from the places where messages arrive and are answered. Apply after alerts.sql.tmpl (app.todo).
create table app.reply_channel (
  channel        text primary key check (channel ~ '^[a-z][a-z0-9_]{1,19}$'),
  label          text not null,
  sort           integer not null default 0,
  enabled        boolean not null default true,
  connected      boolean not null default true,
  missing        text check (length(missing) <= 200),
  window_minutes integer not null default 10 check (window_minutes between 1 and 1440)
);
create table app.reply_event (
  id          bigint generated always as identity primary key,
  channel     text not null references app.reply_channel (channel),
  ref         text not null check (length(ref) between 1 and 120),
  received_at timestamptz not null default now(),
  replied_at  timestamptz,
  replied_by  text check (replied_by in ('code', 'assistant', 'person')),
  alerted     boolean not null default false,
  unique (channel, ref)
);
create index reply_event_open on app.reply_event (received_at) where replied_at is null;
create index reply_event_channel on app.reply_event (channel, received_at desc);
alter table app.reply_channel enable row level security;
alter table app.reply_event enable row level security;
revoke all on app.reply_channel, app.reply_event from public, anon, authenticated;
grant select, insert, update on app.reply_channel, app.reply_event to service_role;
revoke all on sequence app.reply_event_id_seq from public, anon, authenticated;
grant usage on sequence app.reply_event_id_seq to service_role;

-- a message came in (idempotent: the same channel and ref is one message). A ref may name a whole conversation: a new message
-- on one that was already answered opens it again from that message; on one still open it keeps the first unanswered time.
create function app.reply_in(p jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.reply_event (channel, ref, received_at)
  values (p ->> 'channel', left(p ->> 'ref', 120), coalesce((p ->> 'at')::timestamptz, now()))
  on conflict (channel, ref) do update set received_at = excluded.received_at, replied_at = null, replied_by = null, alerted = false
   where app.reply_event.replied_at is not null and excluded.received_at > app.reply_event.replied_at;
exception when others then null;
end $$;

-- it was answered, by 'code', 'assistant' or 'person'
create function app.reply_out(p jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.reply_event set replied_at = coalesce((p ->> 'at')::timestamptz, now()), replied_by = p ->> 'by'
   where channel = p ->> 'channel' and ref = left(p ->> 'ref', 120) and replied_at is null;
exception when others then null;
end $$;

-- the messages nobody answered inside their channel's window
create function app.reply_unanswered(p_now timestamptz default now()) returns table (channel text, ref text, received_at timestamptz)
language sql stable security definer set search_path = app, pg_temp as $$
  select e.channel, e.ref, e.received_at from app.reply_event e join app.reply_channel c using (channel)
   where e.replied_at is null and c.enabled and e.received_at < p_now - make_interval(mins => c.window_minutes) $$;

-- the job: one To do for each message that waited too long
create function app.reply_watch(p_now timestamptz default now()) returns integer
language plpgsql volatile security definer set search_path = app, pg_temp as $$
declare r record; n integer := 0;
begin
  for r in select u.channel, u.ref, c.label, c.window_minutes from app.reply_unanswered(p_now) u join app.reply_channel c using (channel)
            join app.reply_event e on e.channel = u.channel and e.ref = u.ref where not e.alerted loop
    insert into app.todo (title, priority, source)
    values (format('%s message waited over %s minutes without a reply', r.label, r.window_minutes), 1, 'reply_unanswered:' || r.channel || ':' || r.ref);
    update app.reply_event set alerted = true where channel = r.channel and ref = r.ref;
    n := n + 1;
  end loop;
  return n;
end $$;

-- the Reply channels matrix: one row a channel
create function app.reply_channel_matrix(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'channel', c.channel, 'label', c.label, 'on', c.enabled, 'connected', c.connected, 'missing', c.missing, 'window_minutes', c.window_minutes,
    'last_in', (select max(received_at) from app.reply_event e where e.channel = c.channel),
    'last_reply', (select max(replied_at) from app.reply_event e where e.channel = c.channel),
    'code_7d', (select count(*) from app.reply_event e where e.channel = c.channel and e.replied_by = 'code' and e.received_at > p_now - interval '7 days'),
    'assistant_7d', (select count(*) from app.reply_event e where e.channel = c.channel and e.replied_by = 'assistant' and e.received_at > p_now - interval '7 days'),
    'person_7d', (select count(*) from app.reply_event e where e.channel = c.channel and e.replied_by = 'person' and e.received_at > p_now - interval '7 days'),
    'unanswered', (select count(*) from app.reply_unanswered(p_now) u where u.channel = c.channel)
  ) order by c.sort, c.channel), '[]'::jsonb) from app.reply_channel c $$;
-- One trigger a brand puts on any message table, configured by its arguments, so no brand writes its own in/out code:
--   0 channel, 1 the column that names the conversation (the ref), 2 the column that says who wrote it,
--   3 the values that mean "a customer wrote" (comma list), 4 "answered by code", 5 "answered by the assistant",
--   6 "answered by a person", 7 optional: a column that, when empty on a person's value, means code sent it (an automatic text),
--   8 optional: the time column (default now()), 9 optional: a column, 10 its values (comma list) that mark a row as no reply.
-- A row whose meta says staff_only (an internal note) or handoff (the assistant says a person will answer) is never a reply. Errors are swallowed: a message is never lost to the watch.
-- Not SECURITY DEFINER (kit rule for triggers): the brand's own definer functions write the message rows, so they call in and out.
create function app.reply_watch_row() returns trigger
language plpgsql set search_path = app, pg_temp as $$
declare
  r jsonb := to_jsonb(new);
  v_who text := r ->> tg_argv[2];
  v_ref text := r ->> tg_argv[1];
  v_at timestamptz := coalesce((r ->> nullif(coalesce(tg_argv[8], ''), ''))::timestamptz, now());
  v_by text;
begin
  if v_ref is null or v_who is null then return new; end if;
  if coalesce((r -> 'meta' ->> 'staff_only')::boolean, false) or coalesce((r -> 'meta' ->> 'handoff')::boolean, false) then return new; end if;
  if coalesce(tg_argv[9], '') <> '' and r ->> tg_argv[9] = any (string_to_array(tg_argv[10], ',')) then return new; end if;
  if v_who = any (string_to_array(tg_argv[3], ',')) then
    perform app.reply_in(jsonb_build_object('channel', tg_argv[0], 'ref', v_ref, 'at', v_at));
    return new;
  end if;
  v_by := case when v_who = any (string_to_array(tg_argv[4], ',')) then 'code'
               when v_who = any (string_to_array(tg_argv[5], ',')) then 'assistant'
               when v_who = any (string_to_array(tg_argv[6], ',')) then
                 case when coalesce(tg_argv[7], '') <> '' and r ->> tg_argv[7] is null then 'code' else 'person' end end;
  if v_by is not null then perform app.reply_out(jsonb_build_object('channel', tg_argv[0], 'ref', v_ref, 'by', v_by, 'at', v_at)); end if;
  return new;
exception when others then return new;
end $$;
revoke all on function app.reply_watch_row() from public, anon, authenticated;
grant execute on function app.reply_watch_row() to service_role;
revoke all on function app.reply_in(jsonb), app.reply_out(jsonb), app.reply_unanswered(timestamptz), app.reply_watch(timestamptz), app.reply_channel_matrix(timestamptz) from public, anon, authenticated;
grant execute on function app.reply_in(jsonb), app.reply_out(jsonb), app.reply_unanswered(timestamptz), app.reply_watch(timestamptz), app.reply_channel_matrix(timestamptz) to service_role;

-- Ajar's channels and where its messages arrive (texts live in the hub, not here)
insert into app.reply_channel (channel, label, sort) values ('chat', 'Live chat', 1);
create trigger chat_message_reply_watch after insert on app.chat_message for each row
  execute function app.reply_watch_row('chat', 'conversation_id', 'sender', 'visitor', '', 'ai', 'staff', '', 'at');

-- the Admin's read of the matrix (app.door checks the Admin and the area)
create function app.d_reply_channels(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.reply_channel_matrix() $$;
revoke all on function app.d_reply_channels(jsonb) from public, anon, authenticated;
grant execute on function app.d_reply_channels(jsonb) to service_role;
insert into app.door_allow (call, name) values ('admin_read', 'reply_channels');
insert into app.door_area (name, area) values ('reply_channels', 'settings') on conflict do nothing;
update app.schema_marker set version = 110, applied_at = now();
