-- 0194 (almash REQ-050): when a sentence gives something away, the agent leaves it out and answers the rest.
-- The refusal told it to hand back, so a visitor whose answer had the words "costs nothing" got no answer at all.
-- Test: db/tests/99_role_agents.sql
create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app._agent_figure_error(uuid, text)'::regprocedure, 'no waived fee, no half price, no discount. Hand back.', 'no waived fee, no half price, no discount, and never the words costs nothing. Leave that sentence out and answer the rest. Hand back when it is all they ask.');

update app.schema_marker set version = 194, applied_at = now();
