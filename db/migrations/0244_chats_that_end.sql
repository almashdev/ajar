-- 0244 A chat that is closed leaves no To do behind, and a chat an agent holds ends like any other (REQ-050, platform REQ-141)
-- The five Ajar chats on the hub's list of people who wait were our own tests of Dec 25 and 26. Each was answered, then left to a
-- person, and nothing ended them: only an answer by a person closed the To do, not closing the chat, and the clean-up skipped a chat
-- that an agent holds. Tests: 99_zzzzzzzzzzzzzzzzzzzzzzz_agents_always.sql, at its end.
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

-- 1. Closing the chat after the hand-back ends the To do too. Not a "follow_up": that visitor left an email or a phone and still waits for the answer there.
select pg_temp.patch_fn('app._agent_handbacks_tick(timestamptz)'::regprocedure, $o$if i.source = 'inbox' then v_shut := $o$,
  $n$if i.source = 'inbox' then v_shut := exists (select 1 from app.chat_conversation c where v_key = 'chat:' || c.id and c.status = 'closed' and c.closed_at >= i.finished_at and c.closed_reason is distinct from 'follow_up') or $n$);

-- 2. A chat an agent holds closes when the visitor stayed away a week: with an email or a phone as a follow-up, so its To do stays.
select pg_temp.patch_fn('app.job_chat_auto_close(timestamptz)'::regprocedure, $o$where (c.status = 'ai' or $o$,
  $n$where (c.status = 'ai' or c.status = 'human' and app._agent_is(c.assigned_to) and c.last_message_at < p_now - interval '7 days' or $n$);

-- 3. Our own five test chats: the visitor's words say so. Their To dos close with the next tick.
update app.chat_conversation c set status = 'closed', closed_at = now(), closed_reason = 'staff'
 where c.status <> 'closed' and c.email is null and c.phone is null and c.number in (1, 2, 3, 5, 6)
   and exists (select 1 from app.chat_message m where m.conversation_id = c.id and m.sender = 'visitor' and m.body ~* 'our own (team|test)|test by (our|the)|this is (just )?a test|please ignore');

update app.schema_marker set version = 244, applied_at = now();
