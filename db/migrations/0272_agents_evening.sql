-- 0272_agents_evening: No follow-up is sent at night, and what the team asks an agent to send goes out (platform REQ-145). See docs/changes/0272_agents_evening.md.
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


-- no follow-up at night
select pg_temp.patch_fn('app._agent_follow_watch(timestamptz)'::regprocedure, $o$  select count(*), min(due_at) into v_n, v_old$o$, $n$  -- one that no agent took by the evening comes back in the morning: a run after midnight, with the new day's budget, would write at night
  if extract(hour from p_now at time zone 'America/Toronto') not between 9 and 19 then
    delete from app.agent_item i where i.role = 'support' and i.source = 'routine' and i.status = 'queued' and i.source_ref like '%@follow-%' and not exists (select 1 from app.agent_call c where c.item_id = i.id);
    -- one that was begun and not finished keeps its record under another name, so that the morning makes a new one
    update app.agent_item i set status = 'cancelled', finished_at = now(), outcome = 'Nothing was sent by the evening. It comes back in the morning.', source_ref = i.source_ref || '@evening-' || to_char(p_now, 'YYYYMMDD')
     where i.role = 'support' and i.source = 'routine' and i.status = 'queued' and i.source_ref like '%@follow-%';
  end if;
  select count(*), min(due_at) into v_n, v_old$n$);
-- what one of the team asks an agent to send goes out, also when a colleague wrote a short time ago
select pg_temp.patch_fn('app._agent_call(app.agent_role, app.agent_item, text, jsonb, boolean)'::regprocedure, $o$e.source_ref not like '%@decided-%' and app._agent_person_has$o$, $n$e.source <> 'staff' and e.source_ref not like '%@decided-%' and app._agent_person_has$n$);
-- a colleague's text after an agent's text is a correction too: the agent wrote to the lead, the colleague in the conversation with the same number
select pg_temp.patch_fn('app._agent_lesson_pairs(text, timestamptz)'::regprocedure, $o$where s.target = p.ref and$o$, $n$where (s.target = p.ref or p.key like 'text:%' and exists (select 1 from app.phone_thread h join app.lead l on right(regexp_replace(h.phone, '\D', '', 'g'), 10) = right(regexp_replace(l.phone, '\D', '', 'g'), 10) where h.id::text = p.ref and l.id::text = s.target and length(regexp_replace(h.phone, '\D', '', 'g')) >= 10)) and$n$);

update app.schema_marker set version = 272, applied_at = now();
