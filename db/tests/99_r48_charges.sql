-- R48 rental set: charges by category with evidence, the dispute kit, deposits on debit cards, holds kept longer,
-- extensions, model-name search, the device checklist.
select test.suite('r48_charges');
-- here the lister is asked about extra days and the card on file is charged (0273 made that the other way)
update app.setting set value = 'false' where key = 'extensions_at_once';
update app.setting set value = 'false' where key in ('require_lister_approval', 'id_check_on', 'payout_auto');
select app.api('account_register', '{"email": "chlister@example.test", "name": "Lina Charge", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "chrenter@example.test", "name": "Rami Charge", "password_hash": "x"}') ->> 'id' as r \gset
select app.api('account_register', '{"email": "chother@example.test", "name": "Odd Other", "password_hash": "x"}') ->> 'id' as o \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id in (:'l', :'r');
create function pg_temp.listing(p_l uuid, p_title text, p_cat text) returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_l)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_l, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', p_cat, 'place_id', 'toronto', 'condition', 'good', 'price_day', '50',
    'description', 'Clean, checked after every rental and ready to go. Pickup near the subway.')));
  update app.listing set status = 'published', published_at = now() where id = v;
  return v;
end $$;
select pg_temp.listing(:'l', 'Cargo trailer five by eight', 'vehicles-trailers') as van \gset
select pg_temp.listing(:'l', 'Pressure washer with hose', 'tools') as tool \gset
select pg_temp.listing(:'l', 'iPhone 15 Pro with gimbal', 'cameras-electronics') as phone \gset

-- types by category
select test.ok('a vehicle can be charged for speeding, tires, roadside and smoking', (select count(*) from jsonb_array_elements(app.charge_types_for(:'van')) e where e ->> 'code' in ('speeding', 'tires', 'roadside', 'smoking')) = 4);
select test.ok('a tool cannot', not exists (select 1 from jsonb_array_elements(app.charge_types_for(:'tool')) e where e ->> 'code' in ('speeding', 'tires', 'roadside', 'smoking')));
select test.ok('every category has damage, late, not returned, wrong return and cleaning', (select count(*) from jsonb_array_elements(app.charge_types_for(:'tool')) e where e ->> 'code' in ('damage', 'late', 'non_return', 'improper_return', 'cleaning')) = 5);
insert into app.category_charge (category_id, code, cents) values ('tools', 'cleaning', 3500);
insert into app.category_charge (category_id, code, active) values ('tools', 'improper_return', false);
select test.eq('a category sets its own amount', (select (e ->> 'cents')::integer from jsonb_array_elements(app.charge_types_for(:'tool')) e where e ->> 'code' = 'cleaning'), 3500);
select test.ok('and switches a type off', not exists (select 1 from jsonb_array_elements(app.charge_types_for(:'tool')) e where e ->> 'code' = 'improper_return'));

-- a tool rental, out and back, with check photos
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, total_cents, deposit_cents, lister_earnings_cents, picked_up_at, returned_at, paid_at)
  values ('AJ-CH-1', :'tool', :'r', :'l', current_date - 3, current_date - 1, 'returned', 5000, 10000, 12000, 10000, 9000, now() - interval '3 days', now() - interval '2 hours', now() - interval '4 days') returning id as q1 \gset
