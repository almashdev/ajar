-- 0233 "A person will reply" is no end of an agent's work (REQ-050): the item goes to that person, with a To do. After an agent that said so and
-- called it done, nobody was told. The rules are the kit's (sql/agents-always-answer.sql.tmpl).
-- Test: 99_zzzzzzzzzzzzzzzzzzzzzzz_agents_always.sql, at its end.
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

-- "A person will reply" is no end of the work: when the last message an agent sent says so, the item goes to a person, with a To do.
-- A sentence that waits for the customer ("once you send the file, our team checks it", "write back and we will help you") is not meant.
create function app._agent_says_person(p_text text) returns boolean language sql immutable set search_path = pg_catalog, pg_temp as $$
  select exists (select 1 from regexp_split_to_table(translate(lower(coalesce(p_text, '')), chr(8217), ''''), '[.!?\n]+') s
    where s !~ '\m(once|after|when|if|as soon as) (you|your)\M' and s !~ '^\s*(please |just )?(reply|write|message|send|any questions)\M' and s !~ '\m(will|shall) (never|not)\M' and (
      s ~ '\m((a|another|one of our) (real |live )?(person|human|colleagues?|team member|member of (our|the) team|specialist|manager|people)|(someone|somebody)(?! at your)|our (team|staff|people|(support|sales) team)|the team|my colleagues?)\M.{0,60}(\m(will|shall|(is|are) going to)|''ll)\M.{0,25}\m(reply|respond|answer|(get|come|be) back|contact|reach out|follow up|(be|get) in touch|look|check|confirm|review|let you know|write|call|email|text|message|help|take (it|this|over))\M'
      or s ~ '\m(i|we|let me)\M' and s ~ '(\m(will|shall|going to|let me|checking)|''ll)\M.{0,70}\m(update you|(get|come|be) back to you|(be|get) in touch|follow up|look into|check with)\M'
      or s ~ '\m(i|we)\M.{0,15}\m(passed|handed|forwarded|escalated|sent|given) (this|that|it|(all )?your (message|question|request|note|case|details))\M.{0,20}\mto (a|our|the|my)\M'
      or s ~ '\myou(''ll| will) hear (back )?from\M')) $$;
create function app._agent_leaves_it(p_item app.agent_item) returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((select app._agent_says_person(c.args ->> t.body_key) from app.agent_call c join app.agent_tool t on t.role = p_item.role and t.tool = c.tool and t.body_key is not null
                    where c.item_id = p_item.id and c.state = 'done' order by c.id desc limit 1), false) $$;
select pg_temp.patch_fn('app._agent_finished(app.agent_item,text)'::regprocedure, $o$  if e.status in ('handed_back', 'failed') then$o$, $n$  if e.status = 'done' and e.source = 'inbox' and app._agent_leaves_it(e) then
    update app.agent_item set status = 'handed_back', outcome = left('The agent told them that a person will reply. ' || coalesce(e.outcome, ''), 4000) where id = e.id returning * into e;
  end if;
  if e.status in ('handed_back', 'failed') then$n$);
-- and a "thank you" after such a message does not close that To do
select pg_temp.patch_fn('app._agent_handbacks_tick(timestamp with time zone)'::regprocedure, $o$and not exists (select 1 from app.agent_call c where c.item_id = i.id and c.state = 'done')$o$,
  $n$and not exists (select 1 from app.agent_item k join app.agent_call c on c.item_id = k.id and c.state = 'done' where k.role = v_role and k.source = 'inbox' and split_part(k.source_ref, '@', 1) = split_part(i.source_ref, '@', 1)
                    and (k.id = i.id or k.status in ('handed_back', 'failed') and k.finished_at >= t.created_at))$n$);
-- extra time given in other words ("we are offering you two free days") is time given too
select pg_temp.patch_fn('app._agent_gives(text,text)'::regprocedure, $o$\y(give|giving|gave|offer|offering) you (\w+ ){0,2}(extra|more|additional|free) (days?$o$, $n$\y(give|giving|gave|offer|offering) you (\w+ ){0,2}(extra|more|additional|free) (weeks?|months?|days?$n$);
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname in ('_agent_says_person', '_agent_leaves_it') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 233, applied_at = now();
