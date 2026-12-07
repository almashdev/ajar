-- 0106 Airwallex payout guards (REQ-088, @almash/kit 0.16.4): the kit's sql/airwallex-payout-guards.sql.tmpl as it is.
-- From the fresh-eyes reviews of the payout bridges: one payout never has two ways out at once.

-- Guards on top of airwallex-payout.sql.tmpl (kit 0.16.4, REQ-088 fresh-eyes reviews of the payout bridges).
-- Apply right after airwallex-payout.sql.tmpl in a new business; a business that already has it takes this as its next
-- migration. One payout never has two ways out at once:
--   1. A payout whose hand-payment To do ('payout:<id>') is open is never claimed for Airwallex (the switch went off and on
--      again, or the To do came first): it is paid by hand.
--   2. An approval for Airwallex retires the payout's open hand-payment To do (its source changes first, so closing it can
--      never record a hand payment).
--   3. A new bank account takes the approval off payouts tied to the old one, so they go back to an approval or a hand
--      payment instead of waiting forever for an account that is no longer current.
--   4. app.payout_awx_no_key(): the server job calls it when there is no Airwallex key, so the switch goes off and
--      approved payouts get their hand To do (kit payments sendAirwallexPayoutsOrManual).

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.payout_awx_claim(uuid)'::regprocedure,
  $old$  if r.attempts >= 5 then$old$,
  $new$  if exists (select 1 from app.todo t where t.source = 'payout:' || r.id::text and t.done_at is null) then return jsonb_build_object('ok', false, 'reason', 'A hand payment To do is open for it'); end if;
  if r.attempts >= 5 then$new$);

create function app.payout_hand_todo_retire() returns trigger language plpgsql set search_path = app, pg_temp as $$
begin
  update app.todo set source = 'payout_airwallex:' || new.id::text, done_at = now() where source = 'payout:' || new.id::text and done_at is null;
  return new;
end $$;
create trigger payout_hand_todo_retire after update of approved_at on app.payout for each row
  when (new.approved_at is not null and old.approved_at is null) execute function app.payout_hand_todo_retire();

select pg_temp.patch_fn('app.payout_bank_submit(uuid, jsonb)'::regprocedure,
  $old$  update app.payout_bank set is_current = false where party_id = p_party and is_current;$old$,
  $new$  update app.payout set approved_by = null, approved_at = null, bank_id = null, updated_at = now()
   where bank_id in (select id from app.payout_bank where party_id = p_party and is_current) and status in ('pending', 'failed') and transfer_id is null;
  update app.payout_bank set is_current = false where party_id = p_party and is_current;$new$);

create function app.payout_awx_no_key() returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.payout_switch set on_ = false where one and on_;
  if found then insert into app.audit_log (actor, action, subject, detail) values ('tick', 'payout.switch', 'airwallex', '{"on": false, "why": "no key"}'::jsonb); end if;
end $$;

revoke all on function app.payout_hand_todo_retire(), app.payout_awx_no_key() from public, anon, authenticated;
grant execute on function app.payout_awx_no_key() to service_role;

update app.schema_marker set version = 106, applied_at = now();