insert into app.payment (reference, party_id, kind, status, amount_cents, intent_id) values ('AJ-CH-1', :'r', 'hold', 'authorized', 10000, 'pi_ch_hold') returning id as hold \gset
update app.rent_request set deposit_payment_id = :'hold' where id = :'q1';
insert into app.handover (request_id, stage, by_role, unit_n, checklist_name, items, results, completed_at) values (:'q1', 'pickup', 'lister', 1, 'Power tool', '[{"label": "Starts and runs", "photo": true}]', '{"0": {"ok": true}}', now() - interval '3 days') returning id as h1 \gset
insert into app.handover_photo (handover_id, item, storage_key, content_type, bytes) values (:'h1', 0, 'handover/ch-p1.jpg', 'image/jpeg', 1000);
select test.throws('a type that does not apply is refused', format($$select app.api('claim_open', '{"account_id": "%s", "id": "%s", "kind": "speeding", "amount": "90", "description": "A ticket arrived in the mail for the second day."}')$$, :'l', :'q1'), 'does not apply');
select app.api('claim_open', jsonb_build_object('account_id', :'l', 'id', :'q1', 'kind', 'damage', 'amount', '150', 'description', 'The lance is cracked at the trigger, it was whole at pickup.')) as c1 \gset
select :'c1'::jsonb ->> 'id' as cl \gset
select test.ok('a charge gets its own number', :'c1'::jsonb ->> 'number' ~ '^AJX-[0-9]+$');
select test.ok('the timeline and the pickup photo are gathered automatically', (select count(*) from app.claim_evidence where claim_id = :'cl' and source = 'auto' and kind in ('timeline', 'pickup_photo')) = 2);
select test.eq('the return photo is missing', :'c1'::jsonb -> 'missing', '["return_photo"]'::jsonb);
select test.ok('so Trust and Safety get an evidence task', exists (select 1 from app.todo where subject = 'claim-evidence:' || :'cl' and done_at is null));
select test.eq('the renter is told, with the day to answer by', :'c1'::jsonb -> 'notices' -> 0 ->> 'code', 'renter_damage_found');
select test.throws('one open charge of a kind per rental', format($$select app.api('claim_open', '{"account_id": "%s", "id": "%s", "kind": "damage", "amount": "10", "description": "The same lance again, a second time over."}')$$, :'l', :'q1'), 'already open');
select test.mk_staff('ChTs', 'trust_safety') as ts \gset
select test.mk_staff('ChFin', 'finance') as fin \gset
select test.mk_staff('ChAdm', 'admin') as adm \gset
select test.mk_staff('ChSup', 'support') as sup \gset
select test.throws('no approval while evidence is missing', format($$select app.door(%L, 'aal2', 'staff_do', 'claim_decide', '{"id": "%s", "approve": true, "note": "Cracked lance seen in the photos."}')$$, :'ts', :'cl'), 'Evidence is missing');
select test.throws('a stranger cannot add evidence', format($$select app.api('claim_evidence_add', '{"account_id": "%s", "claim_id": "%s", "kind": "note", "label": "I saw nothing at all there."}')$$, :'o', :'cl'), 'not found');
select test.throws('a storage key is built by the server', format($$select app.api('claim_evidence_add', '{"account_id": "%s", "claim_id": "%s", "key": "id/x/y.jpg", "content_type": "image/jpeg", "bytes": 10}')$$, :'l', :'cl'), 'did not arrive');
select app.api('claim_evidence_add', jsonb_build_object('account_id', :'r', 'claim_id', :'cl', 'kind', 'return_photo', 'key', 'evidence/' || repeat('a', 32) || '/' || repeat('b', 32) || '.jpg', 'content_type', 'image/jpeg', 'bytes', 900, 'label', 'My photo at drop-off')) as e1 \gset
select test.eq('the renter''s upload is an upload, never a stand-in for a check photo', :'e1'::jsonb ->> 'kind', 'upload');
select test.ok('both sides open the file, a stranger does not', (app.api('media_access', jsonb_build_object('key', 'evidence/' || repeat('a', 32) || '/' || repeat('b', 32) || '.jpg', 'account_id', :'l')) ->> 'ok')::boolean
  and not coalesce((app.api('media_access', jsonb_build_object('key', 'evidence/' || repeat('a', 32) || '/' || repeat('b', 32) || '.jpg', 'account_id', :'o')) ->> 'ok')::boolean, false));
