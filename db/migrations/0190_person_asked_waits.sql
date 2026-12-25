-- 0190: a visitor who got an automatic answer and then asks for a person waits again (REQ-050, kit 0.73.3)
-- docs/changes/0190_person_asked_waits.md
-- Test: db/tests/99_reply_watch.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the handover line opens the conversation again in the reply watch, from the tap
select pg_temp.patch_fn('app.reply_watch_row()'::regprocedure,
  $o$  if coalesce((r -> 'meta' ->> 'staff_only')::boolean, false) or$o$,
  $n$  if coalesce((r -> 'meta' ->> 'handoff')::boolean, false) then
    perform app.reply_in(jsonb_build_object('channel', tg_argv[0], 'ref', v_ref, 'at', v_at));
    return new;
  end if;
  if coalesce((r -> 'meta' ->> 'staff_only')::boolean, false) or$n$);

-- and it counts as a question in the Support agent's own list, also when the last words were "thanks"
select pg_temp.patch_fn('app._agent_inbox(text, timestamptz)'::regprocedure,
  $o$m.sender = 'visitor' and m.at > coalesce(a.at, '-infinity') and not app.message_is_closing(m.body)$o$,
  $n$m.at > coalesce(a.at, '-infinity') and (m.sender = 'visitor' and not app.message_is_closing(m.body) or coalesce((m.meta ->> 'handoff')::boolean, false))$n$);

update app.schema_marker set version = 190, applied_at = now();
