-- kit/payments manual payouts (manual-payout.sql.tmpl): a due payout becomes one Admin To do; done To do = sent by hand.
select test.suite('manual payouts');
insert into app.payout (id, party_id, reference, amount_cents, eligible_at) values
  ('00000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'PO-1', 12345, now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000000000a2', gen_random_uuid(), 'PO-2', 500, now() + interval '2 days');
set role service_role;
select test.ok('the payout that is due gets its To do', app.payouts_manual_todos(500) >= 1);
select test.eq('never twice', app.payouts_manual_todos(500), 0);
reset role;
select test.eq('the To do says what to send', (select title from app.todo where source = 'payout:00000000-0000-4000-8000-0000000000a1'), 'Pay out $123.45 CAD by e-Transfer for PO-1, then mark this done');
update app.todo set done_at = now() where source = 'payout:00000000-0000-4000-8000-0000000000a1';
select test.eq('marking it done records the payout as sent by hand', (select status || ' ' || left(transfer_id, 7) from app.payout where reference = 'PO-1'), 'sent manual:');
update app.todo set done_at = null where source = 'payout:00000000-0000-4000-8000-0000000000a1';
select test.eq('reopening it puts the payout back', (select status from app.payout where reference = 'PO-1'), 'pending');
update app.payout set eligible_at = now() - interval '1 minute' where reference = 'PO-2';
set role service_role; select app.payouts_manual_todos(500); reset role;
update app.payout set status = 'held' where reference = 'PO-2';
select test.ok('a held payout closes its To do', (select bool_and(done_at is not null) from app.todo where source in ('payout:00000000-0000-4000-8000-0000000000a2', 'payout_closed:00000000-0000-4000-8000-0000000000a2')));
select test.eq('and stays unpaid', (select status from app.payout where reference = 'PO-2'), 'held');
set role anon;
select test.throws('a browser role cannot run it', $$select app.payouts_manual_todos(1)$$, 'permission denied');
reset role;