select test.throws('Support cannot add staff evidence', format($$select app.door(%L, 'aal2', 'staff_do', 'claim_evidence_add', '{"id": "%s", "kind": "note", "label": "Checked at the counter."}')$$, :'sup', :'cl'), 'role');
select app.door(:'ts', 'aal2', 'staff_do', 'claim_evidence_add', jsonb_build_object('id', :'cl', 'kind', 'return_photo', 'key', 'evidence/' || repeat('a', 32) || '/' || repeat('c', 32) || '.jpg', 'content_type', 'image/jpeg', 'bytes', 900, 'label', 'Photo of the lance sent by the lister on return day'));
select test.ok('staff stand in for the missing kind and the task closes', cardinality(app.claim_evidence_missing(:'cl')) = 0 and not exists (select 1 from app.todo where subject = 'claim-evidence:' || :'cl' and done_at is null));
select test.throws('evidence is never changed', format($$update app.claim_evidence set label = 'changed' where claim_id = %L$$, :'cl'), 'cannot be changed');
select app.door(:'ts', 'aal2', 'staff_do', 'claim_decide', jsonb_build_object('id', :'cl', 'approve', true, 'amount', '150', 'note', 'Cracked lance seen in the return photo, whole at pickup.')) as dec \gset
select test.eq('approval above the deposit is allowed and the renter is told first', :'dec'::jsonb -> 'notices' -> 1 ->> 'code', 'renter_charge_approved');
-- the kit
select app.api('claim_kit', jsonb_build_object('account_id', :'r', 'claim_id', :'cl')) as kit \gset
select test.ok('the renter''s kit has the rental, both statements, the decision and every piece of evidence', :'kit'::jsonb -> 'claim' ->> 'number' ~ '^AJX' and :'kit'::jsonb -> 'rental' ->> 'number' = 'AJ-CH-1' and jsonb_array_length(:'kit'::jsonb -> 'evidence') = 4 and :'kit'::jsonb ->> 'role' = 'renter');
select test.ok('and no contact details or staff section', :'kit' !~ 'example\.test' and not (:'kit'::jsonb ? 'staff'));
select test.throws('a stranger gets no kit', format($$select app.api('claim_kit', '{"account_id": "%s", "claim_id": "%s"}')$$, :'o', :'cl'), 'not found');
select test.ok('the staff kit adds the payment facts', jsonb_array_length(app.door(:'fin', 'aal2', 'staff_read', 'claim_kit', jsonb_build_object('id', :'cl')) -> 'staff' -> 'payments') = 1);
select test.throws('Support reads no staff kit', format($$select app.door(%L, 'aal2', 'staff_read', 'claim_kit', '{"id": "%s"}')$$, :'sup', :'cl'), 'role');
-- collecting: hold first, then the card on file
insert into app.payment_customer (party_id, customer_id, method_id, card_brand, card_last4, card_funding) values (:'r', 'cus_ch', 'pm_ch', 'visa', '4242', 'credit');
select app.door(:'fin', 'aal2', 'staff_do', 'claim_capture', jsonb_build_object('id', :'cl')) as cap \gset
select test.ok('100 from the hold, 50 from the card under the charge number', (:'cap'::jsonb ->> 'amount_cents')::integer = 10000 and (:'cap'::jsonb ->> 'extra_cents')::integer = 5000 and :'cap'::jsonb ->> 'intent_id' = 'pi_ch_hold' and :'cap'::jsonb ->> 'number' ~ '^AJX');
insert into app.payment (reference, party_id, kind, status, amount_cents, captured_cents, intent_id, off_session) values (:'cap'::jsonb ->> 'number', :'r', 'charge', 'succeeded', 5000, 5000, 'pi_ch_extra', true) returning id as xp \gset
update app.payment set status = 'succeeded', captured_cents = 10000 where id = :'hold';
select app.api('claim_captured', jsonb_build_object('claim_id', :'cl', 'hold_cents', 10000, 'extra_payment_id', :'xp')) as got \gset
select test.eq('all of it is collected', (:'got'::jsonb ->> 'collected_cents')::integer, 15000);
select test.ok('both sides are told', :'got'::jsonb -> 'notices' -> 0 ->> 'code' = 'renter_extra_charge' and :'got'::jsonb -> 'notices' -> 1 ->> 'code' = 'lister_charge_collected');
select test.eq('the rental closes and the lister''s earnings carry the charge', (select status || '/' || lister_earnings_cents from app.rent_request where id = :'q1'), 'closed/24000');
select app.api('ledger_sweep', '{}');
select test.eq('the books: the card part is owed to the lister in full', (select sum(l.credit_cents) from app.journal j join app.journal_line l on l.journal_id = j.id where j.source_key = 'pay:' || :'xp' and l.account_code = '2000' and l.party_id = :'l'), 5000::numeric);
select test.ok('and the ledger balances', (select sum(debit_cents) = sum(credit_cents) from app.journal_line));
-- a card that fails leaves a task
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, total_cents, deposit_cents, lister_earnings_cents, picked_up_at, returned_at)
  values ('AJ-CH-2', :'tool', :'r', :'l', current_date - 3, current_date - 1, 'returned', 5000, 10000, 12000, 0, 9000, now() - interval '3 days', now() - interval '2 hours') returning id as q2 \gset
