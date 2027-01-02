-- R2 rentals: the quote, units and blocks, closed days, hourly rentals, offers, instant book, the life of a rental,
-- messages, commission per category, fee privacy and reviews.
select test.suite('rentals');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "r2lister@example.test", "name": "Lola Lister", "password_hash": "x"}') ->> 'id' as lister \gset
select app.api('account_register', '{"email": "r2renter@example.test", "name": "Remy Renter", "password_hash": "x"}') ->> 'id' as renter \gset
select app.api('account_register', '{"email": "r2other@example.test", "name": "Omar Other", "password_hash": "x"}') ->> 'id' as other \gset
update app.account set email_verified_at = now() where id in (:'lister', :'renter', :'other');
select test.mk_staff('Fay', 'finance') as fay \gset
select test.mk_staff('Sid', 'support') as sid \gset
select test.mk_staff('Tia', 'trust_safety') as tia \gset
create function pg_temp.mk_listing(p_lister uuid, p_title text, p_cat text, p_price text) returns text language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', p_cat, 'place_id', 'toronto', 'condition', 'good', 'price_day', p_price, 'description', 'Clean, complete and ready to use for a weekend job or a trip away.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/r2/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  return app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v)) ->> 'slug';
end $$;
select pg_temp.mk_listing(:'lister', 'Folding chairs set of ten', 'party-events', '20') as chairs \gset
select pg_temp.mk_listing(:'lister', 'Camp stove two burner', 'outdoor-camping', '100') as stove \gset
select pg_temp.mk_listing(:'lister', 'Orbital sander with dust bag', 'tools', '100') as sander \gset
select id as chairs_id from app.listing where slug = :'chairs' \gset
select id as stove_id from app.listing where slug = :'stove' \gset
select id as sander_id from app.listing where slug = :'sander' \gset
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;

-- the quote: subtotal, service fee, tax on the fee, total; the public quote never shows the lister's side
select app.api('quote', jsonb_build_object('slug', :'chairs', 'start', pg_temp.d(10), 'end', pg_temp.d(12))) as q \gset
select test.eq('3 days at 20 dollars: 60, a 10 percent fee, 13 percent tax on the fee', (:'q'::jsonb ->> 'subtotal_cents') || '/' || (:'q'::jsonb ->> 'renter_fee_cents') || '/' || (:'q'::jsonb ->> 'tax_cents') || '/' || (:'q'::jsonb ->> 'total_cents'), '6000/600/78/6678');
select test.ok('the public quote carries no commission and no lister earnings', not (:'q'::jsonb ? 'commission_cents') and not (:'q'::jsonb ? 'lister_earnings_cents') and not (:'q'::jsonb ? 'commission_bps'));

-- YP-06 commission per category, per-lister override, a minimum; paid rentals keep their rate
select app.door(:'fay', 'aal2', 'staff_do', 'commission_set', '{"category": "outdoor-camping", "percent": "8"}');
select app.door(:'fay', 'aal2', 'staff_do', 'commission_set', '{"category": "tools", "percent": "12"}');
select test.throws('commission is for Finance and Admin', format($$select app.door(%L, 'aal2', 'staff_do', 'commission_set', '{"category": "tools", "percent": "1"}')$$, :'sid'), 'role cannot');
select app.api('request_create', jsonb_build_object('slug', :'stove', 'account_id', :'renter', 'start', pg_temp.d(10), 'end', pg_temp.d(10))) ->> 'id' as rq_stove \gset
select app.api('request_create', jsonb_build_object('slug', :'sander', 'account_id', :'renter', 'start', pg_temp.d(10), 'end', pg_temp.d(10))) ->> 'id' as rq_sander \gset
select test.eq('camping at 8 percent: the lister keeps 92.00 of 100.00', (select lister_earnings_cents from app.rent_request where id = :'rq_stove'), 9200);
select test.eq('tools at 12 percent: the lister keeps 88.00 of 100.00', (select lister_earnings_cents from app.rent_request where id = :'rq_sander'), 8800);
select app.door(:'fay', 'aal2', 'staff_do', 'commission_set', jsonb_build_object('account', :'lister', 'percent', '5'));
select app.api('request_create', jsonb_build_object('slug', :'stove', 'account_id', :'other', 'start', pg_temp.d(20), 'end', pg_temp.d(20))) ->> 'id' as rq_over \gset
select test.eq('an override of 5 percent applies to that lister', (select lister_earnings_cents from app.rent_request where id = :'rq_over'), 9500);
select test.eq('and changes nothing on a rental already priced', (select lister_earnings_cents from app.rent_request where id = :'rq_stove'), 9200);
select app.door(:'fay', 'aal2', 'staff_do', 'commission_set', jsonb_build_object('account', :'lister', 'percent', ''));
select test.eq('clearing the override goes back to the category rate', app.commission_bps_for(:'lister', 'tools'), 1200);

