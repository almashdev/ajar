-- 0094 Live chat (REQ-068; kit chat module 0.4.10, from the reference build's migrations 0060, 0370, 2814 via chat.sql.tmpl).
-- Placeholders: staff table app.staff, active = s.active, admin = (s.owner or s.role = 'admin'). One change from the
-- template: this build has no alert rule table, so the waiting-chat alert is inserted for every active Admin and Support member.
-- docs/changes/0094_live_chat.md.
-- Live chat (kit chat; from the reference build's migrations 0060, 0370 and 2814, consolidated and made brand-neutral). After
-- platform.sql.tmpl (app.rate_check, app.live_bump) and alerts.sql.tmpl (app.alert). A visitor chats with the assistant
-- (kit chat/agent.ts, the server's own model); the assistant hands over to a person (waiting), a person takes the chat
-- (human) and a chat closes by hand or when the visitor leaves (job_chat_auto_close). The visitor holds a secret token
-- in the browser; staff read and write through the functions below as `p_by` (an active staff member). Nothing here is
-- reachable from a browser role. Staff-only notes are messages with meta {"staff_only": true}: never sent to the visitor.
-- Placeholders (as bug-report.sql.tmpl):
--   app.staff   the staff table, with id uuid and name text
--   s.active  a condition on alias s: the staff member may sign in (and so may take chats and get alerts)
--   (s.owner or s.role = 'admin')   a condition on alias s: an administrator

create table app.chat_conversation (
  id                uuid primary key default gen_random_uuid(),
  number            bigint generated always as identity unique,
  token             text not null unique default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  visitor_id        uuid,
  name              text check (char_length(name) <= 120),
  email             text check (char_length(email) <= 254),
  phone             text check (char_length(phone) <= 40),
  status            text not null default 'ai' check (status in ('ai', 'waiting', 'human', 'closed')),
  assigned_to       uuid references app.staff (id) on delete set null,
  page              text check (char_length(page) <= 500 and page !~ '[?#]'),
  item              text check (char_length(item) <= 200),
  lead_ref          text check (char_length(lead_ref) <= 80),
  human_requested_at timestamptz,
  human_reason      text check (char_length(human_reason) <= 300),
  first_human_reply_at timestamptz,
  last_message_at   timestamptz not null default now(),
  last_visitor_at   timestamptz,
  visitor_seen_at   timestamptz,
  staff_read_id     bigint not null default 0,
  visitor_read_id   bigint not null default 0,
  visitor_typing_at timestamptz,
  staff_typing_at   timestamptz,
  ai_replies        integer not null default 0,
  alerted_msg_id    bigint not null default 0,
  closed_at         timestamptz,
  closed_by         uuid references app.staff (id) on delete set null,
  closed_reason     text,
  created_at        timestamptz not null default now()
);
create index chat_conversation_open on app.chat_conversation (last_message_at desc) where status <> 'closed';
create index chat_conversation_visitor on app.chat_conversation (visitor_id, created_at desc);
create index chat_conversation_assigned on app.chat_conversation (assigned_to);
create index chat_conversation_closed_by on app.chat_conversation (closed_by);

create table app.chat_message (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references app.chat_conversation (id) on delete cascade,
  at              timestamptz not null default now(),
  sender          text not null check (sender in ('visitor', 'ai', 'staff', 'system')),
  staff_id        uuid references app.staff (id) on delete set null,
  body            text not null check (char_length(body) between 1 and 4000),
  meta            jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 8192)
);
create index chat_message_conv on app.chat_message (conversation_id, id);
create index chat_message_staff on app.chat_message (staff_id);

alter table app.chat_conversation enable row level security;
alter table app.chat_message enable row level security;
revoke all on app.chat_conversation, app.chat_message from public, anon, authenticated;
grant select on app.chat_conversation, app.chat_message to service_role;

create function app.chat_staff_ok(p_by uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.staff s where s.id = p_by and s.active) $$;

-- The messages after p_after as the visitor or staff read them (staff-only notes only for staff).
create function app.chat_messages_json(p_conv uuid, p_after bigint, p_staff boolean) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'at', m.at, 'sender', m.sender, 'body', m.body,
           'staff', (select split_part(s.name, ' ', 1) from app.staff s where s.id = m.staff_id),
           'staff_only', coalesce((m.meta ->> 'staff_only')::boolean, false)) order by m.id), '[]'::jsonb)
    from app.chat_message m
   where m.conversation_id = p_conv and m.id > coalesce(p_after, 0)
     and (p_staff or not coalesce((m.meta ->> 'staff_only')::boolean, false)) $$;

