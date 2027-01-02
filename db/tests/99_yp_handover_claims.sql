-- YP-20 checklists, YP-21 unit codes, handovers by both sides, claims from the hold, late returns, two-way reviews.
select test.suite('handover_claims_reviews');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "hoverlister@example.test", "name": "Hana Over", "password_hash": "x"}') ->> 'id' as hl \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id = :'hl';
select app.api('account_register', '{"email": "hoverrenter@example.test", "name": "Remy Renter", "password_hash": "x"}') ->> 'id' as hr \gset
select app.api('account_register', '{"email": "otherlister@example.test", "name": "Olu Other", "password_hash": "x"}') ->> 'id' as ho \gset
select (app.api('listing_start', jsonb_build_object('account_id', :'hl')) ->> 'id') as tent \gset
select app.api('listing_save', jsonb_build_object('account_id', :'hl', 'id', :'tent', 'fields', jsonb_build_object('title', 'Four person tent with footprint', 'category_id', 'outdoor-camping', 'place_id', 'toronto', 'condition', 'good', 'price_day', '40',
  'description', 'Dome tent for four with a footprint, pegs and guy lines. Dried and packed after every trip.')));
select test.eq('a tent listing uses the Tent checklist', (app.checklist_for(:'tent')).name, 'Tent');
select test.ok('each unit gets a code', exists (select 1 from app.listing_unit where listing_id = :'tent' and n = 1 and code ~ '^[A-Z2-9]{8}$'));
select code as tcode from app.listing_unit where listing_id = :'tent' and n = 1 \gset
select test.eq('a lister''s own checklist reads one item per line, (photo) marks a photo', app.checklist_items(E'Zip works (photo)\nNo smell') -> 0 ->> 'photo', 'true');
-- a confirmed rental with a deposit hold
update app.listing set status = 'published' where id = :'tent';
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, deposit_cents, lister_earnings_cents)
  values ('AJ-HO-1', :'tent', :'hr', :'hl', current_date, current_date + 1, 'confirmed', 4000, 8000, 20000, 7200) returning id as rq \gset
insert into app.payment (reference, party_id, kind, status, amount_cents, intent_id) values ('AJ-HO-1', :'hr', 'hold', 'authorized', 20000, 'pi_test_hold') returning id as hold \gset
update app.rent_request set deposit_payment_id = :'hold' where id = :'rq';
select test.eq('the lister''s scan opens this rental''s pickup', app.api('unit_open', jsonb_build_object('account_id', :'hl', 'code', :'tcode')) ->> 'stage', 'pickup');
select test.throws('a code from another lister is refused', format($$select app.api('unit_open', '{"account_id": "%s", "code": "%s"}')$$, :'ho', :'tcode'), 'another lister');
select app.api('handover_get', jsonb_build_object('account_id', :'hl', 'id', :'rq', 'stage', 'pickup'));
select app.api('handover_save', jsonb_build_object('account_id', :'hl', 'id', :'rq', 'stage', 'pickup', 'results', '{"0": {"ok": true}, "1": {"ok": true}, "2": {"ok": true}, "3": {"ok": true}, "4": {"ok": true}}'::jsonb));
select test.throws('a required photo blocks the handover', format($$select app.api('handover_complete', '{"account_id": "%s", "id": "%s", "stage": "pickup"}')$$, :'hl', :'rq'), 'A photo for: Inner tent');
select app.api('handover_photo_add', jsonb_build_object('account_id', :'hl', 'id', :'rq', 'stage', 'pickup', 'item', 0, 'key', 'handover/t1.jpg', 'content_type', 'image/jpeg', 'bytes', 1000));
select test.eq('with the photo the lister''s pickup check marks the rental out', app.api('handover_complete', jsonb_build_object('account_id', :'hl', 'id', :'rq', 'stage', 'pickup')) ->> 'status', 'active');
select test.ok('the photo is visible to the renter and not to a stranger', (app.api('media_access', jsonb_build_object('key', 'handover/t1.jpg', 'account_id', :'hr')) ->> 'ok')::boolean
  and not (app.api('media_access', jsonb_build_object('key', 'handover/t1.jpg', 'account_id', :'ho')) ->> 'ok')::boolean);
