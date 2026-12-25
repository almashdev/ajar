-- 0135: a gift card is paid once, sent once, used once, and the books never call it revenue.
select test.suite('gift_cards');
select test.mk_staff('GcFin', 'finance') as fin \gset
select test.mk_staff('GcMkt', 'marketing') as mkt \gset
select app.api('account_register', '{"email": "gcb@example.test", "name": "Gia Buys", "password_hash": "x"}') ->> 'id' as b \gset
select app.api('account_register', '{"email": "gcu@example.test", "name": "Gus Uses", "password_hash": "x"}') ->> 'id' as u \gset
create function pg_temp.buy(p_b text, p_amount text, p_tok text, p_on text default '') returns jsonb language sql as $$
  select app.api('gift_card_begin', jsonb_build_object('account_id', p_b, 'amount', p_amount, 'recipient_name', 'Gus', 'recipient_email', 'GCU@example.test', 'message', 'Call me at 416-555-0100', 'send_on', p_on, 'token_sha256', encode(sha256(p_tok::bytea), 'hex'))) $$;
create function pg_temp.pay(x jsonb, p_pi text) returns jsonb language plpgsql as $$ begin
  perform app.payreq_attach((x ->> 'payreq_id')::uuid, p_pi);
  return app.payreq_settle((x ->> 'payreq_id')::uuid, jsonb_build_object('id', p_pi, 'status', 'succeeded', 'amount', (x ->> 'amount_cents')::integer, 'amount_received', (x ->> 'amount_cents')::integer, 'currency', 'cad', 'charge_id', 'ch_' || p_pi)); end $$;
create function pg_temp.lines(p_key text) returns jsonb language sql as $$ select jsonb_object_agg(account_code, n) from (select l.account_code, sum(l.debit_cents - l.credit_cents) n from app.journal j join app.journal_line l on l.journal_id = j.id where j.source_key = p_key group by 1) t $$;
select test.throws('a confirmed email first', format($$select pg_temp.buy('%s', '50', 'gc-0')$$, :'b'), 'Confirm your email');
update app.account set email_verified_at = now() where id in (:'b', :'u');
select test.throws('not below the smallest amount', format($$select pg_temp.buy('%s', '5', 'gc-0')$$, :'b'), 'from');
select test.throws('not above the largest amount', format($$select pg_temp.buy('%s', '5000', 'gc-0')$$, :'b'), 'from');
select pg_temp.buy(:'b', '50', 'gc-1') as g \gset
select code from app.gift_card where buyer_id = :'b' \gset
select test.ok('the message hides contact details and the code is long and random', (select message like '%[hidden]%' and code ~ '^AJAR-.{4}-.{4}-.{4}$' from app.gift_card where buyer_id = :'b'));
select test.throws('an unpaid card is worth nothing', format($$select app.api('gift_card_use', '{"account_id": "%s", "code": "%s"}')$$, :'u', :'code'), 'not found');
select test.eq('and is not sent', jsonb_array_length(app.api('gift_cards_due') -> 'notices'), 0);
select pg_temp.pay(:'g'::jsonb, 'pi_gc_1'); select pg_temp.pay(:'g'::jsonb, 'pi_gc_1') where false;
select app.api('gift_cards_due') as n \gset
select test.ok('once paid the code goes to the person it is for', :'n'::jsonb #>> '{notices,0,to,0}' = 'gcu@example.test' and :'n'::jsonb #>> '{notices,0,data,gift_code}' = :'code', :'n');
select test.eq('and only once', jsonb_array_length(app.api('gift_cards_due') -> 'notices'), 0);
select test.ok('the buyer gets a receipt', exists (select 1 from jsonb_array_elements(app.api('tick_sponsored') -> 'notices') x where x ->> 'code' = 'gift_card_receipt'));
select app.api('ledger_sweep');
select test.ok('the books owe it; none of it is revenue or tax', (select pg_temp.lines('pay:' || u.payment_id) ->> '2350' = '-5000' and pg_temp.lines('pay:' || u.payment_id) -> '4020' is null and pg_temp.lines('pay:' || u.payment_id) -> '2100' is null from app.purchase u where u.account_id = :'b'));
select test.eq('the code works in any case, with or without dashes', (app.api('gift_card_use', jsonb_build_object('account_id', :'u', 'code', lower(replace(:'code', '-', ' ')))) ->> 'balance_cents')::integer, 5000);
select test.throws('never twice', format($$select app.api('gift_card_use', '{"account_id": "%s", "code": "%s"}')$$, :'u', :'code'), 'already');
select test.throws('nor by someone else', format($$select app.api('gift_card_use', '{"account_id": "%s", "code": "%s"}')$$, :'b', :'code'), 'already used');
select test.eq('the wallet got it once', app.wallet_balance(:'u'), 5000::bigint);
select app.api('ledger_sweep');
select test.ok('using it moves the debt to the wallet', (select pg_temp.lines('wallet:' || wallet_entry_id) = '{"2350": 5000, "2300": -5000}'::jsonb from app.gift_card where code = :'code'));
-- later days, voiding, disputes
select pg_temp.buy(:'b', '100', 'gc-2', (current_date + 10)::text) as g2 \gset
select pg_temp.pay(:'g2'::jsonb, 'pi_gc_2');
select test.eq('a card for a later day waits', jsonb_array_length(app.api('gift_cards_due') -> 'notices'), 0);
select id as g2id, code as code2 from app.gift_card where amount_cents = 10000 and buyer_id = :'b' \gset
select test.throws('Marketing cannot cancel a card', format($$select app.door(%L, 'aal2', 'staff_do', 'gift_card_void', '{"id": "%s", "reason": "test"}')$$, :'mkt', :'g2id'), 'role');
select test.ok('staff see the last four only', app.door(:'fin', 'aal2', 'staff_read', 'gift_cards')::text not like '%' || :'code2' || '%');
update app.payment set disputed = true where intent_id = 'pi_gc_2';
select test.throws('a disputed payment is not turned into credit', format($$select app.api('gift_card_use', '{"account_id": "%s", "code": "%s"}')$$, :'u', :'code2'), 'cannot be used');
select app.door(:'fin', 'aal2', 'staff_do', 'gift_card_void', jsonb_build_object('id', :'g2id', 'reason', 'Bought by mistake'));
select test.throws('a cancelled card is worth nothing', format($$select app.api('gift_card_use', '{"account_id": "%s", "code": "%s"}')$$, :'u', :'code2'), 'not valid');
select test.ok('Finance has a to-do to give the money back', exists (select 1 from app.todo where subject = 'gift-void:' || :'g2id' and role = 'finance'));
select test.throws('a used card cannot be cancelled', format($$select app.door(%L, 'aal2', 'staff_do', 'gift_card_void', jsonb_build_object('id', (select id from app.gift_card where code = '%s'), 'reason', 'test'))$$, :'fin', :'code'), 'nobody has used');
-- by e-Transfer: the same card, the same path
select pg_temp.buy(:'b', '30', 'gc-3') as g3 \gset
select app.manual_payment_limit_set(id, 'finance', 500000) from app.staff where owner limit 1;
select app.door(:'fin', 'aal2', 'staff_do', 'etransfer_record', jsonb_build_object('reference', :'g3'::jsonb ->> 'reference', 'amount', '30', 'bank_ref', 'GCBANK1'));
select test.eq('an e-Transfer pays for a card too', (select status from app.gift_card where amount_cents = 3000 and buyer_id = :'b'), 'active');
