-- 0162: refund and dispute messages of the card processor
select test.suite('card messages');
insert into app.payment (reference, kind, method, status, amount_cents, captured_cents, intent_id) values ('AJ-CM1', 'charge', 'card', 'succeeded', 9000, 9000, 'int_cm1') returning id as pay \gset
select app.refund_event('{"refund_id": "rf_cm1", "status": "succeeded", "amount": 4000, "intent_id": "int_cm1"}') as r1 \gset
select test.eq('a refund made at the processor is in the books', (select refunded_cents from app.payment where id = :'pay'), 4000::bigint);
select app.refund_event('{"refund_id": "rf_cm1", "status": "failed", "amount": 4000, "intent_id": "int_cm1", "failure_reason": "closed account"}');
select app.refund_event('{"refund_id": "rf_cm1", "status": "failed", "amount": 4000, "intent_id": "int_cm1", "failure_reason": "closed account"}');
select test.eq('a refund the bank sends back leaves the books and asks Finance once', (select refunded_cents || ':' || (select count(*) from app.todo where kind = 'refund_returned' and role = 'finance' and done_at is null) from app.payment where id = :'pay'), '4000:1');
select app.refund_event('{"refund_id": "rf_cm2", "status": "pending", "amount": 1000, "intent_id": "int_cm1"}');
select app.refund_event('{"refund_id": "rf_cm2", "status": "failed", "amount": 1000, "intent_id": "int_cm1"}'); select app.refund_event('{"refund_id": "rf_cm2", "status": "failed", "amount": 1000, "intent_id": "int_cm1"}');
select test.eq('a refund on its way that then fails asks Finance once too', (select count(*) from app.todo where kind = 'refund_returned' and title like 'A refund on AJ-CM1 was not paid out%' and done_at is null), 2::bigint);
select app.dispute_event('{"dispute_id": "dp_other", "status": "needs_response", "amount": 100, "intent_id": "int_of_another_site"}');
select test.eq('a dispute of another site is not ours', (select count(*) from app.payment_dispute where dispute_id = 'dp_other') + (select count(*) from app.todo where subject = 'dispute:dp_other'), 0::bigint);
select app.dispute_event('{"dispute_id": "dp_cm1", "status": "needs_response", "amount": 9000, "intent_id": "int_cm1"}');
select app.dispute_event('{"dispute_id": "dp_cm1", "status": "under_review", "amount": 9000, "intent_id": "int_cm1"}');
select test.eq('a dispute of ours marks the payment and asks Finance once', (select disputed || ':' || (select count(*) from app.todo where subject = 'dispute:dp_cm1' and role = 'finance') from app.payment where id = :'pay'), 'true:1');
select app.dispute_event('{"dispute_id": "dp_cm1", "status": "won", "amount": 9000, "intent_id": "int_cm1"}');
select test.eq('a dispute we won frees the payment', (select disputed from app.payment where id = :'pay'), false);
