-- 0162 REQ-057: what the card processor says about refunds and disputes is written down.
-- 1. a refund the bank sends back after it was reported as made: the books stay as they are, one To do asks Finance to pay it another way;
-- 2. a dispute of a payment this site does not know is ignored (the processor account is shared), a new one of ours is a To do for Finance;
-- 3. a refund that went to the wallet still counts when a card refund comes after it (the total was worked out from the card refunds
--    alone, so the wallet part could have been refunded twice).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.refund_event(jsonb)'::regprocedure, $o$  else
    update app.payment set status = v_status$o$, $n$  else
    if v_status = 'failed' and exists (select 1 from app.payment where id = v_id and status = 'succeeded') and not exists (select 1 from app.todo where subject = 'refund_returned:' || v_id) then
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('The bank sent a refund back on ' || v_parent.reference || ': look at it in the card processor and pay the person another way', 1, 'payment', 'refund_returned', 'finance', '/staff/money', 'refund_returned:' || v_id);
    end if;
    update app.payment set status = v_status$n$);
select pg_temp.patch_fn('app.refund_event(jsonb)'::regprocedure, $o$r.kind = 'refund' and r.status = 'succeeded')$o$, $n$r.kind = 'refund' and r.status = 'succeeded')
        + (select coalesce(sum(k.amount_cents), 0) from app.refund_ask k where k.payment_id = v_parent.id and k.status = 'done' and k.refund_id like 'wallet:%')$n$);
select pg_temp.patch_fn('app.dispute_event(jsonb)'::regprocedure, $o$  insert into app.payment_dispute$o$, $n$  if v_payment is null then return; end if;
  if coalesce(p ->> 'status', '') not in ('won', 'lost', 'warning_closed') and not exists (select 1 from app.todo where subject = 'dispute:' || (p ->> 'dispute_id')) then
    insert into app.todo (title, priority, source, kind, role, url, subject) select 'A card payment on ' || y.reference || ' is disputed: send the proof to the card processor before it is due', 1, 'payment', 'card_dispute', 'finance', '/staff/money', 'dispute:' || (p ->> 'dispute_id') from app.payment y where y.id = v_payment;
  end if;
  insert into app.payment_dispute$n$);
update app.schema_marker set version = 162, applied_at = now();
