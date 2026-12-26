-- 0248 A bonus, a better price, more days on an offer and money by a day are promises too, so an agent never writes them (REQ-050). The kit's sql/agents-always-answer.sql.tmpl.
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

select pg_temp.patch_fn('app._agent_gives(text,text)'::regprocedure, $o$  k_money constant text := '(?:costs?|fees?|charges?|balance|bills?|price|difference|deposit|payments?|invoice|rent)';
$o$, $n$  k_money constant text := '(?:costs?|fees?|charges?|balance|bills?|price|difference|deposit|payments?|invoice|rent)';
  v_said text;
$n$);
select pg_temp.patch_fn('app._agent_gives(text,text)'::regprocedure, $o$  -- nothing is charged. How a request$o$, $n$  -- the same in other words: a bonus, a better price, more days on an offer, money by a day. What follows a "no" or a "not" gives nothing
  v_said := regexp_replace(s, '\y(whether|no|not|never|cannot|without|\w+n''t)\y.*$', '');
  if v_said ~ '\y(there(''s| is|''ll be| will be)|you(''ll| will|''ve| have)?( also| even)? (get|got|have|receive|earn)|(we|i)(''ll|''ve| will| have| can)?( also| gladly| happily)? (add|added|give|gave|given|send|sent|include|included)|here(''s| is)|with)\y[^,]{0,20}\ybonus\y(?! (room|page|question|card))'
     or v_said ~ '\y(we|i)(''ll|''ve| will| have| can| could| would)?( just| also| gladly| happily)? (top(ped)? up|bump(ed)?( up)?|rais(e|ed)|increas(e|ed)|upped|up|sweeten(ed)?|boost(ed)?|improv(e|ed)|match(ed)?|beat)\y[^,]{0,6}\y(your|the|that|this|their|any|his|her|our) ([\w-]+ ){0,2}(offers?|prices?|quotes?|payouts?|amounts?|rates?|deals?)\y(?! (to|with|list))'
     or v_said ~ '\y(we|i)(''ll|''ve| will| have| can)?( just)? bump(ed)? (it|that) up\y|\y(more|higher|better) than (the|your|our) (offer|quote|price|estimate)\y'
     or v_said ~ '\y(we|i)(''ll|''ve| will| have| can| could| would)?( just| also| gladly| happily)? (extend(ed)?|prolong(ed)?)\y[^,]{0,8}\y(it|your|the|that|this)\y|\y(offer|quote|price|deadline|booking|rental|stay|hold)\y[^,]{0,12}\y(been|was|is) (extended|prolonged)\y|\y(we|i)(''ve| have)? (given|gave) you until\y'
     or v_said ~ '\y(we|i)(''ll|''ve| will| have| can| could| would)?( just| also| gladly| happily)? (hold|held|keep|kept|honou?r(ed)?)\y[^,]{0,8}\y(your|the|that|this) (\w+ )?(offer|quote|price|rate|deal)\y[^,]{0,25}\y(for|another|until|till)\y'
     or v_said ~ '\y(offer|quote|price|rate|deal)\y[^,]{0,20}\y(good|valid|open|stands?|held)\y[^,]{0,15}\y(more|extra|another|additional|longer)\y'
     or v_said ~ '\ywe owe you (one|an?|some|money|the)\y|\ywe owe you \$|\y(expect|you(''ll| will)? get|give you|there''s|there is|your payout)\y[^,]{0,25}\y(something|a (little|bit|few)( \w+)?) extra\y|\y(something|a (little|bit)) extra\y[^,]{0,15}\y(for you|payout|payment|from us)\y'
     or v_said ~ '\y(your|the) (money|payout|cash|funds|payment|refund)\y[^,]{0,12}\y(on (its|the) way|coming|en route|(will|''ll|should) (arrive|be there|be in|land|be sent|go out|reach)|(is|are) being sent)\y|\yyou(''ll| will)? (have|get|see) (your|the) money (by|in|on|within|today|tomorrow)\y|\y(we|i)(''ll| will)? pay you (today|tonight|tomorrow|right away|(by|on|within|in) (the |a |an )?(\d|monday|tuesday|wednesday|thursday|friday|saturday|sunday|day|week|end of))\y'
     or v_said ~ '\y(you(''ll| will)?( be| get)?|you(''re| are)( being| getting)?) paid\y[^,]{0,20}\y(today|tonight|tomorrow|this week|next week|right away|(in|within|by|on|before) (the next |a |an |about )?(\d+|few|monday|tuesday|wednesday|thursday|friday|saturday|sunday|day|week|hour|end of))\y' then return 'free'; end if;
  -- nothing is charged. How a request$n$);

update app.schema_marker set version = 248, applied_at = now();
