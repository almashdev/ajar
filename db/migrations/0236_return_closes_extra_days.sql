-- 0236 REQ-136: a rental that is over never charges or keeps open extra days nobody paid.
-- Before: agreed days whose card was refused or never tried stayed "accepted" after the item came back. The minute job could still charge the card,
-- and the pay link stayed open. A renter who came back early was asked for days they did not have. Late returns keep their own late fee.
-- Test: db/tests/99_zzzzzz_still_to_pay.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- The rental row is locked by the change itself, and api_extension_result takes that lock first: a charge that was already on its way when the
-- item came back finds the extension closed, and the money becomes a To do for Finance to give back (paid_for_nothing).
create function app.rental_extra_days_closed() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare e app.rental_extension; v_pay uuid;
begin
  for e in select * from app.rental_extension x where x.request_id = new.id and x.status in ('asked', 'accepted', 'failed') and x.payment_id is null for update loop
    continue when app.transfer_reported(array[e.number]);  -- a reported e-Transfer is left alone: its money is matched by a person
    update app.rental_extension set status = 'cancelled', answered_at = coalesce(answered_at, now()) where id = e.id;
    -- the card was charged, and the run stopped before the days were added: the money is not lost
    for v_pay in select y.id from app.payment y where y.reference = e.number and y.kind in ('charge', 'manual') and y.status = 'succeeded' loop perform app.paid_for_nothing(e.number, v_pay); end loop;
    -- the item was kept for days that were agreed and never paid: a person decides on a late charge
    if new.status = 'returned' and e.status <> 'asked' and (coalesce(new.returned_at, now()) at time zone 'America/Toronto')::date > e.old_end then
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('Rental ' || new.number || ' came back after its last day, and the agreed extra days ($' || app.dollars(e.total_cents) || ') were never paid. Add a late charge if it is owed', 1, 'payment', 'extra_days_unpaid', 'finance', '/staff/requests/' || new.id, 'extra-days:' || e.id)
        on conflict (subject) where done_at is null do nothing;
    end if;
  end loop;
  update app.payment_request f set status = 'canceled' where f.id in (select r.id from app.payment_request r join app.rental_extension x on x.number = r.reference
    where x.request_id = new.id and x.status = 'cancelled' and r.status = 'open' for update of r skip locked);
  return null;
end $$;
revoke all on function app.rental_extra_days_closed() from public, anon, authenticated, service_role;
create trigger rent_request_extra_days after update of status on app.rent_request for each row
  when (old.status not in ('returned', 'closed', 'cancelled') and new.status in ('returned', 'closed', 'cancelled')) execute function app.rental_extra_days_closed();

select pg_temp.patch_fn('app.api_extensions_due(jsonb)'::regprocedure, $o$where e.status = 'accepted' and e.payment_id is null$o$, $n$where e.status = 'accepted' and q.status in ('confirmed', 'active') and e.payment_id is null$n$);

-- rentals that are over already
with over as (update app.rental_extension e set status = 'cancelled' from app.rent_request q
  where q.id = e.request_id and q.status in ('returned', 'closed', 'cancelled') and e.status in ('accepted', 'failed') and e.payment_id is null and not app.transfer_reported(array[e.number]) returning e.number)
select app.paid_for_nothing(o.number, y.id) from over o join app.payment y on y.reference = o.number and y.kind in ('charge', 'manual') and y.status = 'succeeded';
update app.payment_request f set status = 'canceled' from app.rental_extension e
  where e.number = f.reference and e.status = 'cancelled' and f.status = 'open';

update app.schema_marker set version = 236, applied_at = now();
