-- REQ-088 (0104): lister payouts through Airwallex. An Admin verifies the lister's bank account and approves each payout; the
-- job claims it once under a lock with its own request id; a payee with no verified account keeps the manual To do.
select test.suite('payouts airwallex');
select app.api('account_register', '{"email": "pwlister@example.test", "name": "Pat Lee", "password_hash": "x"}') ->> 'id' as pl \gset
update app.account set email_verified_at = now() where id = :'pl';
select test.mk_staff('PwAdm', 'admin') as adm \gset
select test.mk_staff('PwSup', 'support') as sup \gset
insert into app.payout (id, party_id, reference, amount_cents, eligible_at) values
  ('00000000-0000-4000-8000-0000000000f1', :'pl', 'PW-1', 25000, now() - interval '1 hour');
select test.throws('the lister gives a 3 digit institution number', format($$select app.api('bank_save', jsonb_build_object('account_id', %L, 'account_holder', 'Pat Lee', 'institution_no', '04', 'transit_no', '12345', 'account_no', 'v1.aaa.bbb', 'account_last4', '4567'))$$, :'pl'), 'institution');
select test.throws('a number that was not encrypted is refused', format($$select app.api('bank_save', jsonb_build_object('account_id', %L, 'account_holder', 'Pat Lee', 'institution_no', '004', 'transit_no', '12345', 'account_no', '', 'account_last4', ''))$$, :'pl'), 'account number');
select app.api('bank_save', jsonb_build_object('account_id', :'pl', 'account_holder', 'Pat Lee', 'institution_no', '004', 'transit_no', '12345', 'account_no', 'v1.aaa.bbb', 'account_last4', '4567'));
select test.eq('the lister sees only the last four digits, not verified', app.api('bank', jsonb_build_object('account_id', :'pl')), '{"holder": "Pat Lee", "last4": "4567", "verified": false}'::jsonb);
select app.payouts_manual_todos(500);
select test.eq('no verified bank: the payout is a hand payment To do', (select count(*) from app.todo where source = 'payout:00000000-0000-4000-8000-0000000000f1'), 1::bigint);
select test.eq('the Admin sees the bank to verify', (app.door(:'adm', 'aal2', 'admin_read', 'payout_approvals') -> 'banks' -> 0 ->> 'last4'), '4567');
select test.throws('support cannot read the approvals', format($$select app.door(%L, 'aal2', 'admin_read', 'payout_approvals')$$, :'sup'), 'administrators');
select test.throws('support cannot verify a bank', format($$select app.door(%L, 'aal2', 'admin_do', 'payout_bank_verify', jsonb_build_object('id', %L))$$, :'sup', (select id from app.payout_bank)), 'administrators');
select app.door(:'adm', 'aal2', 'admin_do', 'payout_bank_verify', jsonb_build_object('id', (select id from app.payout_bank)));
select test.eq('the verified bank is no longer waiting', jsonb_array_length(app.door(:'adm', 'aal2', 'admin_read', 'payout_approvals') -> 'banks'), 0);
select test.eq('the payout waits for the Admin, bank verified', (select w ->> 'bank_verified' from jsonb_array_elements(app.door(:'adm', 'aal2', 'admin_read', 'payout_approvals') -> 'waiting') w where w ->> 'reference' = 'PW-1'), 'true');
select test.eq('unapproved it is never claimed', app.payout_awx_claim('00000000-0000-4000-8000-0000000000f1') ->> 'reason', 'Not approved');
select test.throws('support cannot approve', format($$select app.door(%L, 'aal2', 'admin_do', 'payout_approve', jsonb_build_object('id', %L))$$, :'sup', '00000000-0000-4000-8000-0000000000f1'), 'administrators');
select app.door(:'adm', 'aal2', 'admin_do', 'payout_approve', jsonb_build_object('id', '00000000-0000-4000-8000-0000000000f1'));
select test.ok('approved: due', (app.payout_awx_due() -> 'send') ? '00000000-0000-4000-8000-0000000000f1');
select test.eq('claimed once, with its own request id', app.payout_awx_claim('00000000-0000-4000-8000-0000000000f1') ->> 'request_id', 'payout_000000000000400080000000000000f1');
select test.eq('a second run cannot claim it', app.payout_awx_claim('00000000-0000-4000-8000-0000000000f1') ->> 'reason', 'Another run is sending it');
select test.eq('the transfer is recorded as sent', app.payout_awx_result('00000000-0000-4000-8000-0000000000f1', '{"transfer_id":"tr_aj_1","status":"PROCESSING"}'), 'sent');
select app.door(:'adm', 'aal2', 'admin_do', 'payout_switch', '{"on": false}');
select test.eq('switched off', (app.door(:'adm', 'aal2', 'admin_read', 'payout_approvals') ->> 'on'), 'false');
select app.door(:'adm', 'aal2', 'admin_do', 'payout_switch', '{"on": true}');
set role anon;
select test.throws('a browser role cannot save a bank account', $$select app.api_bank_save('{}')$$, 'permission denied');
reset role;