select app.api('claim_open', jsonb_build_object('account_id', :'l', 'id', :'q2', 'kind', 'late', 'amount', '50', 'description', 'Returned a full day after the agreed day, no message sent.')) ->> 'id' as c2 \gset
select test.ok('a late charge needs only the timeline', cardinality(app.claim_evidence_missing(:'c2')) = 0);
select app.door(:'ts', 'aal2', 'staff_do', 'claim_decide', jsonb_build_object('id', :'c2', 'approve', true, 'note', 'One day late by the return check time.'));
select test.ok('with no hold all of it goes to the card', (app.door(:'fin', 'aal2', 'staff_do', 'claim_capture', jsonb_build_object('id', :'c2')) ->> 'extra_cents')::integer = 5000);
select test.eq('a failed card collects nothing and the charge stays approved', (app.api('claim_captured', jsonb_build_object('claim_id', :'c2', 'hold_cents', 0, 'extra_error', 'Your card was declined.')) ->> 'collected_cents')::integer, 0);
select test.eq('with the reason kept', (select status || ': ' || extra_error from app.claim where id = :'c2'), 'approved: Your card was declined.');

-- late-arriving charges and the longer hold on a vehicle
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, total_cents, deposit_cents, lister_earnings_cents, picked_up_at, returned_at, closed_at)
  values ('AJ-CH-3', :'van', :'r', :'l', current_date - 12, current_date - 10, 'closed', 5000, 10000, 12000, 50000, 9000, now() - interval '12 days', now() - interval '10 days', now() - interval '8 days') returning id as q3 \gset
insert into app.payment (reference, party_id, kind, status, amount_cents, intent_id) values ('AJ-CH-3', :'r', 'hold', 'authorized', 50000, 'pi_ch_van') returning id as vhold \gset
update app.rent_request set deposit_payment_id = :'vhold' where id = :'q3';
select test.ok('a vehicle''s hold is kept after the rental closes', not exists (select 1 from jsonb_array_elements(app.api('tick_money', '{}') -> 'releases') e where e ->> 'number' = 'AJ-CH-3'));
select test.throws('damage cannot be raised ten days later', format($$select app.api('claim_open', '{"account_id": "%s", "id": "%s", "kind": "damage", "amount": "90", "description": "A dent I only noticed much later on."}')$$, :'l', :'q3'), 'within');
select app.api('claim_open', jsonb_build_object('account_id', :'l', 'id', :'q3', 'kind', 'speeding', 'amount', '120', 'description', 'Photo radar ticket dated the second rental day arrived by mail.')) as c3 \gset
select test.eq('a ticket can, and it needs the notice', :'c3'::jsonb -> 'missing', '["document"]'::jsonb);
select app.api('claim_evidence_add', jsonb_build_object('account_id', :'l', 'claim_id', :'c3'::jsonb ->> 'id', 'key', 'evidence/' || repeat('d', 32) || '/' || repeat('e', 32) || '.pdf', 'content_type', 'application/pdf', 'bytes', 5000, 'label', 'Ticket notice'));
select test.ok('the lister''s PDF is the document', cardinality(app.claim_evidence_missing((:'c3'::jsonb ->> 'id')::uuid)) = 0);
update app.rent_request set returned_at = now() - interval '31 days' where id = :'q3';
select test.ok('the hold stays while a charge is open', not exists (select 1 from jsonb_array_elements(app.api('tick_money', '{}') -> 'releases') e where e ->> 'number' = 'AJ-CH-3'));
select app.api('claim_withdraw', jsonb_build_object('account_id', :'l', 'claim_id', :'c3'::jsonb ->> 'id'));
select test.ok('and is given back after 30 days with none', exists (select 1 from jsonb_array_elements(app.api('tick_money', '{}') -> 'releases') e where e ->> 'number' = 'AJ-CH-3'));