-- the return: the fly is torn
select app.api('handover_save', jsonb_build_object('account_id', :'hl', 'id', :'rq', 'stage', 'return', 'results', '{"0": {"ok": false, "note": "Tear in the fly"}, "1": {"ok": true}, "2": {"ok": true}, "3": {"ok": true}, "4": {"ok": true}}'::jsonb));
select app.api('handover_photo_add', jsonb_build_object('account_id', :'hl', 'id', :'rq', 'stage', 'return', 'item', 0, 'key', 'handover/t2.jpg', 'content_type', 'image/jpeg', 'bytes', 1000));
select app.api('handover_complete', jsonb_build_object('account_id', :'hl', 'id', :'rq', 'stage', 'return')) as ret \gset
select test.eq('a failed return item that was fine at pickup is a finding', :'ret'::jsonb -> 'findings' ->> 0, 'Inner tent and fly, no tears');
select test.eq('and T&S hear about it', :'ret'::jsonb -> 'notices' -> 1 ->> 'code', 'staff_return_findings');
select app.api('claim_open', jsonb_build_object('account_id', :'hl', 'id', :'rq', 'kind', 'damage', 'amount', '120', 'description', 'The fly has a 20 cm tear on the door side, it was whole at pickup.')) ->> 'id' as cl \gset
select test.eq('the claim shows both photo sets side by side', jsonb_array_length(app.door(test.mk_staff('ClTs', 'trust_safety'), 'aal2', 'staff_read', 'claim', jsonb_build_object('id', :'cl')) -> 'handovers'), 2);
update app.rent_request set returned_at = now() - interval '3 days' where id = :'rq';
select app.api('tick_rentals', '{}');
select test.eq('an open claim keeps the rental and the hold', (select status from app.rent_request where id = :'rq'), 'returned');
select test.mk_staff('ClTs2', 'trust_safety') as ts \gset
select test.mk_staff('ClFin', 'finance') as fin \gset
select test.throws('the most from the hold is the deposit', format($$select app.door(%L, 'aal2', 'staff_do', 'claim_decide', '{"id": "%s", "approve": true, "amount": "250", "note": "Torn fly seen in both photo sets."}')$$, :'ts', :'cl'), 'amount asked');
select app.door(:'ts', 'aal2', 'staff_do', 'claim_decide', jsonb_build_object('id', :'cl', 'approve', true, 'amount', '100', 'note', 'Torn fly seen in the return photo, whole at pickup.'));
select test.throws('Trust and Safety do not capture', format($$select app.door(%L, 'aal2', 'staff_do', 'claim_capture', '{"id": "%s"}')$$, :'ts', :'cl'), 'role');
select test.eq('Finance captures within the limit from the hold', app.door(:'fin', 'aal2', 'staff_do', 'claim_capture', jsonb_build_object('id', :'cl')) ->> 'intent_id', 'pi_test_hold');
select test.eq('the capture tells the renter', app.api('claim_captured', jsonb_build_object('claim_id', :'cl')) -> 'notices' -> 0 ->> 'code', 'renter_extra_charge');
select test.eq('the rental closes and the lister keeps the claim', (select status || '/' || lister_earnings_cents from app.rent_request where id = :'rq'), 'closed/17200');
-- two-way reviews: sealed until both answer
select app.api('review_create', jsonb_build_object('account_id', :'hr', 'id', :'rq', 'rating', 5, 'body', 'Great tent, easy pickup.'));
select test.eq('the renter''s review waits for the lister', (select status from app.review where request_id = :'rq'), 'waiting');
select test.ok('the lister sees that a review waits, not what it says', app.api('review_state', jsonb_build_object('account_id', :'hl', 'id', :'rq')) -> 'listing_review' = '{"status": "waiting", "mine": false}'::jsonb);
select app.api('renter_review_create', jsonb_build_object('account_id', :'hl', 'id', :'rq', 'rating', 4, 'body', 'Returned on time.'));
select test.eq('both answered: both publish', (select w.status || '/' || x.status from app.review w join app.renter_review x using (request_id) where request_id = :'rq'), 'published/published');
-- late returns
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents)
  values ('AJ-HO-2', :'tent', :'hr', :'hl', (now() at time zone 'America/Toronto')::date - 5, (now() at time zone 'America/Toronto')::date - 4, 'active', 4000, 8000) returning id as late \gset
select test.ok('a late rental gets the first reminder', app.api('tick_trust', '{}') -> 'notices' @> '[{"code": "renter_late_return_first"}]');
update app.rent_request set late_first_at = now() - interval '1 day' where id = :'late';
select test.ok('then the final notice', app.api('tick_trust', '{}') -> 'notices' @> '[{"code": "renter_late_return_final"}]');
select test.ok('and a to do for Trust and Safety', exists (select 1 from app.todo where subject = 'late:' || :'late'));
select test.ok('the lister can claim the late days', (app.api('claim_view', jsonb_build_object('account_id', :'hl', 'id', :'late')) ->> 'late_days')::integer >= 4);
