-- 0127 Money taken on a card link that had already closed is recorded. Pressing Pay again, or a new price, closes the older link; a
-- client who finishes in the older card form paid with nothing on the books but a line in the unlinked list. It is now
-- recorded like any payment, and Finance gets a to-do to check it or give it back.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.payreq_settle(uuid, jsonb)'::regprocedure, $o$  if r.status <> 'open' then return$o$,
  $n$  if r.status in ('canceled', 'expired') and r.kind = 'charge' and p_intent ->> 'status' = 'succeeded' then
    r.intent_id := coalesce(r.intent_id, p_intent ->> 'id');
  elsif r.status <> 'open' then return$n$);
select pg_temp.patch_fn('app.payreq_settle(uuid, jsonb)'::regprocedure, $o$  update app.payment_request set status = 'paid', settled_at = now(), payment_id = v_payment where id = p_id;$o$,
  $n$  if r.status in ('canceled', 'expired') then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Check ' || r.reference || ': it was paid on a card link that had closed. Give the money back if it was paid twice', 1, 'payment', 'closed_link_paid', 'finance', '/staff/payments', 'closed-link:' || p_id)
      on conflict (subject) where done_at is null do nothing;
  end if;
  update app.payment_request set status = 'paid', settled_at = now(), payment_id = v_payment where id = p_id;$n$);
update app.schema_marker set version = 127, applied_at = now();
