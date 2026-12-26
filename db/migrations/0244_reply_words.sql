-- 0244 The To do for a chat that waits says what the person wrote last and opens that chat, not the list (REQ-141; kit
-- sql/reply-words.sql.tmpl). The hub shows it as one row and one email a person. Test: db/tests/99_zz_reply_words.sql.
create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $patch$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $patch$;

create function app.reply_todo_words() returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer;
begin
  with w as (
    select t.id, '/staff/chat?c=' || c.ref as url, 'They wrote: ' || nullif(case when length(m.body) > 300 then left(m.body, 297) || '...' else m.body end, '') as detail
      from app.todo t
      cross join lateral (select case when split_part(t.source, ':', 3) ~ '^[0-9a-f]{8}-[0-9a-f-]{27}$' then split_part(t.source, ':', 3)::uuid end as ref) c
      left join lateral (select btrim(regexp_replace(x.body, '\s+', ' ', 'g')) as body from app.chat_message x
                          where x.conversation_id = c.ref and x.sender = 'visitor' order by x.id desc limit 1) m on true
     where t.done_at is null and t.source like 'reply_unanswered:chat:%' and c.ref is not null
       -- a To do that others were joined into keeps its own words
       and coalesce(jsonb_array_length(nullif(to_jsonb(t) -> 'merged', 'null')), 0) = 0)
  update app.todo t set url = w.url, detail = coalesce(w.detail, t.detail) from w
   where t.id = w.id and (t.url is distinct from w.url or (w.detail is not null and t.detail is distinct from w.detail));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.reply_todo_words() from public, anon, authenticated;

-- every minute with the watch: a new To do gets both, one that is open follows the person's newest message
select pg_temp.patch_fn('app.reply_watch(timestamptz)'::regprocedure, $old$  return n;$old$, $new$  -- the words never stop the watch
  begin perform app.reply_todo_words(); exception when others then raise warning 'words of a waiting message: %', sqlerrm; end;
  return n;$new$);

update app.schema_marker set version = 244, applied_at = now();