-- fee privacy: each side's view
select test.eq('the lister view has no renter fee, tax or total column', (select count(*) from information_schema.columns where table_schema = 'app' and table_name = 'v_request_for_lister' and column_name in ('renter_fee_cents', 'tax_cents', 'total_cents', 'deposit_cents')), 0::bigint);
select test.eq('the renter view has no commission or earnings column', (select count(*) from information_schema.columns where table_schema = 'app' and table_name = 'v_request_for_renter' and column_name ~ 'commission|earnings'), 0::bigint);
select test.eq('neither view has a contact column', (select count(*) from information_schema.columns where table_schema = 'app' and table_name like 'v_request_for_%' and column_name ~ 'email|phone|address|postal'), 0::bigint);
select test.ok('the lister reads their own rate, the renter does not', (app.api('request_view', jsonb_build_object('account_id', :'lister', 'id', :'rq_stove')) #>> '{request,commission_cents}') = '800'
  and not (app.api('request_view', jsonb_build_object('account_id', :'renter', 'id', :'rq_stove')) -> 'request') ? 'commission_cents');

-- YP-10 units and the low-units alert
select app.api('listing_rental_set', jsonb_build_object('account_id', :'lister', 'id', :'chairs_id', 'fields', '{"units": "3", "low_units_alert": "1"}'::jsonb));
select app.api('request_create', jsonb_build_object('slug', :'chairs', 'account_id', :'renter', 'start', pg_temp.d(30), 'end', pg_temp.d(31))) ->> 'id' as u1 \gset
select app.api('request_create', jsonb_build_object('slug', :'chairs', 'account_id', :'other', 'start', pg_temp.d(31), 'end', pg_temp.d(32))) ->> 'id' as u2 \gset
select app.api('account_register', '{"email": "r2third@example.test", "name": "Thea Third", "password_hash": "x"}') ->> 'id' as third \gset
select app.api('account_register', '{"email": "r2fourth@example.test", "name": "Finn Fourth", "password_hash": "x"}') ->> 'id' as fourth \gset
select app.api('request_create', jsonb_build_object('slug', :'chairs', 'account_id', :'third', 'start', pg_temp.d(31), 'end', pg_temp.d(31))) ->> 'id' as u3 \gset
select app.api('request_create', jsonb_build_object('slug', :'chairs', 'account_id', :'fourth', 'start', pg_temp.d(31), 'end', pg_temp.d(31))) ->> 'id' as u4 \gset
select test.ok('the first accept sends no low-units alert', (app.api('request_answer', jsonb_build_object('account_id', :'lister', 'id', :'u1', 'action', 'accept')) ->> 'low_units') is null);
select test.ok('dropping to the threshold sends one alert', (app.api('request_answer', jsonb_build_object('account_id', :'lister', 'id', :'u2', 'action', 'accept')) #>> '{low_units,free}') = '1');
select test.ok('not one per booking', (app.api('request_answer', jsonb_build_object('account_id', :'lister', 'id', :'u3', 'action', 'accept')) ->> 'low_units') is null);
select test.throws('3 units accept 3 overlapping rentals and refuse the 4th', format($$select app.api('request_answer', '{"account_id": "%s", "id": "%s", "action": "accept"}')$$, :'lister', :'u4'), 'Not enough are available');
select app.api('account_register', '{"email": "r2fifth@example.test", "name": "Faye Fifth", "password_hash": "x"}') ->> 'id' as fifth \gset
select test.throws('a new request for more than is free is refused', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s", "units": "2"}')$$, :'chairs', :'fifth', pg_temp.d(31), pg_temp.d(31)), 'Not enough are available');
select test.eq('free units by day are public', (select (d ->> 'free')::integer from jsonb_array_elements(app.api('availability', jsonb_build_object('slug', :'chairs', 'from', pg_temp.d(31), 'days', 1)) -> 'days') d), 0);
select app.api('block_set', jsonb_build_object('account_id', :'lister', 'listing_id', :'chairs_id', 'start', pg_temp.d(40), 'end', pg_temp.d(41), 'units', '1')) ->> 'id' as blk \gset
select test.eq('blocking 1 unit leaves 2', (select app.units_free(l, pg_temp.d(40)::date, pg_temp.d(41)::date) from app.listing l where id = :'chairs_id'), 2);
select test.throws('another lister cannot block this listing', format($$select app.api('block_set', '{"account_id": "%s", "listing_id": "%s", "start": "%s", "end": "%s"}')$$, :'other', :'chairs_id', pg_temp.d(40), pg_temp.d(41)), 'not found');
select test.throws('a block cannot take days a rental holds', format($$select app.api('block_set', '{"account_id": "%s", "listing_id": "%s", "start": "%s", "end": "%s", "units": "1"}')$$, :'lister', :'chairs_id', pg_temp.d(31), pg_temp.d(31)), 'already holds');

-- YP-09 closed days: a rental across a closed Sunday; pickup on a closed day is refused with the next open day
select (current_date + ((5 - extract(dow from current_date)::integer + 7) % 7) + 49)::text as fri \gset
select app.api('closed_day_set', jsonb_build_object('account_id', :'lister', 'kind', 'weekday', 'weekday', 0));
select test.eq('Friday to Monday with Sunday closed is charged 3 days', (app.api('quote', jsonb_build_object('slug', :'sander', 'start', :'fri', 'end', (:'fri'::date + 3)::text)) ->> 'billable_days')::integer, 3);
update app.setting set value = 'false' where key = 'skip_closed_days';
select test.eq('and 4 days when closed days are charged', (app.api('quote', jsonb_build_object('slug', :'sander', 'start', :'fri', 'end', (:'fri'::date + 3)::text)) ->> 'billable_days')::integer, 4);
update app.setting set value = 'true' where key = 'skip_closed_days';
select test.throws('a pickup on a closed day is refused and names the next open day', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'sander', :'other', (:'fri'::date + 2)::text, (:'fri'::date + 3)::text), 'next open day is Monday');
select test.lives('an Admin closes a holiday for the whole marketplace', format($$select app.door(%L, 'aal2', 'admin_do', 'closed_day_set', '{"kind": "date", "start": "%s"}')$$, test.mk_staff('Ana', 'admin'), (:'fri'::date + 7)::text));
select test.ok('and it closes every listing that day', (select app.is_closed(l, :'fri'::date + 7) from app.listing l where id = :'stove_id'));
delete from app.closed_day;

-- YP-08 hourly rentals and time slots
select test.throws('hourly needs a price and hours', format($$select app.api('listing_rental_set', '{"account_id": "%s", "id": "%s", "fields": {"rent_mode": "hourly"}}')$$, :'lister', :'sander_id'), 'price per hour');
select app.api('listing_rental_set', jsonb_build_object('account_id', :'lister', 'id', :'sander_id', 'fields', jsonb_build_object('rent_mode', 'hourly', 'price_hour', '15', 'slot_minutes', '60',
  'open_hours', '{"0": [540, 1080], "1": [540, 1080], "2": [540, 1080], "3": [540, 1080], "4": [540, 1080], "5": [540, 1080], "6": [540, 1080]}'::jsonb)));
select app.api('request_create', jsonb_build_object('slug', :'sander', 'account_id', :'other', 'start', pg_temp.d(15), 'start_time', '10:00', 'hours', '3')) as h1 \gset
select test.eq('3 hours at 15 dollars is 45.00', (:'h1'::jsonb ->> 'subtotal_cents')::integer, 4500);
select app.api('request_answer', jsonb_build_object('account_id', :'lister', 'id', :'h1'::jsonb ->> 'id', 'action', 'accept'));
select test.throws('booking 10:00 to 13:00 blocks those hours for others', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "start_time": "12:00", "hours": "2"}')$$, :'sander', :'third', pg_temp.d(15)), 'already taken');
select test.lives('a slot after it is free', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "start_time": "13:00", "hours": "2"}')$$, :'sander', :'third', pg_temp.d(15)));
select test.throws('a time outside the opening hours is refused', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "start_time": "17:00", "hours": "2"}')$$, :'sander', :'fourth', pg_temp.d(15)), 'outside the hours');
select test.throws('a start off the slot grid is refused', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "start_time": "10:30", "hours": "1"}')$$, :'sander', :'fourth', pg_temp.d(16)), 'blocks of 60');
select test.throws('a daily request on an hourly-only listing is refused', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'sander', :'fourth', pg_temp.d(16), pg_temp.d(17)), 'by the hour');
select test.eq('the hourly price is capped by the day price', (app.api('quote', jsonb_build_object('slug', :'sander', 'start', pg_temp.d(16), 'hours', '9')) ->> 'subtotal_cents')::integer, 10000);
update app.setting set value = 'false' where key = 'hourly_cap_daily';
select test.eq('and is hours times the rate without the cap', (app.api('quote', jsonb_build_object('slug', :'sander', 'start', pg_temp.d(16), 'hours', '9')) ->> 'subtotal_cents')::integer, 13500);
update app.setting set value = 'true' where key = 'hourly_cap_daily';

-- offers: the lister counters, the units are held, the renter accepts; a second request for those days sees the conflict
select app.api('request_create', jsonb_build_object('slug', :'stove', 'account_id', :'third', 'start', pg_temp.d(60), 'end', pg_temp.d(61))) ->> 'id' as o1 \gset
select test.throws('an offer changes something', format($$select app.api('request_offer', '{"account_id": "%s", "id": "%s"}')$$, :'lister', :'o1'), 'Change the days or the price');
select app.api('request_offer', jsonb_build_object('account_id', :'lister', 'id', :'o1', 'start', pg_temp.d(62), 'end', pg_temp.d(63), 'price', '150', 'note', 'Those days work better. Text me at 416 555 0145')) as off \gset
select test.ok('the offer carries the new days and price, and hides contact details', :'off'::jsonb ->> 'status' = 'offered' and (:'off'::jsonb ->> 'subtotal_cents')::integer = 15000
  and (select note from app.rent_offer where request_id = :'o1') like '%[hidden]%');
select app.api('request_offer', jsonb_build_object('account_id', :'lister', 'id', :'o1', 'price', '140'));
select app.api('request_offer', jsonb_build_object('account_id', :'lister', 'id', :'o1', 'price', '150'));
select test.eq('one open offer per request: a new version takes the place of the last one', (select count(*) from app.rent_offer where request_id = :'o1' and status = 'open'), 1::bigint);
select test.throws('an open offer holds the days', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'stove', :'fourth', pg_temp.d(63), pg_temp.d(64)), 'already booked');
select test.throws('only the renter answers the offer', format($$select app.api('request_offer_answer', '{"account_id": "%s", "id": "%s", "accept": true}')$$, :'other', :'o1'), 'not found');
select app.api('request_offer_answer', jsonb_build_object('account_id', :'third', 'id', :'o1', 'accept', true)) as oa \gset
select test.ok('the renter accepts: the rental is accepted at the offered price', :'oa'::jsonb ->> 'status' = 'accepted' and (select subtotal_cents = 15000 and start_date = pg_temp.d(62)::date and total_cents = 15000 + 1500 + 195 from app.rent_request where id = :'o1'));
select app.api('request_create', jsonb_build_object('slug', :'stove', 'account_id', :'fourth', 'start', pg_temp.d(70), 'end', pg_temp.d(70))) ->> 'id' as o2 \gset
select app.api('request_offer', jsonb_build_object('account_id', :'lister', 'id', :'o2', 'price', '80'));
update app.rent_offer set expires_at = now() - interval '1 minute' where request_id = :'o2';
select test.throws('an expired offer cannot be accepted', format($$select app.api('request_offer_answer', '{"account_id": "%s", "id": "%s", "accept": true}')$$, :'fourth', :'o2'), 'expired');
select app.api('tick_rentals') as tk \gset
select test.ok('the tick expires it, frees the days and tells the renter', (select status from app.rent_request where id = :'o2') = 'expired' and :'tk'::jsonb #>> '{notices,0,code}' = 'rent_offer_expired'
  and (select app.units_free(l, pg_temp.d(70)::date, pg_temp.d(70)::date) from app.listing l where id = :'stove_id') = 1);

-- the life of a rental, messages, and the review (YP-14)
select app.api('request_answer', jsonb_build_object('account_id', :'lister', 'id', :'rq_stove', 'action', 'accept'));
select app.door(:'sid', 'aal2', 'ops_do', 'request_confirm', jsonb_build_object('id', :'rq_stove'));
select app.api('request_answer', jsonb_build_object('account_id', :'lister', 'id', :'rq_sander', 'action', 'decline'));
update app.rent_request set status = 'confirmed', start_date = current_date, end_date = current_date where id = :'rq_stove';
select test.ok('both sides message on a confirmed rental, with contact details hidden', (app.api('request_reply', jsonb_build_object('account_id', :'lister', 'id', :'rq_stove', 'body', 'See you at 9. My cell is 416 555 0146')) ->> 'message') like '%[hidden]%'
  and (app.api('request_reply', jsonb_build_object('account_id', :'renter', 'id', :'rq_stove', 'body', 'Thanks')) ->> 'from') = 'renter');
select test.throws('a stranger cannot write on it', format($$select app.api('request_reply', '{"account_id": "%s", "id": "%s", "body": "hi"}')$$, :'other', :'rq_stove'), 'not found');
select test.throws('a review waits for the rental to finish', format($$select app.api('review_create', '{"account_id": "%s", "id": "%s", "rating": "5"}')$$, :'renter', :'rq_stove'), 'once it is finished');
select test.throws('only the lister or staff mark it picked up', format($$select app.api('request_mark', '{"account_id": "%s", "id": "%s", "what": "picked_up"}')$$, :'renter', :'rq_stove'), 'not found');
select app.api('request_mark', jsonb_build_object('account_id', :'lister', 'id', :'rq_stove', 'what', 'picked_up'));
select test.throws('a rental that is out cannot be picked up again', format($$select app.api('request_mark', '{"account_id": "%s", "id": "%s", "what": "picked_up"}')$$, :'lister', :'rq_stove'), 'Only a confirmed');
select app.door(:'tia', 'aal2', 'ops_do', 'request_mark', jsonb_build_object('id', :'rq_stove', 'what', 'returned'));
select test.eq('returned', (select status from app.rent_request where id = :'rq_stove'), 'returned');
select test.eq('it stays open during the return window', jsonb_array_length(app.api('tick_rentals') -> 'notices'), 0);
update app.rent_request set returned_at = now() - interval '49 hours' where id = :'rq_stove';
select app.api('tick_rentals') as tc \gset
select test.ok('after the window it closes: the renter is asked for a review, the lister told what they earned', (select status from app.rent_request where id = :'rq_stove') = 'closed'
  and (select count(*) from jsonb_array_elements(:'tc'::jsonb -> 'notices') n where n ->> 'code' in ('renter_review_request', 'lister_rental_completed')) = 2);
select test.throws('a rating is 1 to 5', format($$select app.api('review_create', '{"account_id": "%s", "id": "%s", "rating": "9"}')$$, :'renter', :'rq_stove'), '1 to 5');
select test.throws('only the renter of the rental reviews it', format($$select app.api('review_create', '{"account_id": "%s", "id": "%s", "rating": "5"}')$$, :'other', :'rq_stove'), 'not found');
select app.api('review_create', jsonb_build_object('account_id', :'renter', 'id', :'rq_stove', 'rating', '5', 'body', 'Great stove. Reach me at remy@example.test')) ->> 'id' as rev \gset
select test.throws('once', format($$select app.api('review_create', '{"account_id": "%s", "id": "%s", "rating": "4"}')$$, :'renter', :'rq_stove'), 'already reviewed');
select test.ok('the review hides contact details', (select body from app.review where id = :'rev') like '%[hidden]%');
select app.api('review_reply', jsonb_build_object('account_id', :'lister', 'id', :'rev', 'body', 'Thank you, Remy.'));
select test.throws('the lister replies once', format($$select app.api('review_reply', '{"account_id": "%s", "id": "%s", "body": "again"}')$$, :'lister', :'rev'), 'already replied');
-- two-way reviews (R3): the renter's review shows once the lister has rated the renter
select app.api('renter_review_create', jsonb_build_object('account_id', :'lister', 'id', :'rq_stove', 'rating', '5'));
select test.ok('one review shows without rating markup (the minimum is 3)', (app.rating_of(:'stove_id', null) ->> 'count')::integer = 1 and not (app.rating_of(:'stove_id', null) ->> 'markup')::boolean
  and (app.reviews_json(:'stove_id', null) #>> '{0,by}') = 'Remy' and (app.reviews_json(:'stove_id', null) #>> '{0,reply}') = 'Thank you, Remy.');
select test.throws('hiding a review is for Trust and Safety and Admin', format($$select app.door(%L, 'aal2', 'staff_do', 'review_hide', '{"id": "%s"}')$$, :'sid', :'rev'), 'role cannot');
select app.door(:'tia', 'aal2', 'staff_do', 'review_hide', jsonb_build_object('id', :'rev'));
select test.eq('a hidden review no longer counts', (app.rating_of(:'stove_id', null) ->> 'count')::integer, 0);
select app.door(:'tia', 'aal2', 'staff_do', 'review_hide', jsonb_build_object('id', :'rev', 'hide', false));

-- instant book: only with the switch on and a verified repeat renter
select app.api('listing_rental_set', jsonb_build_object('account_id', :'lister', 'id', :'stove_id', 'fields', '{"instant_book": true}'::jsonb));
select test.eq('a first-time renter still sends a request', app.api('request_create', jsonb_build_object('slug', :'stove', 'account_id', :'fourth', 'start', pg_temp.d(80), 'end', pg_temp.d(80))) ->> 'status', 'new');
select test.eq('a verified repeat renter books at once', app.api('request_create', jsonb_build_object('slug', :'stove', 'account_id', :'renter', 'start', pg_temp.d(82), 'end', pg_temp.d(82))) ->> 'status', 'accepted');
select test.eq('a listing without the switch never books at once', app.api('request_create', jsonb_build_object('slug', :'chairs', 'account_id', :'renter', 'start', pg_temp.d(84), 'end', pg_temp.d(84))) ->> 'status', 'new');

-- reminders
update app.rent_request set status = 'confirmed', start_date = (now() at time zone 'America/Toronto')::date + 1, end_date = (now() at time zone 'America/Toronto')::date + 1, start_at = now() + interval '5 hours', end_at = now() + interval '7 hours' where id = (:'h1'::jsonb ->> 'id')::uuid;
select test.eq('both sides are reminded of a pickup once', (select count(*) from jsonb_array_elements(app.api('tick_rentals') -> 'notices') n where n ->> 'code' = 'rental_pickup_soon'), 2::bigint);
select test.eq('not twice', (select count(*) from jsonb_array_elements(app.api('tick_rentals') -> 'notices') n where n ->> 'code' = 'rental_pickup_soon'), 0::bigint);
select test.eq('the hub sees an out rental as active and a closed one as done', app.status_group('active') || ',' || app.status_group('closed') || ',' || app.status_group('offered'), 'active,done,waiting');
