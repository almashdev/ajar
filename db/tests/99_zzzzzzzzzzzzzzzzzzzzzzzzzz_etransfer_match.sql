-- 0273 (REQ-150): a bank email finds what it pays, Finance puts a payment right, and no lister is paid on money that was taken back.
select test.suite('e-Transfer match');
-- the settings the other tests find are put back at the end
create temp table et_settings as select key, value from app.setting where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required', 'skip_closed_days', 'wallet_on', 'extensions_on', 'payout_min_cents', 'payout_min_days', 'request_max_days', 'price_drop_max_pct', 'cancel_late_refund_percent');
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required', 'skip_closed_days');
update app.setting set value = 'true' where key in ('wallet_on', 'extensions_on');
update app.setting set value = '0' where key in ('payout_min_cents', 'payout_min_days');
update app.setting set value = '90' where key = 'request_max_days';
select app.api('account_register', '{"email": "etlister@example.test", "name": "Lena Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "etrenter@example.test", "name": "Remy Nordal", "password_hash": "x"}') ->> 'id' as r \gset
select app.api('account_register', '{"email": "ettwo@example.test", "name": "Tova Quill", "password_hash": "x"}') ->> 'id' as z \gset
select app.api('account_register', '{"email": "etcart@example.test", "name": "Ulla Brandt", "password_hash": "x"}') ->> 'id' as u \gset
select app.api('account_register', '{"email": "etgong@example.test", "name": "Yara Holm", "password_hash": "x"}') ->> 'id' as y \gset
update app.account set email_verified_at = now() where id in (:'l', :'r', :'z', :'u', :'y');
select test.mk_staff('EtFin', 'finance') as fin \gset
select test.mk_staff('EtOwn', 'admin', true) as own \gset
select test.mk_staff('EtSup', 'support') as sup \gset
create function pg_temp.d(n integer) returns date language sql as $$ select app.toronto_today() + n $$;
create function pg_temp.rental(l uuid, r uuid, p_title text, p_day integer) returns uuid language plpgsql as $$
declare v uuid; q uuid; s text; begin
  update app.listing set status = 'archived' where account_id = l;
  v := (app.api('listing_start', jsonb_build_object('account_id', l)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', l, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', '50', 'description', 'Clean, complete and ready to use for a gig or a week of practice.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/et/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  s := app.api('listing_submit', jsonb_build_object('account_id', l, 'id', v)) ->> 'slug';
  update app.listing set instant_book = false where id = v;
  q := (app.api('request_create', jsonb_build_object('slug', s, 'account_id', r, 'start', pg_temp.d(p_day), 'end', pg_temp.d(p_day + 1))) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', l, 'id', q, 'action', 'accept')); return q; end $$;
create function pg_temp.q(p uuid) returns app.rent_request language sql as $$ select q from app.rent_request q where id = p $$;
create function pg_temp.h(k text) returns text language sql as $$ select encode(sha256(convert_to(k, 'UTF8')), 'hex') $$;
-- an email from the bank, proven unless p says otherwise
create function pg_temp.mail(p_cents bigint, p_from text, p_memo text, p_bank text, p jsonb default '{}') returns text language sql as $$
  select app.bank_receipt_take(jsonb_build_object('ref', 'et-' || p_bank || '@bank.example.test', 'amount_cents', p_cents, 'sender_name', p_from, 'memo', p_memo, 'bank_reference', p_bank, 'sent_at', now(), 'verified', true, 'deposited', true) || p) $$;
create function pg_temp.got(p_bank text) returns app.bank_receipt language sql as $$ select b from app.bank_receipt b where bank_reference = p_bank $$;
create function pg_temp.settle(s uuid, p_bank text, x jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'bank_receipt_settle', jsonb_build_object('id', (pg_temp.got(p_bank)).id) || x) $$;
create function pg_temp.fix(s uuid, p_ref text, x jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'payment_fix', jsonb_build_object('payment_id', (select id from app.payment where reference = p_ref and kind = 'manual' and status = 'succeeded' order by created_at desc limit 1)) || x) $$;
create function pg_temp.rec(s uuid, p_ref text, p_cents bigint, p_bank text, x jsonb default '{"anyway": "on"}') returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'etransfer_record', jsonb_build_object('reference', p_ref, 'amount', app.dollars(p_cents), 'bank_ref', p_bank) || x) $$;
create function pg_temp.owed(r uuid, k text) returns bigint language sql as $$ select coalesce(sum((e ->> 'cents')::bigint), 0)::bigint from jsonb_array_elements(app.api('owed', jsonb_build_object('account_id', r))) e where e ->> 'reference' = k $$;

-- ---------- 1. it waits for a person while the switch is off
select test.ok('it ships off', not (select by_itself from app.bank_receipt_setting));
select pg_temp.rental(:'l', :'r', 'Drum machine', 20) as a \gset
select number as an, total_cents as at from app.rent_request where id = :'a' \gset
select test.eq('a proven email with the right number waits', pg_temp.mail(:at, 'REMY NORDAL', 'for ' || :'an', 'ETBANK001'), 'new');
select test.ok('nothing was recorded, and the page names the rental and the reason', (pg_temp.q(:'a')).status = 'accepted' and (select e ->> 'item' = :'an' and e ->> 'why' like '%Recording by itself is off%' from jsonb_array_elements(app.door(:'fin', 'aal2', 'staff_read', 'bank_receipts') -> 'waiting') e where e ->> 'bank_reference' = 'ETBANK001'));
select test.throws('Support does not see the bank', format($$select app.door(%L, 'aal2', 'staff_read', 'bank_receipts')$$, :'sup'), 'role');
update app.bank_receipt set received_at = now() - interval '30 minutes' where bank_reference = 'ETBANK001';
select app.bank_receipt_tick(); select app.bank_receipt_tick();
select test.eq('Finance gets one To do', (select count(*) from app.todo where subject = 'bank_receipt:' || (pg_temp.got('ETBANK001')).id and role = 'finance' and url = '/staff/money'), 1::bigint);
select test.throws('typing the same money is refused while its email waits', format($$select pg_temp.rec(%L, %L, %s, 'TYPED001', '{}')$$, :'fin', :'an', :at), 'waits on Money, under e-Transfers from the bank');
select test.throws('nobody is told it did not work while its email waits', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_declined', jsonb_build_object('reference', %L, 'reason', 'It was sent back.'))$$, :'fin', :'an'), 'does not pay twice');
select test.throws('another amount on it is refused', format($$select pg_temp.settle(%L, 'ETBANK001', '{"do": "record", "item": "AJ-1"}')$$, :'fin'), 'still owed');
select pg_temp.settle(:'fin', 'ETBANK001', jsonb_build_object('do', 'record', 'item', :'an'));
select test.ok('a person records it: booked, with the bank reference', (pg_temp.q(:'a')).status = 'confirmed' and (select y.method = 'etransfer' and y.bank_ref = 'ETBANK001' and y.recorded_by = :'fin' and y.amount_cents = :at from app.payment y where y.id = (pg_temp.q(:'a')).payment_id)
  and (pg_temp.got('ETBANK001')).payment_ref = (pg_temp.q(:'a')).payment_id::text and not exists (select 1 from app.todo where subject = 'bank_receipt:' || (pg_temp.got('ETBANK001')).id and done_at is null));
select test.eq('the same email again changes nothing', pg_temp.mail(:at, 'REMY NORDAL', 'for ' || :'an', 'ETBANK001', '{"ref": "other@bank.example.test"}'), 'repeat');
select app.api('tick_money') -> 'notices' as n1 \gset
select test.ok('the receipt says how the money came in', exists (select 1 from jsonb_array_elements(:'n1'::jsonb) n where n ->> 'code' = 'renter_payment_receipt' and n #>> '{data,id}' = :'a' and n #>> '{data,how}' = 'Interac e-Transfer'));

-- ---------- 2. by itself
select test.throws('Finance does not turn it on', format($$select app.door(%L, 'aal2', 'staff_do', 'bank_receipt_switch', '{"on": "on"}')$$, :'fin'), 'Only an owner');
select app.door(:'own', 'aal2', 'staff_do', 'bank_receipt_switch', '{"on": "on"}');
select pg_temp.rental(:'l', :'r', 'Loop station', 24) as b \gset
select number as bn, total_cents as bt from app.rent_request where id = :'b' \gset
select test.eq('not proven: never', pg_temp.mail(:bt, 'REMY NORDAL', :'bn', 'ETFAKE001', '{"verified": false, "sender_check": "not signed"}'), 'new');
select test.eq('not deposited yet: no', pg_temp.mail(:bt, 'REMY NORDAL', :'bn', 'ETBANK002', '{"deposited": false}'), 'new');
select test.eq('less than is owed: no', pg_temp.mail(:bt - 1000, 'REMY NORDAL', :'bn', 'ETBANK003'), 'new');
select test.ok('and it says why', (pg_temp.got('ETBANK003')).note like '%waiting for exactly%' and (pg_temp.q(:'b')).status = 'accepted');
select pg_temp.settle(:'fin', 'ETBANK003', '{"do": "ignore", "note": "Given back."}');
select pg_temp.settle(:'fin', 'ETFAKE001', '{"do": "ignore", "note": "Not from the bank."}');
select test.eq('deposited now: recorded by itself', pg_temp.mail(:bt, 'REMY NORDAL', :'bn', 'ETBANK002', '{"ref": "et-2b@bank.example.test"}'), 'recorded');
select test.ok('no person is on it, and the log says so', (pg_temp.q(:'b')).status = 'confirmed' and (select y.recorded_by is null and y.bank_ref = 'ETBANK002' from app.payment y where y.id = (pg_temp.q(:'b')).payment_id) and exists (select 1 from app.audit_log where action = 'bank_receipt.by_itself' and actor = 'system' and detail ->> 'item' = :'bn'));
select test.throws('without a bank email nobody records without a name', format($$select app.manual_payment_record(null, jsonb_build_object('reference', %L, 'party_id', %L, 'method', 'etransfer', 'amount_cents', 100, 'bank_ref', 'ETNONE01'))$$, :'bn', :'r'), 'You do not have access');
-- two open amounts of one person
select pg_temp.rental(:'l', :'z', 'Keyboard stand', 28) as c1 \gset
select pg_temp.rental(:'l', :'z', 'Microphone pair', 32) as c2 \gset
select number as c1n, total_cents as ct from app.rent_request where id = :'c1' \gset
select number as c2n from app.rent_request where id = :'c2' \gset
select test.eq('two open rentals with the same amount and no number: a person decides', pg_temp.mail(:ct, 'TOVA QUILL', 'thank you', 'ETBANK004'), 'new');
select test.ok('it says so', (pg_temp.got('ETBANK004')).note like '%more than one open amount%');
select pg_temp.settle(:'fin', 'ETBANK004', jsonb_build_object('do', 'record', 'item', :'c1n'));
select test.ok('the payer is known', (pg_temp.got('ETBANK004')).payer_of = app._bank_name('Tova Quill'));

-- ---------- 3. it did not work
select app.api('pay_begin', jsonb_build_object('account_id', :'z', 'id', :'c2', 'token_sha256', pg_temp.h('et1')));
select app.api('etransfer_sent', jsonb_build_object('token_sha256', pg_temp.h('et1')));
select test.throws('the customer reads the reason, so there is one', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_declined', jsonb_build_object('reference', %L, 'reason', 'no'))$$, :'fin', :'c2n'), 'Say what went wrong');
select test.throws('no outside address in it', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_declined', jsonb_build_object('reference', %L, 'reason', 'Write to me at home@example.test'))$$, :'fin', :'c2n'), 'Leave out the address');
select test.throws('nothing open, nothing to send again', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_declined', jsonb_build_object('reference', %L, 'reason', 'It was sent back.'))$$, :'fin', :'c1n'), 'Nothing is open');
select app.door(:'fin', 'aal2', 'staff_do', 'etransfer_declined', jsonb_build_object('reference', :'c2n', 'reason', 'The answer to the security question was wrong.')) -> 'notices' -> 0 as no \gset
select test.ok('they are told once, with what is open and the page', :'no'::jsonb ->> 'code' = 'renter_etransfer_declined' and :'no'::jsonb #>> '{to,0}' = 'ettwo@example.test' and (:'no'::jsonb #>> '{data,amount_cents}')::bigint = :ct and :'no'::jsonb #>> '{data,path}' = '/account/requests/' || :'c2' || '#pay');
select test.ok('the note that it is on its way is gone, and the link still works', not app.transfer_reported(array[:'c2n']) and (select status = 'open' and declined_why is not null from app.payment_request where token_sha256 = pg_temp.h('et1')) and not exists (select 1 from app.todo where subject = 'etransfer:' || :'c2n' and done_at is null));
select test.throws('not twice in ten minutes', format($$select app.door(%L, 'aal2', 'staff_do', 'etransfer_declined', jsonb_build_object('reference', %L, 'reason', 'It was sent back.'))$$, :'fin', :'c2n'), 'Wait ten minutes');

-- ---------- 4. moved to the right rental
select test.throws('Support puts no payment right', format($$select pg_temp.fix(%L, %L, '{"do": "back", "reason": "Wrong one."}')$$, :'sup', :'c1n'), 'role');
select test.throws('a reason is needed', format($$select pg_temp.fix(%L, %L, '{"do": "back"}')$$, :'fin', :'c1n'), 'Say why');
select test.throws('not to a record with nothing open', format($$select pg_temp.fix(%L, %L, jsonb_build_object('do', 'move', 'to', %L, 'reason', 'Wrong one.'))$$, :'fin', :'c1n', :'an'), 'Nothing is open');
select payment_id as p1 from app.rent_request where id = :'c1' \gset
select pg_temp.fix(:'fin', :'c1n', jsonb_build_object('do', 'move', 'to', :'c2n', 'reason', 'It was for the microphones.')) as mv \gset
select test.ok('the other rental is booked with the same bank reference', (pg_temp.q(:'c2')).status = 'confirmed' and (select bank_ref = 'ETBANK004' and note like 'Moved from %' from app.payment where id = (pg_temp.q(:'c2')).payment_id));
select test.ok('the bank email and its payer moved too', (pg_temp.got('ETBANK004')).payment_ref = (pg_temp.q(:'c2')).payment_id::text and (pg_temp.got('ETBANK004')).item = :'c2n');
select test.ok('the first payment is kept, taken back, with the reason', (select status = 'canceled' and bank_ref is null and note like 'Taken back: It was for the microphones.%' from app.payment where id = :'p1') and (select moved_to = :'c2n' from app.payment_back where payment_id = :'p1'));
select test.ok('the first rental stays booked and owes again: page, bank match, list for Finance', (pg_temp.q(:'c1')).status = 'confirmed' and pg_temp.owed(:'z', :'c1n') = :ct and (select owed_cents = :ct from app._bank_owed() where item = :'c1n') and (select cents = :ct from app.balances_owed() where request_id = :'c1'));
select test.ok('the customer is told what is open', :'mv'::jsonb #>> '{notices,0,code}' = 'renter_payment_corrected' and (:'mv'::jsonb #>> '{notices,0,data,owed_cents}')::bigint = :ct and :'mv'::jsonb #>> '{notices,0,data,path}' = '/account/requests/' || :'c1' || '#owed');
select test.ok('it is not good to go', (select not (e ->> 'done')::boolean from jsonb_array_elements(app.rental_ready(pg_temp.q(:'c1'))) e where e ->> 'key' = 'pay'));
select test.throws('its price does not change meanwhile', format($$select app.door(%L, 'aal2', 'ops_do', 'request_change', jsonb_build_object('id', %L, 'price', '120'))$$, :'sup', :'c1'), 'taken back');
-- reminders count from now
select app.notice_rounds((app.toronto_today() + time '11:00') at time zone 'America/Toronto');
select test.ok('no reminder goes out on the first day', (select n from app.rental_chase where request_id = :'c1' and what = 'balance') = 0);
-- paid again by card, on its own link
select app.api('owed_begin', jsonb_build_object('account_id', :'z', 'reference', :'c1n', 'token_sha256', pg_temp.h('et2'))) as ob \gset
select test.ok('the pay page shows what is open', (:'ob'::jsonb ->> 'amount_cents')::bigint = :ct and app.api('owed_view', jsonb_build_object('token_sha256', pg_temp.h('et2'))) ->> 'kind' = 'owed' and app.api('pay_view', jsonb_build_object('token_sha256', pg_temp.h('et2'))) is null);
select test.throws('nobody else pays it', format($$select app.api('owed_begin', jsonb_build_object('account_id', %L, 'reference', %L, 'token_sha256', pg_temp.h('etx')))$$, :'r', :'c1n'), 'not found');
select app.payreq_attach((:'ob'::jsonb ->> 'payreq_id')::uuid, 'pi_et2');
select app.payreq_settle((:'ob'::jsonb ->> 'payreq_id')::uuid, jsonb_build_object('id', 'pi_et2', 'status', 'succeeded', 'amount', :ct, 'amount_received', :ct, 'currency', 'cad', 'charge_id', 'ch_et2', 'card', '{"brand": "visa", "last4": "4242"}'::jsonb));
select test.ok('paid again: nothing is open, the card payment is on the rental, no refund starts', pg_temp.owed(:'z', :'c1n') = 0 and (select y.kind = 'charge' from app.payment y where y.id = (pg_temp.q(:'c1')).payment_id) and not exists (select 1 from app.refund_ask where request_id = :'c1') and (select settled_payment is not null from app.payment_back where payment_id = :'p1'));
select app.api('tick_money') -> 'notices' as n2 \gset
select test.ok('one receipt, for what was paid again', (select count(*) from jsonb_array_elements(:'n2'::jsonb) n where n #>> '{data,id}' = :'c1') = 1 and exists (select 1 from jsonb_array_elements(:'n2'::jsonb) n where n ->> 'code' = 'renter_balance_paid' and n #>> '{data,reference}' = :'c1n' and n #>> '{data,how}' like 'visa ending 4242'));
select test.throws('a card payment is refunded, not taken back', format($$select app.door(%L, 'aal2', 'staff_do', 'payment_fix', jsonb_build_object('payment_id', %L, 'do', 'back', 'reason', 'Wrong one.'))$$, :'fin', (pg_temp.q(:'c1')).payment_id), 'A card payment is refunded');

-- ---------- 5. the lister is never paid on money that was taken back
update app.rent_request set status = 'closed', closed_at = now(), start_date = pg_temp.d(-4), end_date = pg_temp.d(-3) where id in (:'a', :'b');
select pg_temp.fix(:'fin', :'an', '{"do": "back", "reason": "The bank took it back."}') as tb \gset
select test.ok('no payout yet: the rental is not in what the lister can take', (app.lister_balance(:'l') ->> 'available_cents')::bigint = (pg_temp.q(:'b')).lister_earnings_cents and (select e ->> 'state' = 'pending' from jsonb_array_elements(app.lister_balance(:'l') -> 'rows') e where e ->> 'id' = :'a'));
select app.lister_withdraw(:'l');
select test.ok('only the other rental is paid out', (pg_temp.q(:'a')).payout_id is null and (pg_temp.q(:'b')).payout_id is not null);
select test.throws('no payout is made for it', format($$select app.payout_queue(jsonb_build_object('party_id', %L, 'reference', %L, 'source_payment', (select payment_id from app.payment_back where reference = %L), 'amount_cents', 100))$$, :'l', :'an', :'an'), 'was taken back');
select test.ok('the bank email waits again, for a person', (pg_temp.got('ETBANK001')).status = 'new' and app._bank_missing(pg_temp.got('ETBANK001')) = 'A person decides this one.' and exists (select 1 from app.todo where subject = 'bank_receipt:' || (pg_temp.got('ETBANK001')).id and done_at is null));
-- a payout that waits is held
select pg_temp.fix(:'fin', :'bn', '{"do": "back", "reason": "The bank took it back."}') as tb2 \gset
select (pg_temp.q(:'b')).payout_id as po \gset
select test.ok('the payout is on hold and Finance knows', (select status = 'held' and hold_reason like '%taken back%' from app.payout where id = :'po') and :'tb2'::jsonb -> 'held' ? :'bn' and exists (select 1 from app.todo where subject = 'payment-back:' || :'bn' and role = 'finance' and done_at is null));
select test.throws('nobody lifts the hold while the money is missing', format($$select app.door(%L, 'aal2', 'staff_do', 'payout_hold', jsonb_build_object('id', %L, 'hold', 'false'))$$, :'fin', :'po'), 'Record the money first');
select test.throws('not an Admin either', format($$select app.door(%L, 'aal2', 'admin_do', 'payout_release', jsonb_build_object('id', %L))$$, :'own', :'po'), 'Record the money first');
select pg_temp.settle(:'fin', 'ETBANK002', jsonb_build_object('do', 'record', 'item', :'bn'));
select test.ok('recorded again: the payout stands on the new payment, still on hold, and Finance is asked to lift it', (select o.status = 'held' and o.source_payment = (pg_temp.q(:'b')).payment_id from app.payout o where id = :'po') and exists (select 1 from app.todo where title like :'bn' || ' is paid again: lift the hold%' and done_at is null) and not exists (select 1 from app.todo where subject = 'payment-back:' || :'bn' and done_at is null));
select app.door(:'fin', 'aal2', 'staff_do', 'payout_hold', jsonb_build_object('id', :'po', 'hold', 'false'));
select test.eq('now it goes on', (select status from app.payout where id = :'po'), 'pending');
-- already sent: a person is told
update app.payout set status = 'sent', transfer_id = 'manual:et', sent_at = now() where id = :'po';
select pg_temp.fix(:'fin', :'bn', '{"do": "back", "reason": "It was for someone else."}') as tb3 \gset
select test.ok('the lister has the money already: a To do for Finance, the payout stays as it is', :'tb3'::jsonb -> 'sent' ? :'bn' and (select status from app.payout where id = :'po') = 'sent' and exists (select 1 from app.todo where subject like 'payout-sent:%' and title like '%' || :'bn' || '%' and done_at is null));
-- let go of it
select test.throws('closing it needs a reason', format($$select app.door(%L, 'aal2', 'staff_do', 'payment_fix', jsonb_build_object('do', 'close', 'back_id', (select id from app.payment_back where reference = %L and settled_at is null)))$$, :'fin', :'bn'), 'Say why');
select app.door(:'fin', 'aal2', 'staff_do', 'payment_fix', jsonb_build_object('do', 'close', 'back_id', (select id from app.payment_back where reference = :'bn' and settled_at is null), 'reason', 'We let it go.'));
select test.ok('nobody asks for it any more', pg_temp.owed(:'r', :'bn') = 0 and not exists (select 1 from app.balances_owed() where request_id = :'b'));

-- ---------- 6. wallet credit is spent once
select app.wallet_add(:'r', 1000, 'gift', 'Test credit', null);
select pg_temp.rental(:'l', :'r', 'Tape echo', 36) as w \gset
select number as wn, total_cents as wt from app.rent_request where id = :'w' \gset
select app.api('pay_begin', jsonb_build_object('account_id', :'r', 'id', :'w', 'token_sha256', pg_temp.h('et6'), 'use_wallet', 'true'));
select pg_temp.rec(:'fin', :'wn', :wt - 1000, 'ETHAND06');
select pg_temp.fix(:'fin', :'wn', '{"do": "back", "reason": "Typed on the wrong day."}');
select test.eq('only the e-Transfer part is open again', pg_temp.owed(:'r', :'wn'), (:wt - 1000)::bigint);
select pg_temp.rec(:'fin', :'wn', :wt - 1000, 'ETHAND07', '{"anyway": "on"}');
select test.ok('recorded again: the credit stays spent once', (pg_temp.q(:'w')).wallet_cents = 1000 and app.wallet_balance(:'r') = 0 and pg_temp.owed(:'r', :'wn') = 0);
select pg_temp.fix(:'fin', :'wn', '{"do": "ref", "bank_ref": "ETHAND08", "reason": "A typing mistake."}');
select test.eq('a wrong bank reference is put right', (select bank_ref from app.payment where id = (pg_temp.q(:'w')).payment_id), 'ETHAND08');
select test.throws('not to one that is used', format($$select pg_temp.fix(%L, %L, '{"do": "ref", "bank_ref": "ETBANK004", "reason": "A typing mistake."}')$$, :'fin', :'wn'), 'already recorded');

-- the same money that the bank email recorded a moment ago
select pg_temp.rental(:'l', :'r', 'Tape loop', 64) as t2 \gset
select test.throws('the amount of a recorded bank email is not typed again without the tick', format($$select pg_temp.rec(%L, %L, %s, 'TYPED002', '{}')$$, :'fin', (pg_temp.q(:'t2')).number, (pg_temp.q(:'t2')).total_cents), 'Record it anyway');

-- ---------- 7. the other things an e-Transfer pays
-- a changed price
update app.setting set value = '100' where key = 'price_drop_max_pct';
select app.door(:'sup', 'aal2', 'ops_do', 'request_change', jsonb_build_object('id', :'w', 'price', '160'));
select number as dn from app.rental_change where request_id = :'w' order by created_at desc limit 1 \gset
select app.owed_cents(:'dn') as dc \gset
select pg_temp.rec(:'fin', :'dn', :dc, 'ETHAND09');
select change_open as co from app.rent_request where id = :'w' \gset
select pg_temp.fix(:'fin', :'dn', '{"do": "back", "reason": "It never came."}');
select test.ok('a balance after a change is open again, by its own rules', app.owed_cents(:'dn') = :dc and pg_temp.owed(:'r', :'dn') = :dc and app.parts_total((pg_temp.q(:'w')).change_open) = :dc);
select pg_temp.rec(:'fin', :'dn', :dc, 'ETHAND10');
select test.ok('and settles like the first time', app.owed_cents(:'dn') = 0 and (pg_temp.q(:'w')).change_open = :'co'::jsonb and not app.back_open(:'wn'));
-- a charge after the rental
insert into app.claim (request_id, kind, amount_cents, description, status, approved_cents, decided_at) values (:'w', 'damage', 4000, 'The case is cracked.', 'approved', 4000, now()) returning id as k, number as kn \gset
insert into app.todo (title, priority, source, kind, role, url, subject) values ('Collect it', 1, 'claim', 'claim_capture', 'finance', '/staff/claims/' || :'k', 'claim-capture:' || :'k');
select (pg_temp.q(:'w')).lister_earnings_cents as e0 \gset
select pg_temp.rec(:'fin', :'kn', 4000, 'ETHAND11');
select test.eq('the lister earns the charge', (pg_temp.q(:'w')).lister_earnings_cents, :e0 + 4000);
select pg_temp.fix(:'fin', :'kn', '{"do": "back", "reason": "It never came."}');
select test.ok('taken back: it is open again and not in the earnings', (pg_temp.q(:'w')).lister_earnings_cents = :e0 and app.owed_cents(:'kn') = 4000 and (select collected_cents from app.claim where id = :'k') = 0);
select pg_temp.rec(:'fin', :'kn', 4000, 'ETHAND12');
select test.ok('paid again: in the earnings once', (pg_temp.q(:'w')).lister_earnings_cents = :e0 + 4000 and app.owed_cents(:'kn') = 0);
-- a charge inside a payout that waits is not paid to the lister twice
update app.rent_request set status = 'closed', closed_at = now() where id = :'w';
select app.lister_withdraw(:'l');
select test.eq('the payout holds the charge', (select amount_cents from app.payout where reference = :'wn'), (:e0 + 4000)::bigint);
select pg_temp.fix(:'fin', :'kn', '{"do": "back", "reason": "It bounced."}');
select test.eq('it waits', (select status from app.payout where reference = :'wn'), 'held');
select pg_temp.rec(:'fin', :'kn', 4000, 'ETHAND13');
select test.ok('paid again: no second payment for the lister is asked for', not exists (select 1 from app.todo where subject = 'claim-payout:' || :'k' and done_at is null));
-- more days
select pg_temp.rental(:'l', :'z', 'Road case', 2) as x \gset
select number as xn, total_cents as xt from app.rent_request where id = :'x' \gset
select pg_temp.rec(:'fin', :'xn', :xt, 'ETHAND14');
select app.api('extension_ask', jsonb_build_object('account_id', :'z', 'id', :'x', 'end', pg_temp.d(5), 'cards', 'false')) #>> '{extension,id}' as ex \gset
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', :'ex', 'accept', true));
select number as en, total_cents as ec from app.rental_extension where id = :'ex' \gset
select pg_temp.rec(:'fin', :'en', :ec, 'ETHAND15');
select (pg_temp.q(:'x')).end_date as xe, (pg_temp.q(:'x')).total_cents as xt2 \gset
select pg_temp.fix(:'fin', :'en', '{"do": "back", "reason": "It never came."}');
select test.ok('the days stay, their price is open', pg_temp.owed(:'z', :'en') = :ec and (pg_temp.q(:'x')).end_date = :'xe'::date and app.back_open(:'xn'));
select pg_temp.rec(:'fin', :'en', :ec, 'ETHAND16');
select test.ok('paid again: the days are not added twice', (pg_temp.q(:'x')).total_cents = :xt2 and (pg_temp.q(:'x')).end_date = :'xe'::date and pg_temp.owed(:'z', :'en') = 0 and not exists (select 1 from app.todo where subject = 'paid_for_nothing:' || (select payment_id from app.rental_extension where id = :'ex')));
-- a monthly payment
insert into app.instalment (rent_request_id, seq, due_on, amount_cents, status, tries, shown) values (:'x', 2, pg_temp.d(-2), 7000, 'failed', 3, true) returning id as i, number as in \gset
insert into app.todo (title, priority, source, kind, role, url, subject) values ('Declined', 1, 'request', 'instalment_failed', 'finance', '/staff', 'instalment:' || :'i');
select pg_temp.rec(:'fin', :'in', 7000, 'ETHAND17');
select pg_temp.fix(:'fin', :'in', '{"do": "back", "reason": "It never came."}');
select test.ok('a month is open again and no card is charged for it', app.owed_cents(:'in') = 7000 and pg_temp.owed(:'z', :'in') = 7000 and not app.api('tick_money') -> 'instalments' @> jsonb_build_array(jsonb_build_object('id', :'i')));
select pg_temp.rec(:'fin', :'in', 7000, 'ETHAND18');
select test.eq('and paid', (select status from app.instalment where id = :'i'), 'paid');
-- a cart
select pg_temp.rental(:'l', :'u', 'Mixing desk', 40) as k1 \gset
select pg_temp.rental(:'l', :'u', 'Stage speaker', 44) as k2 \gset
insert into app.cart_checkout (renter_id, total_cents, currency) select :'u', (pg_temp.q(:'k1')).total_cents + (pg_temp.q(:'k2')).total_cents, 'CAD' returning id as cart, number as cn, total_cents as cc \gset
insert into app.cart_line (cart_id, request_id, total_cents) select :'cart', q.id, q.total_cents from app.rent_request q where q.id in (:'k1', :'k2');
insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (pg_temp.h('etc'), :'cn', :'u', 'charge', :cc, 'Cart', now() + interval '1 hour');
select test.eq('a cart is found by its number', pg_temp.mail(:cc, 'ULLA BRANDT', :'cn', 'ETBANK020'), 'recorded');
select pg_temp.fix(:'fin', :'cn', '{"do": "back", "reason": "The bank took it back."}');
select test.ok('both rentals wait on one open amount', pg_temp.owed(:'u', :'cn') = :cc and app.back_open((pg_temp.q(:'k1')).number) and app.back_open((pg_temp.q(:'k2')).number) and (select count(*) from app.balances_owed() where rows::text like '%' || :'cn' || '%') = 1);
select pg_temp.settle(:'fin', 'ETBANK020', jsonb_build_object('do', 'record', 'item', :'cn'));
select test.ok('and are paid again together', (pg_temp.q(:'k1')).payment_id = (pg_temp.q(:'k2')).payment_id and (pg_temp.q(:'k1')).payment_id is not null and pg_temp.owed(:'u', :'cn') = 0);
-- an order
insert into app.sale_order (listing_id, buyer_id, lister_id, title, qty, unit_cents, subtotal_cents, total_cents, lister_earnings_cents, currency) select listing_id, :'u', :'l', 'Used speaker', 1, 9000, 9000, 9000, 8000, 'CAD' from app.rent_request where id = :'k2' returning id as so, number as sn \gset
update app.listing set sale_qty = 3 where id = (pg_temp.q(:'k2')).listing_id;
insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (pg_temp.h('ets'), :'sn', :'u', 'charge', 9000, 'Used speaker', now() + interval '1 hour');
select pg_temp.rec(:'fin', :'sn', 9000, 'ETHAND21');
select pg_temp.fix(:'fin', :'sn', '{"do": "back", "reason": "It never came."}');
select test.ok('an order is open again for the buyer', pg_temp.owed(:'u', :'sn') = 9000 and (select paid_at is null and payment_id is null from app.sale_order where id = :'so'));
select test.throws('and is not handed over', format($$select app.api('sale_act', jsonb_build_object('account_id', %L, 'id', %L, 'what', 'handed'))$$, :'l', :'so'), 'Wait with the handover');
select pg_temp.rec(:'fin', :'sn', 9000, 'ETHAND22');
select test.ok('paid again: the stock went down once', (select payment_id is not null from app.sale_order where id = :'so') and (select sale_qty from app.listing where id = (pg_temp.q(:'k2')).listing_id) = 2);
-- a tip is a gift
insert into app.tip (request_id, renter_id, lister_id, cents, currency) values (:'k1', :'u', :'l', 500, 'CAD') returning number as tn \gset
insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (pg_temp.h('ett'), :'tn', :'u', 'charge', 500, 'Tip', now() + interval '1 hour');
select pg_temp.rec(:'fin', :'tn', 500, 'ETHAND23');
select pg_temp.fix(:'fin', :'tn', '{"do": "back", "reason": "It never came."}');
select test.ok('nobody owes a tip, and the lister does not get it', pg_temp.owed(:'u', :'tn') = 0 and (select status = 'open' from app.tip where number = :'tn'));
select pg_temp.rec(:'fin', :'tn', 500, 'ETHAND24');
select test.eq('it can still be recorded', (select status from app.tip where number = :'tn'), 'paid');
-- a company invoice
insert into app.company (name, billing_email) values ('Quarry Sound', 'etcompany@example.test') returning id as co \gset
insert into app.company_member (company_id, account_id, role) values (:'co', :'y', 'owner');
insert into app.company_invoice (company_id, period_end, currency, total_cents, due_on) values (:'co', pg_temp.d(-10), 'CAD', 33300, pg_temp.d(-1)) returning id as inv, number as vn \gset
select pg_temp.rental(:'l', :'y', 'Stage lights', 48) as cr \gset
update app.rent_request set status = 'confirmed', payment_plan = 'invoice', payment_mode = 'invoice', company_id = :'co', company_invoice_id = :'inv', paid_notice_at = now() where id = :'cr';
select test.eq('an invoice is found by its number', pg_temp.mail(33300, 'QUARRY SOUND', 'invoice ' || :'vn', 'ETBANK030'), 'recorded');
select app.bank_receipt_notices() as bn1 \gset
select test.ok('the company gets its receipt once', (select n #>> '{to,0}' = 'etcompany@example.test' and n #>> '{data,how}' = 'Interac e-Transfer' from jsonb_array_elements(:'bn1'::jsonb) n where n #>> '{data,number}' = :'vn') and app.bank_receipt_notices() = '[]'::jsonb and (pg_temp.q(:'cr')).payment_id is not null);
select pg_temp.fix(:'fin', :'vn', '{"do": "back", "reason": "The bank took it back."}') as vb \gset
select test.ok('the invoice is open, due again from today, and its rentals are not paid', (select status = 'open' and due_on > app.toronto_today() from app.company_invoice where id = :'inv') and (pg_temp.q(:'cr')).payment_id is null and :'vb'::jsonb #>> '{notices,0,to,0}' = 'etcompany@example.test' and (:'vb'::jsonb #>> '{notices,0,data,owed_cents}')::bigint = 33300);
select pg_temp.settle(:'fin', 'ETBANK030', jsonb_build_object('do', 'record', 'item', :'vn'));
select test.ok('recorded again', (select status = 'paid' from app.company_invoice where id = :'inv') and not app.back_open((pg_temp.q(:'cr')).number));

-- ---------- 8. cancelled, refused, and the books
select pg_temp.rental(:'l', :'z', 'Cable drum', 52) as v \gset
select number as vn2, total_cents as vt from app.rent_request where id = :'v' \gset
select pg_temp.rec(:'fin', :'vn2', :vt, 'ETHAND25');
select app.api('ledger_sweep');
select pg_temp.fix(:'fin', :'vn2', '{"do": "back", "reason": "It never came."}');
select test.eq('the books are turned round: the payment leaves nothing behind', (select coalesce(sum(abs(s)), 0) from (select l.account_code, sum(l.debit_cents - l.credit_cents) as s from app.journal j join app.journal_line l on l.journal_id = j.id where j.source_key in (select k || y.id from app.payment y, unnest(array['pay:', 'payback:']) k where y.reference = :'vn2') group by 1) g), 0::numeric);
select app.door(:'sup', 'aal2', 'ops_do', 'rental_cancel', jsonb_build_object('id', :'v', 'reason', 'The renter never paid.')) as vc \gset
select test.ok('cancelled: nothing is owed and nothing is refunded', pg_temp.owed(:'z', :'vn2') = 0 and (:'vc'::jsonb ->> 'refund_cents')::bigint = 0 and not exists (select 1 from app.todo where subject = 'refund_hand:' || :'v'));
select pg_temp.rental(:'l', :'z', 'Bass cabinet', 56) as v3 \gset
select pg_temp.rec(:'fin', (pg_temp.q(:'v3')).number, (pg_temp.q(:'v3')).total_cents, 'ETHAND26', '{"anyway": "on"}');
select app.door(:'sup', 'aal2', 'ops_do', 'rental_cancel', jsonb_build_object('id', :'v3', 'reason', 'The item broke.'));
select test.throws('the money of a cancelled rental is not touched', format($$select pg_temp.fix(%L, %L, '{"do": "back", "reason": "It never came."}')$$, :'fin', (pg_temp.q(:'v3')).number), 'settled with the cancellation');
select test.ok('the staff page lists what can be put right and the history', (select app.door(:'fin', 'aal2', 'staff_read', 'etransfers') as e) ?& array['recorded', 'back'] and jsonb_array_length(app.door(:'fin', 'aal2', 'staff_read', 'etransfers') -> 'back') > 5);
-- ---------- 9. everything that was taken back can end, and the lister's share is decided by a person
select app.api('account_register', '{"email": "etlister2@example.test", "name": "Milo Ferrant", "password_hash": "x"}') ->> 'id' as m \gset
select app.api('account_register', '{"email": "etrenter2@example.test", "name": "Odile Ravn", "password_hash": "x"}') ->> 'id' as o \gset
update app.account set email_verified_at = now() where id in (:'m', :'o');
create function pg_temp.b(p_ref text) returns app.payment_back language sql as $$ select b from app.payment_back b where reference = p_ref order by settled_at is null desc, share = 'ask' desc nulls last, at desc limit 1 $$;
create function pg_temp.letgo(s uuid, p_ref text) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'payment_fix', jsonb_build_object('do', 'close', 'back_id', (pg_temp.b(p_ref)).id, 'reason', 'It will never come.')) $$;
create function pg_temp.share(s uuid, p_ref text, p_pay boolean) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'payment_fix', jsonb_build_object('do', 'share', 'back_id', (pg_temp.b(p_ref)).id, 'pay', p_pay::text)) $$;
create function pg_temp.back(s uuid, p_ref text) returns jsonb language sql as $$ select pg_temp.fix(s, p_ref, '{"do": "back", "reason": "It never came."}') $$;
create function pg_temp.po(p_ref text) returns app.payout language sql as $$ select o from app.payout o where reference = p_ref $$;
-- a rental that is paid, and closed when p_close says so
create function pg_temp.paid(s uuid, l uuid, r uuid, p_title text, p_day integer, p_bank text, p_close boolean default true) returns uuid language plpgsql as $$
declare v uuid := pg_temp.rental(l, r, p_title, p_day); begin
  perform pg_temp.rec(s, (pg_temp.q(v)).number, (pg_temp.q(v)).total_cents, p_bank);
  if p_close then update app.rent_request set status = 'closed', closed_at = now(), start_date = pg_temp.d(-4), end_date = pg_temp.d(-3) where id = v; end if;
  return v; end $$;
create function pg_temp.charge(p_request uuid, p_cents integer) returns text language plpgsql as $$
declare c app.claim; begin
  insert into app.claim (request_id, kind, amount_cents, description, status, approved_cents, decided_at) values (p_request, 'damage', p_cents, 'The handle is broken off.', 'approved', p_cents, now()) returning * into c;
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Collect it', 1, 'claim', 'claim_capture', 'finance', '/staff/claims/' || c.id, 'claim-capture:' || c.id);
  return c.number; end $$;
create function pg_temp.open_todo(p_subject text) returns boolean language sql as $$ select exists (select 1 from app.todo where subject = p_subject and done_at is null) $$;
-- what the staff page shows for it
create function pg_temp.shown(s uuid, p_ref text) returns jsonb language sql as $$ select e from jsonb_array_elements(app.door(s, 'aal2', 'staff_read', 'etransfers') -> 'back') e where e ->> 'id' = (pg_temp.b(p_ref)).id::text $$;

-- a damage charge that never comes: the lister's other money and the deposit are free again
select pg_temp.paid(:'fin', :'m', :'o', 'Oak ladder', 2, 'ETNINE01') as n1 \gset
select number as n1n, lister_earnings_cents as n1e from app.rent_request where id = :'n1' \gset
select pg_temp.charge(:'n1', 4000) as x1 \gset
select pg_temp.rec(:'fin', :'x1', 4000, 'ETNINE02');
select app.lister_withdraw(:'m');
select pg_temp.back(:'fin', :'x1');
update app.todo set done_at = now() where subject = 'claim-balance:' || (select id from app.claim where number = :'x1');
select test.ok('the page shows the real open amount, also when its To do is closed', (pg_temp.shown(:'fin', :'x1') ->> 'owed_cents')::bigint = 4000 and app.owed_cents(:'x1') = 0);
select test.ok('the deposit says why it waits', exists (select 1 from app.deposit_blockers(:'n1') d where d::text like '%taken back%'));
select pg_temp.letgo(:'fin', :'x1');
select test.ok('a charge is let go: nothing is open and the deposit does not wait for it', (select status = 'withdrawn' from app.claim where number = :'x1') and app.back_left(:'x1') = 0 and not exists (select 1 from app.deposit_blockers(:'n1') d where d::text like '%taken back%'));
select test.ok('the charge is in the payout, so Finance is asked about it', (pg_temp.po(:'n1n')).status = 'held' and pg_temp.open_todo('payment-share:' || (pg_temp.b(:'x1')).id) and (pg_temp.shown(:'fin', :'x1') ->> 'share_cents')::bigint = 4000);
select test.throws('the hold is not lifted before that', format($$select app.door(%L, 'aal2', 'staff_do', 'payout_hold', jsonb_build_object('id', %L, 'hold', 'false'))$$, :'fin', (pg_temp.po(:'n1n')).id), 'Decide on Money');
select test.throws('Support does not decide it', format($$select pg_temp.share(%L, %L, true)$$, :'sup', :'x1'), 'role');
select pg_temp.share(:'fin', :'x1', false);
select test.ok('the lister gets the rental without the charge, and the payout goes on', (pg_temp.po(:'n1n')).amount_cents = :n1e and (pg_temp.po(:'n1n')).status = 'pending' and not pg_temp.open_todo('payment-share:' || (pg_temp.b(:'x1')).id));
select test.throws('once', format($$select pg_temp.share(%L, %L, true)$$, :'fin', :'x1'), 'decided already');
-- a charge that was never in a payout holds nothing
select pg_temp.paid(:'fin', :'m', :'o', 'Pine ladder', 2, 'ETNINE03') as n2 \gset
select pg_temp.charge(:'n2', 4000) as x2 \gset
select pg_temp.rec(:'fin', :'x2', 4000, 'ETNINE04');
select pg_temp.back(:'fin', :'x2');
select app.lister_withdraw(:'m');
select test.eq('the payout of the rental goes out without the charge', (pg_temp.po((pg_temp.q(:'n2')).number)).status, 'pending');
-- a month that never comes
insert into app.instalment (rent_request_id, seq, due_on, amount_cents, status, tries, shown) values (:'n2', 2, pg_temp.d(-2), 3000, 'failed', 3, true) returning id as mi, number as mn \gset
insert into app.todo (title, priority, source, kind, role, url, subject) values ('Declined', 1, 'request', 'instalment_failed', 'finance', '/staff', 'instalment:' || :'mi');
select pg_temp.rec(:'fin', :'mn', 3000, 'ETNINE05');
select pg_temp.back(:'fin', :'mn');
select (pg_temp.po((pg_temp.q(:'n2')).number)).amount_cents as m0 \gset
select pg_temp.letgo(:'fin', :'mn');
select test.ok('a month is let go', (select status = 'cancelled' from app.instalment where id = :'mi') and pg_temp.owed(:'o', :'mn') = 0 and not pg_temp.open_todo('instalment:' || :'mi') and (pg_temp.b(:'mn')).share = 'ask');
select pg_temp.share(:'fin', :'mn', true);
select test.ok('the lister is paid all the same, in full, and the books carry it', (pg_temp.po((pg_temp.q(:'n2')).number)).status = 'pending' and (pg_temp.po((pg_temp.q(:'n2')).number)).amount_cents = :m0 and (select sum(l.debit_cents) filter (where l.account_code = '5020') > 0 and sum(l.credit_cents) filter (where l.account_code = '2000') = sum(l.debit_cents) from app.journal j join app.journal_line l on l.journal_id = j.id where j.source_key = 'lister_cover:' || (pg_temp.b(:'mn')).id));
-- the rest after two price changes: taken back on one number, paid on the next
select pg_temp.paid(:'fin', :'m', :'o', 'Steel trolley', 20, 'ETNINE06', false) as n3 \gset
select app.door(:'sup', 'aal2', 'ops_do', 'request_change', jsonb_build_object('id', :'n3', 'price', '140'));
select number as d1 from app.rental_change where request_id = :'n3' order by created_at desc limit 1 \gset
select pg_temp.rec(:'fin', :'d1', app.owed_cents(:'d1'), 'ETNINE07');
select app.door(:'sup', 'aal2', 'ops_do', 'request_change', jsonb_build_object('id', :'n3', 'price', '160'));
select number as d2 from app.rental_change where request_id = :'n3' order by created_at desc limit 1 \gset
select pg_temp.back(:'fin', :'d1');
select test.ok('both parts are open', app.back_due((pg_temp.q(:'n3')).number) and app.owed_cents(:'d2') > 0);
select pg_temp.rec(:'fin', :'d2', app.owed_cents(:'d2'), 'ETNINE08');
select test.ok('paid on the newer number: the older one is settled too', not app.back_open((pg_temp.q(:'n3')).number) and (pg_temp.b(:'d1')).settled_at is not null and app.parts_total((pg_temp.q(:'n3')).change_open) = 0);
-- and let go
select pg_temp.back(:'fin', :'d2');
select pg_temp.letgo(:'fin', :'d2');
select test.ok('the rest after a changed price is let go', app.change_due_cents(pg_temp.q(:'n3')) = 0 and pg_temp.owed(:'o', :'d2') = 0 and not pg_temp.open_todo('change_due:' || :'n3') and app.parts_total((pg_temp.q(:'n3')).change_open) = 0);
select pg_temp.share(:'fin', :'d2', true);
select app.door(:'sup', 'aal2', 'ops_do', 'request_change', jsonb_build_object('id', :'n3', 'price', '150'));
select test.ok('a lower price later gives nobody money back that never came', app.change_due_cents(pg_temp.q(:'n3')) = 0 and (pg_temp.q(:'n3')).change_let_go > 0 and app.parts_total((pg_temp.q(:'n3')).change_open) = 0 and not exists (select 1 from app.todo where subject like 'change_credit:%' and url = '/staff/requests/' || :'n3' and done_at is null));
select app.door(:'sup', 'aal2', 'ops_do', 'request_change', jsonb_build_object('id', :'n3', 'price', '170'));
select test.ok('a higher one asks only for the new part', app.change_due_cents(pg_temp.q(:'n3')) between 2000 and 3000 and app.parts_total((pg_temp.q(:'n3')).change_open) = app.change_due_cents(pg_temp.q(:'n3')));
-- cancelled while it is open
select pg_temp.back(:'fin', (pg_temp.q(:'n3')).number);
select app.door(:'sup', 'aal2', 'ops_do', 'rental_cancel', jsonb_build_object('id', :'n3', 'reason', 'The renter never paid.'));
select test.ok('a cancelled rental ends it', (pg_temp.b((pg_temp.q(:'n3')).number)).closed_why = 'The rental was cancelled.' and not app.back_open((pg_temp.q(:'n3')).number) and pg_temp.owed(:'o', (pg_temp.q(:'n3')).number) = 0);
-- a company invoice that never comes
insert into app.company_invoice (company_id, period_end, currency, total_cents, due_on) values (:'co', pg_temp.d(-10), 'CAD', 1, pg_temp.d(-1)) returning id as inv2, number as iv \gset
select pg_temp.rental(:'m', :'y', 'Stage risers', 48) as i1 \gset
select pg_temp.rental(:'m', :'y', 'Stage curtain', 52) as i2 \gset
update app.rent_request set status = 'confirmed', payment_plan = 'invoice', payment_mode = 'invoice', company_id = :'co', company_invoice_id = :'inv2', paid_notice_at = now() where id in (:'i1', :'i2');
update app.company_invoice set total_cents = (select sum(app.invoice_cents(q)) from app.rent_request q where q.company_invoice_id = :'inv2') where id = :'inv2' returning total_cents as it \gset
select test.eq('an invoice for two rentals is paid', pg_temp.mail(:it, 'QUARRY SOUND', 'invoice ' || :'iv', 'ETNINE09'), 'recorded');
update app.setting set value = '50' where key = 'cancel_late_refund_percent';
update app.rent_request set start_date = pg_temp.d(1), end_date = pg_temp.d(2) where id = :'i1';
select app.rental_cancel(:'i1', 'renter', :'y', 'Plans changed.');
select pg_temp.back(:'fin', :'iv');
select test.ok('only the rental that still runs is asked for again', (select status = 'open' and total_cents = app.invoice_cents(pg_temp.q(:'i2')) from app.company_invoice where id = :'inv2') and (select request_id = :'i2' and numbers = array[(pg_temp.q(:'i2')).number] from app.payment_back where reference = :'iv' and settled_at is null) and not pg_temp.open_todo('company_credit:' || :'i1'));
select pg_temp.letgo(:'fin', :'iv');
select test.ok('an invoice is let go', (select status = 'void' from app.company_invoice where id = :'inv2') and app.back_left(:'iv') = 0);
select test.ok('Finance is asked about the lister of the rental that ran, not of the cancelled one, who earns nothing', (pg_temp.b(:'iv')).share = 'ask' and (select count(*) from app.payment_back where reference = :'iv') = 1 and (pg_temp.shown(:'fin', :'iv') ->> 'share_cents')::bigint = (pg_temp.q(:'i2')).lister_earnings_cents);

-- the lister has a charge once
select pg_temp.charge(:'n2', 2500) as x3 \gset
select id as x3i from app.claim where number = :'x3' \gset
select pg_temp.rec(:'fin', :'x3', 2500, 'ETNINE10');
select test.ok('paid after the payout: Finance pays the lister by hand', pg_temp.open_todo('claim-payout:' || :'x3i'));
select pg_temp.back(:'fin', :'x3');
select test.ok('taken back before that: nobody pays the lister', not pg_temp.open_todo('claim-payout:' || :'x3i') and not (pg_temp.b(:'x3')).in_payout);
select pg_temp.rec(:'fin', :'x3', 2500, 'ETNINE11');
select test.ok('paid again: now they do', pg_temp.open_todo('claim-payout:' || :'x3i'));
update app.todo set done_at = now() where subject = 'claim-payout:' || :'x3i' and done_at is null;
select pg_temp.back(:'fin', :'x3');
select pg_temp.rec(:'fin', :'x3', 2500, 'ETNINE12');
select test.ok('the lister has it already, so it is not paid twice', not pg_temp.open_todo('claim-payout:' || :'x3i'));
select pg_temp.back(:'fin', :'x3');
select pg_temp.rec(:'fin', :'x3', 2500, 'ETNINE13');
select test.ok('nor after the second time', not pg_temp.open_todo('claim-payout:' || :'x3i'));
select pg_temp.paid(:'fin', :'m', :'o', 'Canvas tent', 2, 'ETNINE14') as n4 \gset
select number as n4n from app.rent_request where id = :'n4' \gset
select pg_temp.charge(:'n4', 1500) as x4 \gset
select pg_temp.rec(:'fin', :'x4', 1500, 'ETNINE15');
select app.lister_withdraw(:'m');
select pg_temp.back(:'fin', :'x4'); select pg_temp.rec(:'fin', :'x4', 1500, 'ETNINE16'); select pg_temp.back(:'fin', :'x4');
select test.ok('a second time inside a payout that waits: the charge is still in it', (pg_temp.b(:'x4')).in_payout and app.back_open(:'n4n') and (pg_temp.po(:'n4n')).status = 'held');
select pg_temp.rec(:'fin', :'x4', 1500, 'ETNINE17');
select test.ok('and it is paid once', not pg_temp.open_todo('claim-payout:' || (select id from app.claim where number = :'x4')));
select app.door(:'fin', 'aal2', 'staff_do', 'payout_hold', jsonb_build_object('id', (pg_temp.po(:'n4n')).id, 'hold', 'false'));

-- the tax report
create function pg_temp.tax() returns bigint language plpgsql as $$ begin perform app.api('ledger_sweep');
  return (select sum((e ->> 'cents')::bigint) from jsonb_array_elements(app.ledger_report(jsonb_build_object('view', 'tax')) -> 'lines') e where e ->> 'line' in ('103', '104')); end $$;
select pg_temp.tax() as t0 \gset
select pg_temp.paid(:'fin', :'m', :'o', 'Brass lamp', 64, 'ETNINE18', false) as n5 \gset
select number as n5n, tax_cents as n5t from app.rent_request where id = :'n5' \gset
select pg_temp.tax() - :t0 as tx1 \gset
select test.ok('a payment brings its GST/HST', :tx1 > 0 and :tx1 = :n5t);
select pg_temp.back(:'fin', :'n5n');
select test.eq('taken back: the tax report does not count it', pg_temp.tax() - :t0, 0::bigint);
select pg_temp.rec(:'fin', :'n5n', (pg_temp.q(:'n5')).total_cents, 'ETNINE19');
select test.eq('paid again: counted once', pg_temp.tax() - :t0, :tx1::bigint);
select pg_temp.rental(:'m', :'o', 'Copper lamp', 68) as n6 \gset
select pg_temp.fix(:'fin', :'n5n', jsonb_build_object('do', 'move', 'to', (pg_temp.q(:'n6')).number, 'reason', 'It was for the other lamp.'));
select test.eq('moved: counted once', pg_temp.tax() - :t0, :tx1::bigint);
select pg_temp.letgo(:'fin', :'n5n');

-- a cart with a rental that was cancelled
create function pg_temp.cart(s uuid, l uuid, r uuid, p_day integer, p_bank text) returns jsonb language plpgsql as $$
declare a uuid := pg_temp.rental(l, r, 'Cart speaker', p_day); b uuid := pg_temp.rental(l, r, 'Cart lights', p_day + 4); k app.cart_checkout; begin
  insert into app.cart_checkout (renter_id, total_cents, currency) values (r, (pg_temp.q(a)).total_cents + (pg_temp.q(b)).total_cents, 'CAD') returning * into k;
  insert into app.cart_line (cart_id, request_id, total_cents) select k.id, q.id, q.total_cents from app.rent_request q where q.id in (a, b);
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (pg_temp.h(k.number), k.number, r, 'charge', k.total_cents, 'Cart', now() + interval '1 hour');
  perform pg_temp.rec(s, k.number, k.total_cents, p_bank);
  return jsonb_build_object('n', k.number, 'a', a, 'b', b); end $$;
select x ->> 'n' as kn1, x ->> 'a' as ka, x ->> 'b' as kb from pg_temp.cart(:'fin', :'m', :'o', 20, 'ETNINE20') x \gset
update app.rent_request set start_date = pg_temp.d(1), end_date = pg_temp.d(2) where id = :'ka';
select app.rental_cancel(:'ka', 'renter', :'o', 'Plans changed.');
select (pg_temp.q(:'ka')).number as kan, (pg_temp.q(:'ka')).lister_earnings_cents as kae \gset
select app.lister_withdraw(:'m');
select test.ok('the cancelled rental left something for the lister, in a payout', :kae > 0 and (pg_temp.po(:'kan')).status = 'pending' and pg_temp.open_todo('refund_hand:' || :'ka'));
select pg_temp.back(:'fin', :'kn1') as kb1 \gset
select test.ok('the rest of the cart is taken back and asked for again', pg_temp.owed(:'o', :'kn1') = (pg_temp.q(:'kb')).total_cents and (pg_temp.b(:'kn1')).request_id = :'kb'::uuid);
select test.ok('the payout of the cancelled one is on hold, and nothing is given back to the customer', (pg_temp.po(:'kan')).status = 'held' and :'kb1'::jsonb -> 'held' ? :'kan' and not pg_temp.open_todo('refund_hand:' || :'ka') and (select share = 'ask' from app.payment_back where reference = :'kn1' and request_id = :'ka'));
select pg_temp.rec(:'fin', :'kn1', (pg_temp.q(:'kb')).total_cents, 'ETNINE21');
select test.ok('the rest is paid again, and the cancelled one still waits for its own answer', (pg_temp.q(:'kb')).payment_id is not null and not app.back_open((pg_temp.q(:'kb')).number) and (pg_temp.po(:'kan')).status = 'held' and (pg_temp.q(:'ka')).payment_id is null);
select pg_temp.share(:'fin', :'kn1', false);
select test.ok('no share: the payout is cancelled and nothing is left to withdraw on it', (pg_temp.po(:'kan')).status = 'canceled' and (pg_temp.q(:'ka')).lister_earnings_cents = 0);
-- the first rental of a cart is cancelled after the take-back
select x ->> 'n' as kn2, x ->> 'a' as kc, x ->> 'b' as kd from pg_temp.cart(:'fin', :'m', :'o', 30, 'ETNINE22') x \gset
select pg_temp.back(:'fin', :'kn2');
select app.door(:'sup', 'aal2', 'ops_do', 'rental_cancel', jsonb_build_object('id', :'kc', 'reason', 'The item broke.'));
select test.ok('the debt hangs on the rental that still runs', (pg_temp.b(:'kn2')).request_id = :'kd'::uuid and pg_temp.owed(:'o', :'kn2') = (pg_temp.q(:'kd')).total_cents and exists (select 1 from app.balances_owed() where request_id = :'kd') and not app.back_open((pg_temp.q(:'kc')).number));
update app.rent_request set status = 'closed', closed_at = now(), start_date = pg_temp.d(-4), end_date = pg_temp.d(-3) where id = :'kd';
select test.ok('the lister sees it as pending', (select e ->> 'state' = 'pending' from jsonb_array_elements(app.lister_balance(:'m') -> 'rows') e where e ->> 'id' = :'kd') and (app.lister_balance(:'m') ->> 'pending_cents')::bigint >= (pg_temp.q(:'kd')).lister_earnings_cents);

-- let go with a payout that waits, and with none
select pg_temp.letgo(:'fin', :'kn2');
select test.ok('no payout yet: Finance is asked all the same', (pg_temp.b(:'kn2')).share = 'ask' and pg_temp.open_todo('payment-share:' || (pg_temp.b(:'kn2')).id));
select test.throws('and nothing is withdrawn before the answer', format($$select app.lister_withdraw(%L)$$, :'m'), 'nothing to withdraw');
select pg_temp.share(:'fin', :'kn2', true);
select app.lister_withdraw(:'m');
select test.ok('yes: the lister withdraws it', (pg_temp.po((pg_temp.q(:'kd')).number)).amount_cents = (pg_temp.q(:'kd')).lister_earnings_cents and (pg_temp.po((pg_temp.q(:'kd')).number)).status = 'pending');
select pg_temp.paid(:'fin', :'m', :'o', 'Glass table', 2, 'ETNINE23') as n7 \gset
select pg_temp.paid(:'fin', :'m', :'o', 'Glass shelf', 2, 'ETNINE24') as n8 \gset
select pg_temp.paid(:'fin', :'m', :'o', 'Glass door', 2, 'ETNINE25') as n9 \gset
select (pg_temp.q(:'n7')).number as n7n, (pg_temp.q(:'n8')).number as n8n, (pg_temp.q(:'n9')).number as n9n \gset
select pg_temp.back(:'fin', :'n9n'); select pg_temp.letgo(:'fin', :'n9n'); select pg_temp.share(:'fin', :'n9n', false);
select app.lister_withdraw(:'m');
select test.ok('no, and no payout: nothing is paid for it', (pg_temp.q(:'n9')).lister_earnings_cents = 0 and (pg_temp.po(:'n9n')).id is null and (pg_temp.po(:'n8n')).id is not null);
select pg_temp.back(:'fin', :'n7n'); select pg_temp.letgo(:'fin', :'n7n');
select test.ok('a payout that waits: Finance is asked, and the page offers both', (pg_temp.po(:'n7n')).status = 'held' and pg_temp.shown(:'fin', :'n7n') ->> 'share' = 'ask' and (pg_temp.shown(:'fin', :'n7n') ->> 'share_cents')::bigint = (pg_temp.q(:'n7')).lister_earnings_cents);
select test.throws('one of the two', format($$select app.door(%L, 'aal2', 'staff_do', 'payment_fix', jsonb_build_object('do', 'share', 'back_id', %L))$$, :'fin', (pg_temp.b(:'n7n')).id), 'Choose what to do');
select pg_temp.share(:'fin', :'n7n', true);
select app.payouts_manual_todos(500);
select test.ok('yes: it goes on, and it is paid like any other', (pg_temp.po(:'n7n')).status = 'pending' and exists (select 1 from app.todo where source = 'payout:' || (pg_temp.po(:'n7n')).id and done_at is null));
-- a tip that never came, in a payout already
insert into app.tip (request_id, renter_id, lister_id, cents, currency) values (:'n8', :'o', :'m', 700, 'CAD') returning number as tn2 \gset
insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (pg_temp.h('ett2'), :'tn2', :'o', 'charge', 700, 'Tip', now() + interval '1 hour');
select pg_temp.rec(:'fin', :'tn2', 700, 'ETNINE27');
select app.lister_withdraw(:'m');
select pg_temp.back(:'fin', :'tn2'); select pg_temp.letgo(:'fin', :'tn2'); select pg_temp.share(:'fin', :'tn2', false);
select test.eq('a tip that never came is not paid out', (pg_temp.po(:'tn2')).status, 'canceled');
-- a payout that was on hold for something else
select app.door(:'fin', 'aal2', 'staff_do', 'payout_hold', jsonb_build_object('id', (pg_temp.po(:'n8n')).id, 'hold', 'true', 'reason', 'The bank details look wrong.'));
select pg_temp.back(:'fin', :'n8n');
select test.ok('both reasons are on it', (pg_temp.po(:'n8n')).hold_reason like '%was taken back%Also: The bank details look wrong.');
select pg_temp.rec(:'fin', :'n8n', (pg_temp.q(:'n8')).total_cents, 'ETNINE26');
select test.ok('paid again: the first reason stays, and nobody is asked to lift it', (pg_temp.po(:'n8n')).status = 'held' and (pg_temp.po(:'n8n')).hold_reason = 'The bank details look wrong.' and not pg_temp.open_todo('payout-again:' || (pg_temp.b(:'n8n')).id));
select pg_temp.back(:'fin', :'n8n'); select pg_temp.letgo(:'fin', :'n8n'); select pg_temp.share(:'fin', :'n8n', true);
select test.ok('the share is paid, but not before that hold is lifted', (pg_temp.po(:'n8n')).status = 'held' and (pg_temp.po(:'n8n')).hold_reason = 'The bank details look wrong.');
select app.door(:'fin', 'aal2', 'staff_do', 'payout_hold', jsonb_build_object('id', (pg_temp.po(:'n8n')).id, 'hold', 'false'));
select test.eq('then it goes', (pg_temp.po(:'n8n')).status, 'pending');

-- ---------- 10. several shares of one rental, an order that ends, and the rest of a cart
select pg_temp.rental(:'m', :'o', 'Iron bench', 72) as s1 \gset
update app.rent_request set total_cents = 30000, lister_earnings_cents = 24000 where id = :'s1';
insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at, plan) values (pg_temp.h('ets1'), (pg_temp.q(:'s1')).number, :'o', 'charge', 10000, 'Bench', now() + interval '1 hour', 'monthly');
update app.rent_request set status = 'closed', closed_at = now(), start_date = pg_temp.d(-4), end_date = pg_temp.d(-3), payment_plan = 'monthly' where id = :'s1';
insert into app.instalment (rent_request_id, seq, due_on, amount_cents, status, tries, shown) select :'s1', k, pg_temp.d(-2), 10000, 'failed', 3, true from generate_series(1, 3) k;
insert into app.todo (title, priority, source, kind, role, url, subject) select 'Declined', 1, 'request', 'instalment_failed', 'finance', '/staff', 'instalment:' || i.id from app.instalment i where i.rent_request_id = :'s1';
select (array_agg(number order by seq))[1] as s1a, (array_agg(number order by seq))[2] as s1b, (array_agg(number order by seq))[3] as s1c from app.instalment where rent_request_id = :'s1' \gset
select pg_temp.rec(:'fin', :'s1a', 10000, 'ETNINE30'), pg_temp.rec(:'fin', :'s1b', 10000, 'ETNINE31'), pg_temp.rec(:'fin', :'s1c', 10000, 'ETNINE32');
select pg_temp.back(:'fin', :'s1a'), pg_temp.back(:'fin', :'s1b'), pg_temp.back(:'fin', :'s1c');
select pg_temp.letgo(:'fin', :'s1a'), pg_temp.letgo(:'fin', :'s1b'), pg_temp.letgo(:'fin', :'s1c');
select pg_temp.share(:'fin', :'s1a', false); select (pg_temp.q(:'s1')).lister_earnings_cents as e1 \gset
select pg_temp.share(:'fin', :'s1b', false); select (pg_temp.q(:'s1')).lister_earnings_cents as e2 \gset
select pg_temp.share(:'fin', :'s1c', false); select (pg_temp.q(:'s1')).lister_earnings_cents as e3 \gset
select test.eq('each month takes its own part of what the lister earned, and nothing is left for nothing', concat_ws(' ', :e1, :e2, :e3), '16000 8000 0');

-- an order that was let go and then ends
create function pg_temp.sale(s uuid, l uuid, r uuid, p_listing uuid, p_bank text) returns app.sale_order language plpgsql as $$
declare o app.sale_order; begin
  insert into app.sale_order (listing_id, buyer_id, lister_id, title, qty, unit_cents, subtotal_cents, total_cents, lister_earnings_cents, currency) values (p_listing, r, l, 'Used bench', 1, 9000, 9000, 9000, 8000, 'CAD') returning * into o;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (pg_temp.h(o.number), o.number, r, 'charge', 9000, 'Used bench', now() + interval '1 hour');
  perform pg_temp.rec(s, o.number, 9000, p_bank); return o; end $$;
select (pg_temp.q(:'s1')).listing_id as sl \gset
update app.listing set sale_qty = 5 where id = :'sl';
select (x).id as o1, (x).number as o1n from (select pg_temp.sale(:'fin', :'m', :'o', :'sl', 'ETNINE33') x) z \gset
select pg_temp.back(:'fin', :'o1n'); select pg_temp.letgo(:'fin', :'o1n');
select app.api('sale_act', jsonb_build_object('account_id', :'m', 'id', :'o1', 'what', 'cancel', 'text', 'It broke.')) as oc \gset
select test.ok('cancelled: nobody gives back money that never came, the question ends, and the buyer reads so', not pg_temp.open_todo('sale-refund:' || :'o1') and not pg_temp.open_todo('payment-share:' || (pg_temp.b(:'o1n')).id) and (pg_temp.b(:'o1n')).share is null and (select (n #>> '{data,unpaid}')::boolean from jsonb_array_elements(:'oc'::jsonb -> 'notices') n where n ->> 'code' = 'buyer_sale_cancelled'));
select (x).id as o2, (x).number as o2n from (select pg_temp.sale(:'fin', :'m', :'o', :'sl', 'ETNINE34') x) z \gset
select pg_temp.back(:'fin', :'o2n'); select pg_temp.letgo(:'fin', :'o2n');
update app.sale_order set status = 'return_asked', return_asked_at = now() where id = :'o2';
select app.api('sale_act', jsonb_build_object('account_id', :'m', 'id', :'o2', 'what', 'received'));
select test.ok('returned: the same', not pg_temp.open_todo('sale-refund:' || :'o2'));
select (x).id as o3, (x).number as o3n from (select pg_temp.sale(:'fin', :'m', :'o', :'sl', 'ETNINE35') x) z \gset
select pg_temp.back(:'fin', :'o3n'); select pg_temp.rec(:'fin', :'o3n', 9000, 'ETNINE36');
select app.api('sale_act', jsonb_build_object('account_id', :'m', 'id', :'o3', 'what', 'cancel', 'text', 'It broke.'));
select test.ok('paid again and then cancelled: it is refunded', pg_temp.open_todo('sale-refund:' || :'o3'));

-- a cart with a rental that was not waiting any more when the money came
create function pg_temp.cart_late(s uuid, l uuid, r uuid, p_day integer, p_bank text) returns jsonb language plpgsql as $$
declare a uuid := pg_temp.rental(l, r, 'Late speaker', p_day); b uuid := pg_temp.rental(l, r, 'Late lights', p_day + 4); k app.cart_checkout; begin
  insert into app.cart_checkout (renter_id, total_cents, currency) values (r, (pg_temp.q(a)).total_cents + (pg_temp.q(b)).total_cents, 'CAD') returning * into k;
  insert into app.cart_line (cart_id, request_id, total_cents) select k.id, q.id, q.total_cents from app.rent_request q where q.id in (a, b);
  update app.rent_request set status = 'expired' where id = a;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (pg_temp.h(k.number), k.number, r, 'charge', k.total_cents, 'Cart', now() + interval '1 hour');
  perform pg_temp.rec(s, k.number, k.total_cents, p_bank);
  return jsonb_build_object('n', k.number, 'a', a, 'b', b); end $$;
select x ->> 'n' as kl, x ->> 'a' as kla, x ->> 'b' as klb from pg_temp.cart_late(:'fin', :'m', :'o', 40, 'ETNINE37') x \gset
select test.ok('its part is to be given back by hand', pg_temp.open_todo('refund_hand:' || :'kla'));
select pg_temp.back(:'fin', :'kl');
select test.ok('the money was taken back: nothing is given back, and the rest is asked for', not pg_temp.open_todo('refund_hand:' || :'kla') and not pg_temp.open_todo('refund-given:' || :'kla') and pg_temp.owed(:'o', :'kl') = (pg_temp.q(:'klb')).total_cents);
select x ->> 'n' as kl2, x ->> 'a' as kl2a from pg_temp.cart_late(:'fin', :'m', :'o', 50, 'ETNINE38') x \gset
update app.todo set done_at = now() where subject = 'refund_hand:' || :'kl2a' and done_at is null;
select pg_temp.back(:'fin', :'kl2');
select test.ok('it was given back already: Finance looks at it', pg_temp.open_todo('refund-given:' || :'kl2a'));

-- many records do not make the match slow: the open amounts are read once for an email, and settled price changes are not worked out one by one
insert into app.rental_change (request_id, by_staff, before, after, delta_cents, fee_cents, commission_cents, tax_cents, earnings_cents, settles, created_at) select q.id, :'sup', '{}', '{}', 0, 0, 0, 0, 0, true, now() - interval '9 days' from app.rent_request q where q.status = 'closed' and q.lister_id in (:'l', :'m');
-- both functions count their calls inside this transaction only (track_functions needs a superuser, which CI is not)
begin;
create sequence pg_temp.calls_open; create sequence pg_temp.calls_gap;
do $$ declare f record; d text; begin
  for f in select * from (values ('app.owed_open()', 'owed_open', 'calls_open'), ('app.change_gap_cents(app.rent_request)', 'change_gap_cents', 'calls_gap')) v(sig, name, seq) loop
    d := pg_get_functiondef(f.sig::regprocedure);
    execute format('alter function %s rename to %I', f.sig, f.name || '_real');
    d := regexp_replace(d, '(AS )\$function\$.*\$function\$', format('AS $w$begin perform nextval(%L); %s end$w$', (pg_my_temp_schema()::regnamespace)::text || '.' || f.seq,
      case f.name when 'owed_open' then 'return query select * from app.owed_open_real();' else 'return app.change_gap_cents_real($1);' end));
    d := regexp_replace(regexp_replace(d, 'LANGUAGE \w+', 'LANGUAGE plpgsql'), '(STABLE|IMMUTABLE)', 'VOLATILE');
    execute d;
  end loop; end $$;
select count(*) from app._bank_candidates(pg_temp.got('ETBANK001'));
select (select is_called and last_value = 1 from pg_temp.calls_open) as once, (select case when is_called then last_value else 0 end from pg_temp.calls_gap) < (select count(*) from app.rent_request q where q.status = 'closed' and q.lister_id in (:'l', :'m')) as few \gset
rollback;
select test.ok('one reading of the open amounts for one email', :'once');
select test.ok('and only open changes are worked out', :'few');

-- one bad row stops nothing else
insert into app.bank_receipt (ref, amount_cents, sender_name, memo, bank_reference, sent_at, verified, deposited, received_at) values ('et-bad', 100, 'X Y', 'AJX-0', 'ETBAD0001', now(), true, true, now() - interval '30 minutes');
select pg_temp.rental(:'l', :'y', 'Large gong', 60) as g \gset
insert into app.bank_receipt (ref, amount_cents, sender_name, memo, bank_reference, sent_at, verified, deposited) values ('et-good', (pg_temp.q(:'g')).total_cents, 'YARA HOLM', (pg_temp.q(:'g')).number, 'ETBANK040', now(), true, true);
select app.bank_receipt_tick();
select test.ok('the good one is recorded beside it', (pg_temp.got('ETBANK040')).status = 'recorded' and (pg_temp.got('ETBAD0001')).status = 'new');
set role service_role;
select test.throws('the site does not write a payment around the doors', $$select app._bank_record('AJ-1', 100, current_date, 'X1234567', null)$$, 'permission denied');
select test.eq('or read the bank emails', test.visible('select 1 from app.bank_receipt'), -1::bigint);
select test.ok('the mail route and the minute job reach theirs', has_function_privilege('app.bank_receipt_take(jsonb)', 'execute') and has_function_privilege('app.bank_receipt_notices()', 'execute'));
reset role;
-- as it was
select app.door(:'own', 'aal2', 'staff_do', 'bank_receipt_switch', '{}');
select test.ok('off again', not (select by_itself from app.bank_receipt_setting));
update app.setting s set value = e.value from et_settings e where e.key = s.key;
