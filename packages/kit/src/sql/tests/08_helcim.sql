-- kit/payments Helcim store (helcim.sql.tmpl): one row per payment, call results kept for good, nothing writable by a role.
select test.suite('kit helcim');
create function pg_temp.hrow(p_id text, p_status text, p_extra jsonb default '{}'::jsonb) returns jsonb language sql as
  $$ select jsonb_build_object('id', p_id, 'key', 'k:' || p_id, 'status', p_status, 'amountCents', 5000, 'customerCode', 'ZL1', 'checkoutToken', 'ct_' || p_id,
       'secretToken', 'st_secret', 'transactionId', null, 'captureTransactionId', null, 'createdAt', 1000) || p_extra $$;

set role service_role;
select test.throws('the server role cannot write the store directly', $$insert into app.helcim_intent (id, key, amount_cents, status, created_ms, row) values ('hc_aaaaaaaaaaaaaaaaaaaaaaaa', 'k', 1, 'succeeded', 1, '{}')$$, 'permission denied');
reset role;
set role anon;
select test.throws('a browser role cannot read it', $$select app.helcim_intent_find('id', 'hc_aaaaaaaaaaaaaaaaaaaaaaaa')$$, 'permission denied');
reset role;

set role service_role;
select app.helcim_intent_put(pg_temp.hrow('hc_aaaaaaaaaaaaaaaaaaaaaaaa', 'requires_payment_method'));
select test.eq('found by id, key and checkout token', (select count(*)::int from (values (app.helcim_intent_find('id', 'hc_aaaaaaaaaaaaaaaaaaaaaaaa')), (app.helcim_intent_find('key', 'k:hc_aaaaaaaaaaaaaaaaaaaaaaaa')),
  (app.helcim_intent_find('checkout', 'ct_hc_aaaaaaaaaaaaaaaaaaaaaaaa'))) v(r) where r is not null), 3);
select test.eq('an open session is listed for its customer and amount', jsonb_array_length(app.helcim_intent_open('ZL1', 5000, 0)), 1);
select test.eq('not for another amount', jsonb_array_length(app.helcim_intent_open('ZL1', 4999, 0)), 0);
select app.helcim_intent_put(pg_temp.hrow('hc_aaaaaaaaaaaaaaaaaaaaaaaa', 'requires_capture', '{"transactionId": 25000001}'));
select test.eq('found by its transaction once held', app.helcim_intent_find('transaction', '25000001') ->> 'status', 'requires_capture');
select test.eq('the session secret is dropped once the payment leaves the checkout', app.helcim_intent_find('id', 'hc_aaaaaaaaaaaaaaaaaaaaaaaa') -> 'secretToken', 'null'::jsonb);
select test.eq('no longer open', jsonb_array_length(app.helcim_intent_open('ZL1', 5000, 0)), 0);
select test.throws('a bad id is refused', $$select app.helcim_intent_put(pg_temp.hrow('pi_1', 'succeeded'))$$, 'hc_ id');
select app.helcim_call_put('capture:1', '{"id": "hc_x"}'), app.helcim_call_put('capture:1', '{"id": "other"}');
select test.eq('a call result is kept once', app.helcim_call_get('capture:1') ->> 'id', 'hc_x');
reset role;
