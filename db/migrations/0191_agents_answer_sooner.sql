-- 0191 (almash REQ-050): an agent answers a live chat that nobody has after about 2 minutes, not 10.
-- A chat a person has keeps its 10 minutes, and an agent stays out while a person writes, so staff can take a chat over at any time.
-- The waits are settings (app.agent_setting). The To do of the reply watch still opens after its own window.
-- Test: db/tests/99_role_agents.sql
create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the two waits are settings: a chat nobody has, and a chat a person has
alter table app.agent_setting add column chat_wait_minutes integer not null default 2 check (chat_wait_minutes between 0 and 60),
  add column taken_chat_wait_minutes integer not null default 10 check (taken_chat_wait_minutes between 0 and 120);
create function app._agent_chat_wait(p_taken boolean) returns interval
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select make_interval(mins => case when p_taken then taken_chat_wait_minutes else chat_wait_minutes end) from app.agent_setting $$;
revoke all on function app._agent_chat_wait(boolean) from public, anon, authenticated;

-- the runner asks once a minute what waits (it was once in 5 minutes)
select pg_temp.patch_fn('app._agent_sweep(timestamptz)'::regprocedure, $o$p_now - interval '5 minutes' then return$o$, $n$p_now - interval '50 seconds' then return$n$);

-- a person answered since the visitor last asked
create function app._agent_chat_answered(p_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((select m.sender = 'staff' and not app._agent_is(m.staff_id) from app.chat_message m
    where m.conversation_id = p_id and (m.sender in ('staff', 'visitor') or coalesce((m.meta ->> 'handoff')::boolean, false)) and not coalesce((m.meta ->> 'staff_only')::boolean, false) order by m.id desc limit 1), false) $$;
revoke all on function app._agent_chat_answered(uuid) from public, anon, authenticated;

-- Support's list of waiting chats
select pg_temp.patch_fn('app._agent_inbox(text, timestamptz)'::regprocedure,
  $o$make_interval(mins => coalesce((select r.window_minutes from app.reply_channel r where r.channel = 'chat'), 10))$o$,
  $n$app._agent_chat_wait(c.status = 'human' and c.assigned_to is not null and not app._agent_is(c.assigned_to))$n$);
-- the answer itself: a person who is writing goes first
select pg_temp.patch_fn('app._agent_own_run(uuid, text, jsonb)'::regprocedure,
  $o$      -- a person has it and answers: stay out.$o$,
  $n$      if c.staff_typing_at > now() - interval '2 minutes' then raise exception 'A person is writing in this chat now.' using errcode = 'P0001'; end if;
      if app._agent_chat_answered(c.id) then raise exception 'A person is answering this chat.' using errcode = 'P0001'; end if;
      -- a person has it and answers: stay out.$n$);

update app.schema_marker set version = 191, applied_at = now();
