-- 0242 "We have passed your question on" leaves it to a person too, so that person gets a To do (REQ-050). The kit's sql/agents-always-answer.sql.tmpl.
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

select pg_temp.patch_fn('app._agent_says_person(text)'::regprocedure, $o$\m(i|we)\M.{0,15}\m(passed|handed|forwarded|escalated|sent|given) (this|that|it|(all )?your (message|question|request|note|case|details))\M.{0,20}\mto (a|our|the|my)\M'$o$, $n$\m(i|we)\M.{0,15}\m(passed|passing|handed|handing|forwarded|forwarding|escalated|sent|given|raised|flagged) (this|that|it|them|(all )?(of )?your (\w+ )?(message|question|request|note|case|details)s?)\M.{0,20}\m(to|for|with) (a|our|the|my)\M'
      or s ~ '\m(i|we)\M.{0,15}\m(pass|passed|passing|forwarded|forwarding) (this|that|it|them|(all )?(of )?your (\w+ )?(message|question|request|note|case|details)s?) (on|along)\M(?! to (you|the next))'
      or s ~ '\m(i|we)\M.{0,15}\m(pass|passed|passing) (on|along) (this|that|your)\M' or s ~ '\myour (\w+ )?(message|question|request|note|case|details)s? (has|have) been (passed|forwarded|handed|sent|flagged)\M'
      or s ~ '\m(i|we)\M.{0,15}\m(asked|asking|told|alerted|notified|messaged|checked with|checking with) (a|our|the|my) (team|staff|colleagues?|person|manager|owner|team member|(support|sales) team)\M(?! to (always|never|wear|lock|use|bring|leave))' or s ~ '\m(i|we)\M.{0,15}\mlet (our|the|my) (team|staff|colleagues?|person|manager|owner|team member|(support|sales) team) know\M'$n$);

update app.schema_marker set version = 242, applied_at = now();
