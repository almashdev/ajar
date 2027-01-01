-- 0271_agents_same_person: An agent is silent in a text conversation when a colleague just wrote to that person (platform REQ-142, REQ-145). See docs/changes/0271_agents_same_person.md.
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


-- A text conversation: the leads with that number
select pg_temp.patch_fn('app._agent_person_has(text, timestamptz)'::regprocedure, $o$(t.ref = p_target or$o$, $n$(t.ref = p_target or t.ref in (select h.id::text from app.lead l join app.phone_thread h on right(regexp_replace(h.phone, '\D', '', 'g'), 10) = right(regexp_replace(l.phone, '\D', '', 'g'), 10) where l.id::text = p_target and length(regexp_replace(l.phone, '\D', '', 'g')) >= 10) or$n$);
select pg_temp.patch_fn('app._agent_talk(timestamptz)'::regprocedure, $o$select 'text:' || m.id, l.id::text,$o$, $n$select 'text:' || m.id, h.id::text,$n$);
select pg_temp.patch_fn('app._agent_talk(timestamptz)'::regprocedure, $o$cross join lateral (select x.id, x.email, x.name from app.lead x where length(regexp_replace(h.phone, '\D', '', 'g')) >= 10 and right(regexp_replace(x.phone, '\D', '', 'g'), 10) = right(regexp_replace(h.phone, '\D', '', 'g'), 10) order by x.created_at desc limit 1) l$o$, $n$left join lateral (select x.id, x.email, x.name from app.lead x where length(regexp_replace(h.phone, '\D', '', 'g')) >= 10 and right(regexp_replace(x.phone, '\D', '', 'g'), 10) = right(regexp_replace(h.phone, '\D', '', 'g'), 10) order by x.created_at desc limit 1) l on true$n$);
-- a note for the team is no message to the person
select pg_temp.patch_fn('app._agent_call(app.agent_role, app.agent_item, text, jsonb, boolean)'::regprocedure, $o$case when e.source_ref not like '%@decided-%' and$o$, $n$case when t.tool not like '%\_note' and e.source_ref not like '%@decided-%' and$n$);
-- who heard nothing for a week is left in peace, also on the day the agents are switched on again
select pg_temp.patch_fn('app._agent_follow_ups(timestamptz)'::regprocedure, $o$from runs r where r.sent <= 3$o$, $n$from runs r where r.sent <= 3 and r.last_at > p_now - interval '7 days'$n$);

update app.schema_marker set version = 271, applied_at = now();