-- Open (or resume, by token) a chat. p: token, vid (visitor id), page, item, name, email, phone, greeting (a first message from the site).
create function app.chat_open(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation; v_vid uuid;
begin
  if nullif(p ->> 'token', '') is not null then
    select * into c from app.chat_conversation where token = p ->> 'token';
  end if;
  if c.id is null then
    if not app.rate_check('chat_open:' || coalesce(nullif(p ->> 'vid', ''), 'anon'), 6, '1 hour') then
      return jsonb_build_object('ok', false, 'error', 'rate');
    end if;
    v_vid := case when coalesce(p ->> 'vid', '') ~ '^[0-9a-f-]{36}$' then (p ->> 'vid')::uuid end;
    insert into app.chat_conversation (visitor_id, page, item, name, email, phone)
    values (v_vid, nullif(left(regexp_replace(coalesce(p ->> 'page', ''), '[?#].*$', ''), 500), ''), left(p ->> 'item', 200),
            left(nullif(p ->> 'name', ''), 120), left(nullif(p ->> 'email', ''), 254), left(nullif(p ->> 'phone', ''), 40))
    returning * into c;
    if nullif(p ->> 'greeting', '') is not null then
      insert into app.chat_message (conversation_id, sender, body, meta) values (c.id, 'ai', left(p ->> 'greeting', 4000), '{"greeting": true}');
    end if;
    perform app.live_bump(array['messages']);
  elsif c.status = 'closed' and c.closed_reason = 'visitor_left' and c.closed_at > now() - interval '7 days' then
    update app.chat_conversation set status = 'ai', closed_at = null, closed_reason = null, last_message_at = now() where id = c.id returning * into c;
  end if;
  return jsonb_build_object('ok', true, 'token', c.token, 'number', 'LC-' || c.number, 'status', c.status, 'messages', app.chat_messages_json(c.id, 0, false));
end $$;

create function app.chat_poll(p_token text, p_after bigint default 0) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation; v_max bigint;
begin
  select * into c from app.chat_conversation where token = p_token;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select max(id) into v_max from app.chat_message where conversation_id = c.id;
  update app.chat_conversation set visitor_read_id = greatest(visitor_read_id, coalesce(v_max, 0)),
         visitor_seen_at = case when visitor_seen_at is null or visitor_seen_at < now() - interval '20 seconds' then now() else visitor_seen_at end
   where id = c.id;
  return jsonb_build_object('ok', true, 'number', 'LC-' || c.number, 'status', c.status,
    'staff_typing', coalesce(c.staff_typing_at > now() - interval '6 seconds', false),
    'has_contact', c.email is not null or c.phone is not null,
    'agent', case when c.status = 'human' then (select split_part(s.name, ' ', 1) from app.staff s where s.id = c.assigned_to) end,
    'messages', app.chat_messages_json(c.id, p_after, false));
end $$;

create function app.chat_typing(p_token text) returns boolean language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.chat_conversation set visitor_typing_at = now() where token = p_token and status <> 'closed' returning 1) select exists (select 1 from u) $$;

-- One visitor message. Answers whether the assistant should reply (status ai) and the history it needs.
create function app.chat_visitor_message(p_token text, p_body text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation; v_id bigint; v_body text := btrim(coalesce(p_body, ''));
begin
  select * into c from app.chat_conversation where token = p_token for update;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if char_length(v_body) not between 1 and 2000 then return jsonb_build_object('ok', false, 'error', 'length'); end if;
  if not app.rate_check('chat_msg:' || c.id::text, 30, '10 minutes') then return jsonb_build_object('ok', false, 'error', 'rate'); end if;
  if c.status = 'closed' then
    update app.chat_conversation set status = 'ai', closed_at = null, closed_reason = null where id = c.id returning * into c;
  end if;
  insert into app.chat_message (conversation_id, sender, body) values (c.id, 'visitor', v_body) returning id into v_id;
  update app.chat_conversation set last_message_at = now(), last_visitor_at = now(), visitor_typing_at = null where id = c.id;
  perform app.live_bump(array['messages']);
  -- a person answered recently: the assistant stays quiet
  return jsonb_build_object('ok', true, 'id', v_id, 'status', c.status,
    'ai', c.status = 'ai' and not exists (select 1 from app.chat_message m where m.conversation_id = c.id and m.sender = 'staff' and m.at > now() - interval '30 minutes'),
    'name', c.name, 'email', c.email, 'phone', c.phone, 'page', c.page, 'item', c.item,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('sender', x.sender, 'body', x.body, 'meta', x.meta) order by x.id), '[]'::jsonb)
                  from (select * from app.chat_message m where m.conversation_id = c.id and not coalesce((m.meta ->> 'staff_only')::boolean, false) order by m.id desc limit 12) x));
