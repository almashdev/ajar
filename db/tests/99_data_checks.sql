-- REQ-029 (0113): the data checks registry. Every check has its function, each one is seen by staff on the account,
-- a warning is put off or marked correct (then the member's banner closes it too), a blocking one cannot be, and the
-- reminder email goes once a day. Browser roles and the server role reach none of it but through the door.
select test.suite('data checks');
select test.eq('every registry row has its function', (select count(*) from app.data_check_unwired()), 0::bigint);
select app.api('account_register', '{"email": "dc-one@example.test", "name": "Nadia", "password_hash": "x"}') ->> 'id' as dca \gset
select app.api('account_register', '{"email": "dc-lister@example.test", "name": "Omar Haddad", "password_hash": "x"}') ->> 'id' as dcl \gset
select test.mk_staff('DcSup', 'support') as dsup \gset
select test.mk_staff('DcFin', 'finance') as dfin \gset
-- a renter with one name and no phone, renting
update app.account set place_id = 'toronto' where id = :'dca';
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at, pickup_postal)
  values ('00000000-0000-4000-8000-0000000dc001', :'dcl', 'published', 'dc-test-ladder', 'Ladder for the data check test', 'tools', 'toronto', 'good', 'A ladder for the data check test, ready to go.', 2500, now(), 'V5K 0A1');
update app.account set lister_status = 'approved', lister_type = 'individual', phone = '+15555550123' where id = :'dcl';
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  values ('00000000-0000-4000-8000-0000000dc001', :'dca', :'dcl', current_date + 5, current_date + 6, 'new', 2500, 5000);
select app.data_issues_of('account', :'dca') as ri \gset
select test.ok('one name: a warning for a renter', :'ri'::jsonb @> '[{"key": "account_name", "severity": "warning"}]');
select test.ok('no phone: a warning', :'ri'::jsonb @> '[{"key": "account_phone"}]');
select test.ok('the lister block is not raised for a renter', not (:'ri'::jsonb @> '[{"key": "account_name_block"}]'));
select app.data_issues_of('account', :'dcl') as li \gset
select test.ok('a pickup postal code in another province than the place: a warning', :'li'::jsonb @> '[{"key": "account_pickup_province", "severity": "warning"}]');
-- the bank account in another name
insert into app.payout_bank (party_id, account_holder, institution_no, transit_no, account_no, account_last4) values (:'dcl', 'Rita Other', '004', '12345', 'v1.aaa.bbb', '4567');
select test.ok('a bank account in another name: a warning', app.data_issues_of('account', :'dcl') @> '[{"key": "account_payout_name"}]');
update app.payout_bank set account_holder = 'O Haddad' where party_id = :'dcl';
select test.ok('the same last name is fine', not (app.data_issues_of('account', :'dcl') @> '[{"key": "account_payout_name"}]'));
-- a lister with one name: blocking, and it cannot be put off
update app.account set name = 'Omar' where id = :'dcl';
select test.ok('a lister with one name: blocking', app.data_issues_of('account', :'dcl') @> '[{"key": "account_name_block", "severity": "blocking"}]');
select test.throws('a blocking issue cannot be put off', format($$select app.door(%L, 'aal2', 'staff_do', 'data_check_answer', jsonb_build_object('id', %L, 'key', 'account_name_block', 'answer', 'later'))$$, :'dsup', :'dcl'), 'cannot be put off');
-- an expired ID: blocking
insert into app.id_check (account_id, status, expires_on) values (:'dca', 'approved', current_date - 3);
select test.ok('an expired ID: blocking', app.data_issues_of('account', :'dca') @> '[{"key": "account_id_expired", "severity": "blocking"}]');
-- staff read the list and one account
select test.ok('staff see the account in the list', app.door(:'dsup', 'aal2', 'staff_read', 'data_checks') -> 'accounts' @> jsonb_build_array(jsonb_build_object('id', :'dca')));
select test.ok('and its issues on its page', jsonb_array_length(app.door(:'dsup', 'aal2', 'staff_read', 'data_checks', jsonb_build_object('id', :'dca')) -> 'issues') >= 3);
-- answers
select test.throws('correct needs a reason', format($$select app.door(%L, 'aal2', 'staff_do', 'data_check_answer', jsonb_build_object('id', %L, 'key', 'account_name', 'answer', 'correct', 'reason', 'ok'))$$, :'dsup', :'dca'), 'Say why');
select app.door(:'dsup', 'aal2', 'staff_do', 'data_check_answer', jsonb_build_object('id', :'dca', 'key', 'account_name', 'answer', 'correct', 'reason', 'She uses one name only'));
select test.ok('marked correct: closed for staff', not (app.data_issues_of('account', :'dca') @> '[{"key": "account_name"}]'));
select test.ok('and in the member banner', not (app.api('data_checks', jsonb_build_object('account_id', :'dca')) -> 'checks' @> '[{"code": "name"}]'));
select test.eq('the answer is in the audit log', (select count(*) from app.audit_log where action = 'staff_do' and subject = 'data_check_answer' and actor = :'dsup'), 1::bigint);
select app.door(:'dsup', 'aal2', 'staff_do', 'data_check_answer', jsonb_build_object('id', :'dca', 'key', 'account_phone', 'answer', 'later'));
select test.ok('later: closed for now', not (app.data_issues_of('account', :'dca') @> '[{"key": "account_phone"}]'));
select test.ok('but the member still sees it', app.api('data_checks', jsonb_build_object('account_id', :'dca')) -> 'checks' @> '[{"code": "phone"}]');
-- the reminder: an email with what is open, once a day, and it reopens "later"
select app.door(:'dsup', 'aal2', 'staff_do', 'data_check_remind', jsonb_build_object('id', :'dca')) as rem \gset
select test.eq('the reminder email goes to the member', (:'rem'::jsonb -> 'notices' -> 0 ->> 'code') || ' ' || (:'rem'::jsonb -> 'notices' -> 0 -> 'to' ->> 0), 'account_fix_details dc-one@example.test');
select test.ok('it lists what to fix', jsonb_array_length(:'rem'::jsonb -> 'notices' -> 0 -> 'data' -> 'items') >= 2);
select test.ok('the reminder reopened the warning put off', app.data_issues_of('account', :'dca') @> '[{"key": "account_phone"}]');
select test.throws('once a day', format($$select app.door(%L, 'aal2', 'staff_do', 'data_check_remind', jsonb_build_object('id', %L))$$, :'dsup', :'dca'), 'Try again tomorrow');
select test.throws('nothing open: refused', format($$select app.door(%L, 'aal2', 'staff_do', 'data_check_remind', jsonb_build_object('id', %L))$$, :'dsup', test.id('dc-none')), 'not found');
-- who may
set role service_role;
select test.throws('the server role cannot read the registry directly', $$select * from app.data_check$$, 'permission denied');
select test.throws('or run a check directly', format($$select app.data_issues_of('account', %L)$$, :'dca'), 'permission denied');
reset role;
-- clean up for the suites after this one
delete from app.payout_bank where party_id = :'dcl';
delete from app.id_check where account_id = :'dca';
delete from app.rent_request where listing_id = '00000000-0000-4000-8000-0000000dc001';
delete from app.listing where id = '00000000-0000-4000-8000-0000000dc001';