-- deposits on a debit card
select test.ok('a debit or prepaid card holds double, a credit card the deposit', app.deposit_hold_cents(10000, 'debit') = 20000 and app.deposit_hold_cents(10000, 'prepaid') = 20000 and app.deposit_hold_cents(10000, 'credit') = 10000 and app.deposit_hold_cents(10000, null) = 10000);
update app.payment_customer set card_funding = 'debit' where party_id = :'r';
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, total_cents, deposit_cents, lister_earnings_cents, paid_at)
  values ('AJ-CH-4', :'tool', :'r', :'l', (now() at time zone 'America/Toronto')::date, (now() at time zone 'America/Toronto')::date + 1, 'confirmed', 5000, 10000, 12000, 10000, 9000, now()) returning id as q4 \gset
update app.setting set value = '0' where key = 'deposit_hold_hour';
select test.eq('the hold asked for on a debit card is double', (select (e ->> 'amount_cents')::integer from jsonb_array_elements(app.api('tick_money', '{}') -> 'holds') e where e ->> 'number' = 'AJ-CH-4'), 20000);
insert into app.payment (reference, party_id, kind, status, amount_cents, intent_id) values ('AJ-CH-4', :'r', 'hold', 'authorized', 20000, 'pi_ch_debit') returning id as dhold \gset
select app.api('deposit_result', jsonb_build_object('id', :'q4', 'payment_id', :'dhold'));
select test.eq('the rental records what was held', (select deposit_cents || '/' || deposit_doubled from app.rent_request where id = :'q4'), '20000/true');