end $$;

-- p: body (null when the assistant could not answer), meta (tools, cents), ok, error, model. A reply for a chat a person has taken is dropped.
create function app.chat_ai_reply(p_token text, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation; v_id bigint;
begin
  select * into c from app.chat_conversation where token = p_token for update;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if c.status <> 'ai' or nullif(p ->> 'body', '') is null then return jsonb_build_object('ok', true, 'dropped', true, 'status', c.status); end if;
  insert into app.chat_message (conversation_id, sender, body, meta) values (c.id, 'ai', left(p ->> 'body', 4000), coalesce(p -> 'meta', '{}'::jsonb)) returning id into v_id;
  update app.chat_conversation set last_message_at = now(), ai_replies = ai_replies + 1 where id = c.id;
  perform app.live_bump(array['messages']);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create function app.chat_staff_note(p_token text, p_note text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation;
begin
  select * into c from app.chat_conversation where token = p_token;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  insert into app.chat_message (conversation_id, sender, body, meta) values (c.id, 'system', left(coalesce(p_note, ''), 4000), '{"staff_only": true}');
  perform app.live_bump(array['messages']);
  return jsonb_build_object('ok', true);
end $$;

-- Staff are alerted once per visitor message that waits for a person.
create function app.chat_alert(p_conv uuid, p_msg bigint) returns boolean language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation;
begin
  select * into c from app.chat_conversation where id = p_conv for update;
  if c.id is null or c.status <> 'waiting' or coalesce(p_msg, 0) <= c.alerted_msg_id then return false; end if;
  update app.chat_conversation set alerted_msg_id = p_msg where id = c.id;
  insert into app.alert (staff_id, code, tier, title, body, url, grp)
    select s.id, 'chat_waiting', 'urgent', 'A visitor is waiting in live chat', 'LC-' || c.number || ': ' || coalesce(c.human_reason, 'a person is needed'), '/staff/chat?c=' || c.id, 'chat'
      from app.staff s where s.active and s.role in ('admin', 'support');
  return true;
end $$;

-- The assistant hands over: the chat waits for a person; the visitor reads p_message (or the default words).
create function app.chat_handoff(p_token text, p_reason text, p_message text default null) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation;
begin
  select * into c from app.chat_conversation where token = p_token for update;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if c.status in ('ai', 'closed') then
    update app.chat_conversation set status = 'waiting', human_requested_at = now(), human_reason = left(p_reason, 300), last_message_at = now() where id = c.id;
    insert into app.chat_message (conversation_id, sender, body, meta) values (c.id, 'ai',
      coalesce(nullif(p_message, ''), 'I am getting a team member for you. Please leave your phone number or email in case we get cut off.'), '{"handoff": true}');
  end if;
  perform app.chat_alert(c.id, (select max(m.id) from app.chat_message m where m.conversation_id = c.id and m.sender = 'visitor'));
  perform app.live_bump(array['messages']);
  return jsonb_build_object('ok', true, 'status', 'waiting');
end $$;

-- p: name, email, phone (the visitor leaves a way to reach them)
create function app.chat_contact(p_token text, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation; v_email text := lower(nullif(btrim(p ->> 'email'), '')); v_phone text := nullif(regexp_replace(coalesce(p ->> 'phone', ''), '[^0-9+]', '', 'g'), '');
begin
  select * into c from app.chat_conversation where token = p_token for update;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('ok', false, 'error', 'email'); end if;
  if v_phone is not null and char_length(v_phone) not between 7 and 16 then return jsonb_build_object('ok', false, 'error', 'phone'); end if;
  update app.chat_conversation set name = coalesce(left(nullif(btrim(p ->> 'name'), ''), 120), name), email = coalesce(v_email, email), phone = coalesce(v_phone, phone) where id = c.id;
  perform app.live_bump(array['messages']);
  return jsonb_build_object('ok', true);
end $$;

-- p: ref (the brand's lead or request reference), set by the brand's lead hook so staff see it on the chat
create function app.chat_link_lead(p_token text, p_ref text) returns void language sql security definer set search_path = app, pg_temp as $$
  update app.chat_conversation set lead_ref = left(p_ref, 80) where token = p_token $$;

-- Staff: list. p: status (open default, waiting, human, ai, closed, mine), limit.
create function app.chat_inbox(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_status text := coalesce(nullif(p ->> 'status', ''), 'open');
begin
  if not app.chat_staff_ok(p_by) then raise exception 'Live chat is for staff' using errcode = '42501'; end if;
  return jsonb_build_object('chats', coalesce((select jsonb_agg(r order by (r ->> 'last_message_at') desc) from (
    select jsonb_build_object('id', c.id, 'number', 'LC-' || c.number, 'status', c.status, 'name', c.name, 'email', c.email, 'phone', c.phone,
        'page', c.page, 'item', c.item, 'reason', c.human_reason, 'assigned_to', c.assigned_to, 'last_message_at', c.last_message_at,
        'last_body', (select left(m.body, 160) from app.chat_message m where m.conversation_id = c.id and not coalesce((m.meta ->> 'staff_only')::boolean, false) order by m.id desc limit 1),
        'unread', (select count(*)::int from app.chat_message m where m.conversation_id = c.id and m.sender = 'visitor' and m.id > c.staff_read_id),
        'needs_reply', c.status in ('waiting', 'human') and c.last_visitor_at is not null and c.last_visitor_at >= coalesce((select max(m.at) from app.chat_message m where m.conversation_id = c.id and m.sender = 'staff'), '-infinity')) as r
      from app.chat_conversation c
     where case v_status when 'open' then c.status <> 'closed' when 'mine' then c.assigned_to = p_by and c.status <> 'closed' else c.status = v_status end
     order by c.last_message_at desc limit least(greatest(coalesce((p ->> 'limit')::int, 100), 1), 200)) q), '[]'::jsonb));
end $$;

create function app.chat_counts(p_by uuid) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if not app.chat_staff_ok(p_by) then raise exception 'Live chat is for staff' using errcode = '42501'; end if;
  return jsonb_build_object('waiting', (select count(*)::int from app.chat_conversation where status = 'waiting'),
    'mine', (select count(*)::int from app.chat_conversation where status = 'human' and assigned_to = p_by),
    'open', (select count(*)::int from app.chat_conversation where status <> 'closed'));
end $$;

-- Staff: one chat with its messages (staff-only notes included). Reading marks it read.
create function app.chat_thread(p_by uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation; v_max bigint;
begin
  if not app.chat_staff_ok(p_by) then raise exception 'Live chat is for staff' using errcode = '42501'; end if;
  select * into c from app.chat_conversation where id::text = p ->> 'id' or 'LC-' || number = upper(btrim(p ->> 'id'));
  if c.id is null then raise exception 'No such chat' using errcode = 'P0002'; end if;
  select max(id) into v_max from app.chat_message where conversation_id = c.id;
  update app.chat_conversation set staff_read_id = greatest(staff_read_id, coalesce(v_max, 0)) where id = c.id;
  return jsonb_build_object('id', c.id, 'number', 'LC-' || c.number, 'status', c.status, 'name', c.name, 'email', c.email, 'phone', c.phone, 'page', c.page,
    'item', c.item, 'lead_ref', c.lead_ref, 'reason', c.human_reason, 'assigned_to', c.assigned_to, 'visitor_online', coalesce(c.visitor_seen_at > now() - interval '45 seconds', false),
    'visitor_typing', coalesce(c.visitor_typing_at > now() - interval '6 seconds', false), 'created_at', c.created_at,
    'messages', app.chat_messages_json(c.id, coalesce((p ->> 'after')::bigint, 0), true));
end $$;

-- Staff actions. p.id = the chat. action: reply (p.body), take, release (back to waiting), note (p.body, staff only), typing, close, reopen.
create function app.chat_staff_do(p_by uuid, p_action text, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation; v_body text := btrim(coalesce(p ->> 'body', ''));
begin
  if not app.chat_staff_ok(p_by) then raise exception 'Live chat is for staff' using errcode = '42501'; end if;
  select * into c from app.chat_conversation where id::text = p ->> 'id' for update;
  if c.id is null then raise exception 'No such chat' using errcode = 'P0002'; end if;
  if p_action = 'typing' then update app.chat_conversation set staff_typing_at = now() where id = c.id; return jsonb_build_object('ok', true); end if;
  if p_action = 'take' then
    if c.status = 'human' and c.assigned_to is distinct from p_by then raise exception 'Another team member has this chat' using errcode = '23505'; end if;
    update app.chat_conversation set status = 'human', assigned_to = p_by where id = c.id;
  elsif p_action = 'release' then
    update app.chat_conversation set status = 'waiting', assigned_to = null where id = c.id;
  elsif p_action = 'reply' then
    if char_length(v_body) not between 1 and 2000 then raise exception 'Write a message first' using errcode = '22023'; end if;
    if c.status = 'closed' then raise exception 'This chat is closed. Reopen it first' using errcode = '22023'; end if;
    if c.status = 'human' and c.assigned_to is distinct from p_by then raise exception 'Another team member has this chat' using errcode = '23505'; end if;
    insert into app.chat_message (conversation_id, sender, staff_id, body) values (c.id, 'staff', p_by, v_body);
    update app.chat_conversation set status = 'human', assigned_to = p_by, last_message_at = now(), staff_typing_at = null,
           first_human_reply_at = coalesce(first_human_reply_at, now()) where id = c.id;
  elsif p_action = 'note' then
    if char_length(v_body) not between 1 and 2000 then raise exception 'Write a note first' using errcode = '22023'; end if;
    insert into app.chat_message (conversation_id, sender, staff_id, body, meta) values (c.id, 'system', p_by, v_body, '{"staff_only": true}');
  elsif p_action = 'close' then
    update app.chat_conversation set status = 'closed', closed_at = now(), closed_by = p_by, closed_reason = 'staff' where id = c.id;
  elsif p_action = 'reopen' then
    update app.chat_conversation set status = 'waiting', closed_at = null, closed_reason = null, last_message_at = now() where id = c.id;
  else raise exception 'Unknown chat action' using errcode = '22023';
  end if;
  perform app.live_bump(array['messages']);
  return jsonb_build_object('ok', true);
end $$;

-- Minute job: a chat nobody touched for 30 minutes (no person involved) closes; with a phone or email it stays a follow-up
-- (closed_reason follow_up), without one it closes as visitor_left and may be resumed by the same visitor for 7 days.
create function app.job_chat_auto_close(p_now timestamptz default now()) returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer;
begin
  with u as (
    update app.chat_conversation c set status = 'closed', closed_at = p_now,
           closed_reason = case when c.email is not null or c.phone is not null then 'follow_up' else 'visitor_left' end
     where c.status in ('ai', 'waiting') and c.last_message_at < p_now - interval '30 minutes'
       and coalesce(c.visitor_seen_at, c.created_at) < p_now - interval '5 minutes'
    returning 1) select count(*) into n from u;
  if n > 0 then perform app.live_bump(array['messages']); end if;
  return n || ' closed';
end $$;

revoke all on function app.chat_staff_ok(uuid), app.chat_messages_json(uuid, bigint, boolean), app.chat_open(jsonb), app.chat_poll(text, bigint), app.chat_typing(text),
  app.chat_visitor_message(text, text), app.chat_ai_reply(text, jsonb), app.chat_staff_note(text, text), app.chat_alert(uuid, bigint), app.chat_handoff(text, text, text),
  app.chat_contact(text, jsonb), app.chat_link_lead(text, text), app.chat_inbox(uuid, jsonb), app.chat_counts(uuid), app.chat_thread(uuid, jsonb),
  app.chat_staff_do(uuid, text, jsonb), app.job_chat_auto_close(timestamptz) from public, anon, authenticated;
grant execute on function app.chat_staff_ok(uuid), app.chat_messages_json(uuid, bigint, boolean), app.chat_open(jsonb), app.chat_poll(text, bigint), app.chat_typing(text),
  app.chat_visitor_message(text, text), app.chat_ai_reply(text, jsonb), app.chat_staff_note(text, text), app.chat_alert(uuid, bigint), app.chat_handoff(text, text, text),
  app.chat_contact(text, jsonb), app.chat_link_lead(text, text), app.chat_inbox(uuid, jsonb), app.chat_counts(uuid), app.chat_thread(uuid, jsonb),
  app.chat_staff_do(uuid, text, jsonb), app.job_chat_auto_close(timestamptz) to service_role;

update app.schema_marker set version = 94, applied_at = now();
