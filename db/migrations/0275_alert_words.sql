-- 0275_alert_words: every alert and To do reads as a person would write it (platform REQ-156). See docs/changes.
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

-- the parts every business shares: one thing is "1 lead waits", money has its comma, the same To do is not written twice in one, and the agents need a person
do $$
declare f record; d text; n text; v_done integer := 0;
  v_money text[] := array['ask_answered', 'payouts_manual_todos', 'payout_awx_fit', 'bank_receipt_tick', '_refund_once', 'rental_cancel', 'api_cash_received', 'sale_refund', 'api_claim_captured', 'api_etransfer_sent', 'd_gift_card_void', 'cart_paid', 'refund_add', 'biz_claim_detach', 'd_wallet_credit'];
begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'app' and p.prokind = 'f'
     and p.proname = any (array['_agent_handback', '_agent_handback_again', '_agent_follow_watch', '_mail_hold', 'heal_agent_crawl', '_crawl_problems', 'ask_answered', 'payouts_manual_todos', 'payout_awx_fit', 'bank_receipt_tick', '_refund_once', 'todo_rules'] || v_money) loop
    d := pg_get_functiondef(f.oid);
    n := replace(d, $o$p_item.number || ' needs a person: '$o$, $n$case p_item.number when 'Agents' then 'The agents need' else p_item.number || ' needs' end || ' a person: '$n$);
    n := replace(n, $o$v_n || ' leads wait over a day for their next message. '$o$, $n$case when v_n = 1 then '1 lead waits over a day for its next message. ' else v_n || ' leads wait over a day for their next message. ' end$n$);
    n := replace(n, $o$'somebody a colleague talks to wrote. Without an answer in an hour an agent answers'$o$, $n$'somebody a colleague already talks to wrote'$n$);
    n := replace(n, $o$'Somebody a colleague already talks to wrote an email. Without an answer in an hour an agent answers it.'$o$, $n$'Answer it within the hour, or an agent answers it.'$n$);
    n := replace(n, $o$format('%s answers in 10 minutes (%s). Pages: %s', w.down,$o$, $n$format(case when w.down = 1 then '%s answer' else '%s answers' end || ' in 10 minutes (%s). Pages: %s', w.down,$n$);
    n := replace(n, $o$format('%s answers in 10 minutes (%s). Pages: %s', w.app,$o$, $n$format(case when w.app = 1 then '%s answer' else '%s answers' end || ' in 10 minutes (%s). Pages: %s', w.app,$n$);
    if f.proname = any (v_money) then n := replace(replace(n, $o$'FM999999990.00'$o$, $n$'FM999,999,990.00'$n$), $o$'FM999990.00'$o$, $n$'FM999,999,990.00'$n$); end if;
    n := replace(n, $o$detail = concat_ws(E'\n', t.detail, v_also)$o$, $n$detail = concat_ws(E'\n', t.detail, case when v_also = any (string_to_array(app.todo_also(t.title, t.detail), E'\n')) then null else v_also end)$n$);
    if n <> d then execute n; v_done := v_done + 1; end if;
  end loop;
  if v_done < 3 then raise exception 'only % of the shared texts were found', v_done; end if;
end $$;

update app.schema_marker set version = 275, applied_at = now();
