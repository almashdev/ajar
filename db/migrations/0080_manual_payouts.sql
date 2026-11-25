-- 0080 Payouts by hand (owner rule 2026-11-24: cards run on Helcim only, and Helcim has no Connect, so nothing is paid
-- out through a card processor). The kit's sql/manual-payout.sql.tmpl as it is: a payout whose hold has passed becomes one
-- Admin To do ("Pay out ... by e-Transfer"); marking it done records the payout as sent by hand. The tick runs
-- app.payouts_manual_todos() (kit payments queueManualPayouts). docs/almash-port/carmacars-port-log.md.

-- Manual payouts (owner rule 2026-11-24: cards run on Helcim only, and Helcim has no Connect). After payments.sql.tmpl
-- and alerts.sql.tmpl (app.todo). A payout whose hold window has passed becomes one Admin To do ("Pay out ... by
-- e-Transfer"); marking that To do done records the payout as sent by hand (transfer id `manual:<to do id>`), so the
-- statements, the ledger and the payee's page show it paid. A payout that is held, canceled or reversed while its To do
-- is open closes that To do. The kit's payouts_manual_todos() runs from the tick (kit payments queueManualPayouts).

create function app.payouts_manual_todos(p_limit integer default 50) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_n integer := 0; r record;
begin
  for r in
    select o.id, o.reference, o.amount_cents, o.currency from app.payout o
     where o.status in ('pending', 'failed') and o.eligible_at <= now() and o.transfer_id is null
       and not exists (select 1 from app.todo t where t.source = 'payout:' || o.id::text)
       and not exists (select 1 from app.payment s where s.id = o.source_payment and (s.disputed or s.status <> 'succeeded' or s.refunded_cents >= s.captured_cents))
     order by o.eligible_at limit greatest(1, least(coalesce(p_limit, 50), 500))
  loop
    insert into app.todo (title, due, priority, source)
    values (format('Pay out $%s %s by e-Transfer for %s, then mark this done', to_char(r.amount_cents / 100.0, 'FM999999990.00'), upper(r.currency), r.reference),
            current_date, 1, 'payout:' || r.id::text);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Done To do: the payout is sent by hand. Reopened To do (done_at cleared) before anything else happened: back to pending.
-- The triggers are plain (never SECURITY DEFINER); they call the two checked functions below, which own the writes.
create function app.payout_manual_mark(p_todo uuid, p_source text, p_done boolean) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid;
begin
  if p_source is null or p_source !~ '^payout:[0-9a-f-]{36}$' then return; end if;
  v_id := substr(p_source, 8)::uuid;
  if p_done then
    update app.payout set status = 'sent', transfer_id = 'manual:' || p_todo::text, sent_at = now(), error = null, updated_at = now()
     where id = v_id and status in ('pending', 'failed', 'sending') and transfer_id is null;
  else
    update app.payout set status = 'pending', transfer_id = null, sent_at = null, updated_at = now()
     where id = v_id and transfer_id = 'manual:' || p_todo::text;
  end if;
end $$;
create function app.payout_manual_todo_done() returns trigger language plpgsql set search_path = app, pg_temp as $$
begin
  if (new.done_at is null) <> (old.done_at is null) then perform app.payout_manual_mark(new.id, new.source, new.done_at is not null); end if;
  return new;
end $$;
create trigger todo_manual_payout after update of done_at on app.todo for each row
  when (new.source like 'payout:%') execute function app.payout_manual_todo_done();

-- A payout that stops being owed (held, canceled, reversed) closes its open To do.
create function app.payout_manual_close(p_payout uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.todo set done_at = now() where source = 'payout:' || p_payout::text and done_at is null;
end $$;
create function app.payout_manual_todo_close() returns trigger language plpgsql set search_path = app, pg_temp as $$
begin
  perform app.payout_manual_close(new.id);
  return new;
end $$;
create trigger payout_manual_todo_close after update of status on app.payout for each row
  when (new.status in ('held', 'canceled', 'reversed') and new.status is distinct from old.status) execute function app.payout_manual_todo_close();

revoke all on function app.payouts_manual_todos(integer) from public, anon, authenticated;
grant execute on function app.payouts_manual_todos(integer) to service_role;
do $$ declare f text; begin
  foreach f in array array['app.payout_manual_mark(uuid, text, boolean)', 'app.payout_manual_close(uuid)', 'app.payout_manual_todo_done()', 'app.payout_manual_todo_close()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  -- the triggers run as the caller (the server role), so it runs the two checked functions too
  grant execute on function app.payout_manual_mark(uuid, text, boolean), app.payout_manual_close(uuid) to service_role;
end $$;

update app.schema_marker set version = 80, applied_at = now();
