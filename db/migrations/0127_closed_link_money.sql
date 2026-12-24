-- 0127 A card link closes when the client presses Pay again or the price changes. The kit now lets go of a card authorized on a
-- closed link. When the money was taken all the same (the link closed in that very moment), nothing is booked on old facts:
-- it stays in the unlinked payments and Finance gets a to-do to match it or give it back.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.payreq_settle(uuid, jsonb)'::regprocedure, $o$  if r.status <> 'open' then return$o$,
  $n$  if r.status in ('canceled', 'expired') and r.kind = 'charge' and p_intent ->> 'status' = 'succeeded' then
    insert into app.todo (title, priority, source, kind, role, url, subject)
    values ('Check ' || r.reference || ': a card was charged on a payment link that had closed. Match it or give it back', 1, 'payment', 'closed_link_paid', 'finance', '/staff/money', 'closed-link:' || p_id)
    on conflict (subject) where done_at is null do nothing;
  end if;
  if r.status <> 'open' then return$n$);
update app.schema_marker set version = 127, applied_at = now();