-- extensions
update app.rent_request set status = 'active', picked_up_at = now() where id = :'q4';
select test.throws('a stranger cannot extend', format($$select app.api('extension_ask', '{"account_id": "%s", "id": "%s", "end": "%s"}')$$, :'o', :'q4', current_date + 5), 'not found');
select test.throws('the new day is after the last day', format($$select app.api('extension_ask', '{"account_id": "%s", "id": "%s", "end": "%s"}')$$, :'r', :'q4', current_date), 'after');
select app.api('extension_ask', jsonb_build_object('account_id', :'r', 'id', :'q4', 'end', ((now() at time zone 'America/Toronto')::date + 3)::text)) as x1 \gset
select :'x1'::jsonb -> 'extension' ->> 'id' as xid \gset
select test.ok('two more days are priced like the rental and wait for the lister', :'x1'::jsonb -> 'extension' ->> 'status' = 'asked' and (:'x1'::jsonb -> 'extension' ->> 'days')::integer = 2 and (:'x1'::jsonb -> 'extension' ->> 'subtotal_cents')::integer = 10000 and :'x1'::jsonb -> 'notices' -> 0 ->> 'code' = 'lister_extension_asked');
select test.throws('one ask at a time', format($$select app.api('extension_ask', '{"account_id": "%s", "id": "%s", "end": "%s"}')$$, :'r', :'q4', current_date + 6), 'already waiting');
select test.ok('nothing is charged before the lister answers', jsonb_array_length(app.api('extensions_due', '{}') -> 'charges') = 0);
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', :'xid', 'accept', true));
select app.api('extensions_due', '{}') -> 'charges' -> 0 as due \gset
select test.ok('once accepted the card on file is charged under the extension number', :'due'::jsonb ->> 'number' ~ '^AJE-' and :'due'::jsonb ->> 'method_id' = 'pm_ch' and (:'due'::jsonb ->> 'amount_cents')::integer = (:'x1'::jsonb -> 'extension' ->> 'total_cents')::integer);
insert into app.payment (reference, party_id, kind, status, amount_cents, captured_cents, intent_id, off_session, card_brand, card_last4) values (:'due'::jsonb ->> 'number', :'r', 'charge', 'succeeded', (:'due'::jsonb ->> 'amount_cents')::bigint, (:'due'::jsonb ->> 'amount_cents')::bigint, 'pi_ch_ext', true, 'visa', '4242') returning id as ep \gset
select app.api('extension_result', jsonb_build_object('id', :'xid', 'payment_id', :'ep')) as xr \gset
select test.ok('paid: the rental ends later, the totals grow, both are told', (select end_date = (now() at time zone 'America/Toronto')::date + 3 and subtotal_cents = 20000 and lister_earnings_cents > 9000 from app.rent_request where id = :'q4')
  and :'xr'::jsonb -> 'notices' -> 0 ->> 'code' = 'renter_extension_confirmed' and :'xr'::jsonb -> 'notices' -> 1 ->> 'code' = 'lister_extension_booked');
select test.ok('a second result changes nothing', jsonb_array_length(app.api('extension_result', jsonb_build_object('id', :'xid', 'payment_id', :'ep')) -> 'notices') = 0 and (select subtotal_cents from app.rent_request where id = :'q4') = 20000);
select app.api('ledger_sweep', '{}');
select test.ok('the books split the extension: fee, commission, tax, the lister', (select count(distinct l.account_code) >= 3 and sum(l.credit_cents) filter (where l.account_code = '2000') = (:'x1'::jsonb -> 'extension' ->> 'lister_earnings_cents')::numeric
  from app.journal j join app.journal_line l on l.journal_id = j.id where j.source_key = 'pay:' || :'ep' and l.credit_cents > 0));
select app.api('extension_ask', jsonb_build_object('account_id', :'r', 'id', :'q4', 'end', ((now() at time zone 'America/Toronto')::date + 5)::text)) -> 'extension' ->> 'id' as x2 \gset
update app.rental_extension set created_at = now() - interval '13 hours' where id = :'x2';
select test.eq('an ask nobody answers lapses and the renter is told', app.api('extensions_due', '{}') -> 'notices' -> 0 ->> 'code', 'renter_extension_declined');
select test.ok('the ledger still balances', (select sum(debit_cents) = sum(credit_cents) from app.journal_line));

-- model names and the device checklist
select test.ok('iPhone 15 Pro, iphone15pro and I-Phone 15 pro are one key', app.norm_key('iPhone 15 Pro') = app.norm_key('iphone15pro') and app.norm_key('I-Phone 15 pro') = 'iphone15pro');
select test.ok('search finds the listing typed without spaces', exists (select 1 from jsonb_array_elements(app.api('listing_search', '{"q": "iphone15pro"}') -> 'rows') e where e ->> 'title' like 'iPhone 15 Pro%'));
select test.eq('an electronics listing uses the Device checklist', (app.checklist_for(:'phone')).name, 'Device');
select test.ok('with the serial, lock and account checks', (select count(*) from jsonb_array_elements((app.checklist_for(:'phone')).items) i where i ->> 'label' ~* 'serial|activation lock') = 2);
update app.setting set value = 'true' where key = 'extensions_at_once';
