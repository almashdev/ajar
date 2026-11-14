-- Release 44 port (0022): Sales reads only their own leads; which listings are free for given dates; the lister's
-- rental history with owner-safe fields only (a cancellation listed only for a kept charge); photos record their standard.
select test.suite('r44 port');
update app.setting set value = 'false' where key = 'require_lister_approval';
select test.mk_staff('Mia', 'marketing') as mia \gset
select test.mk_staff('Max', 'marketing') as max \gset
select test.mk_staff('Sue', 'support') as sue \gset
select app.api('lead_create', '{"name": "Lee One", "email": "lee1@example.test", "form": "contact", "dedupe": "r44a"}') ->> 'id' as l1 \gset
select app.api('lead_create', '{"name": "Lee Two", "email": "lee2@example.test", "form": "contact", "dedupe": "r44b"}') ->> 'id' as l2 \gset
update app.lead set owner_id = :'mia', phone = '+15550100601' where id = :'l1';
update app.lead set owner_id = :'max' where id = :'l2';
select test.eq('Sales sees only their own leads', (select string_agg(x ->> 'name', ',') from jsonb_array_elements(app.door(:'mia', 'aal2', 'staff_read', 'leads', '{}')) x where x ->> 'name' like 'Lee %'), 'Lee One');
select test.eq('Support sees every lead', (select count(*) from jsonb_array_elements(app.door(:'sue', 'aal2', 'staff_read', 'leads', '{}')) x where x ->> 'name' like 'Lee %'), 2::bigint);
select test.ok('another person''s lead does not open for Sales', app.door(:'mia', 'aal2', 'staff_read', 'lead', jsonb_build_object('id', :'l2')) is null);
select test.throws('nor takes a note', format($$select app.door(%L, 'aal2', 'staff_do', 'lead_note', '{"id": "%s", "text": "hi"}')$$, :'mia', :'l2'), 'not found');
select test.throws('nor a status change', format($$select app.door(%L, 'aal2', 'staff_do', 'lead_status', '{"id": "%s", "status": "won"}')$$, :'mia', :'l2'), 'not found');
select test.throws('Sales cannot give leads out', format($$select app.door(%L, 'aal2', 'staff_do', 'lead_assign', '{"id": "%s"}')$$, :'mia', :'l2'), 'given out');
select test.ok('their own lead takes a note', (app.door(:'mia', 'aal2', 'staff_do', 'lead_note', jsonb_build_object('id', :'l1', 'text', 'Called back')) ->> 'ok')::boolean);
select test.eq('the hub list for a Sales actor is only theirs', (select count(*) from jsonb_array_elements(app.api('int_leads', jsonb_build_object('limit', 50, 'only_owner', :'mia'))) x where x ->> 'name' like 'Lee %'), 1::bigint);
select test.ok('and the hub read of another person''s lead is empty', app.api('int_lead', jsonb_build_object('id', :'l2', 'only_owner', :'mia')) is null);
select test.eq('a Call reads the number by id for the person asking', app.door(:'mia', 'aal2', 'staff_read', 'call_target', jsonb_build_object('kind', 'lead', 'id', :'l1')) ->> 'name', 'Lee One');
select test.throws('never another person''s lead', format($$select app.door(%L, 'aal2', 'staff_read', 'call_target', '{"kind": "lead", "id": "%s"}')$$, :'mia', :'l2'), 'no phone number');

-- which listings are free
select app.api('account_register', '{"email": "r44lister@example.test", "name": "Lu Lister", "password_hash": "x"}') ->> 'id' as lister \gset
select app.api('account_register', '{"email": "r44renter@example.test", "name": "Ren Renter", "password_hash": "x"}') ->> 'id' as renter \gset
update app.account set email_verified_at = now() where id in (:'lister', :'renter');
create function pg_temp.mk(p_lister uuid, p_title text) returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', '30',
    'description', 'Clean, complete and ready to use. Comes with everything shown in the photos, checked before every rental.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/r44/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v));
  return v;
end $$;
select pg_temp.mk(:'lister', 'Pressure washer r44 free') as free_id \gset
select pg_temp.mk(:'lister', 'Tile saw r44 blocked') as blocked_id \gset
insert into app.listing_block (listing_id, start_date, end_date, units) values (:'blocked_id', current_date + 10, current_date + 12, 1);
select app.door(:'sue', 'aal2', 'staff_read', 'availability', jsonb_build_object('from', current_date + 10, 'to', current_date + 11)) as av \gset
select test.eq('a free listing reads free', (select x ->> 'free' from jsonb_array_elements(:'av'::jsonb) x where x ->> 'id' = :'free_id'), 'true');
select test.eq('a blocked one says why', (select x ->> 'reason' from jsonb_array_elements(:'av'::jsonb) x where x ->> 'id' = :'blocked_id'), 'blocked');
select test.eq('and when it is free next for the same length', (select x ->> 'next_free' from jsonb_array_elements(:'av'::jsonb) x where x ->> 'id' = :'blocked_id'), (current_date + 13)::text);
select test.throws('a return before the pickup is refused', format($$select app.door(%L, 'aal2', 'staff_read', 'availability', '{"from": "2026-12-10", "to": "2026-12-01"}')$$, :'sue'), 'on or after');

-- the lister's rental history
insert into app.rent_request (listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, commission_bps, commission_cents, lister_earnings_cents, number)
values (:'free_id', :'renter', :'lister', current_date - 20, current_date - 18, 'closed', 3000, 9000, 1000, 900, 8100, 'AJ-R44-1'),
       (:'free_id', :'renter', :'lister', current_date - 10, current_date - 9, 'cancelled', 3000, 6000, 1000, 600, 5400, 'AJ-R44-2'),
       (:'free_id', :'renter', :'lister', current_date - 8, current_date - 7, 'cancelled', 3000, 6000, 1000, 600, 5400, 'AJ-R44-3'),
       (:'free_id', :'renter', :'lister', current_date + 5, current_date + 6, 'new', 3000, 6000, 1000, 600, 5400, 'AJ-R44-4');
insert into app.payment (reference, kind, method, status, amount_cents, captured_cents, recorded_by) values ('AJ-R44-3', 'manual', 'etransfer', 'succeeded', 2000, 2000, :'sue');
select app.api('rental_history', jsonb_build_object('account_id', :'lister')) as h \gset
select test.eq('completed rentals and a cancellation with a kept charge are listed; a request and a cancellation with nothing kept are not',
  (select string_agg(x ->> 'number', ',' order by x ->> 'number') from jsonb_array_elements(:'h'::jsonb -> 'rows') x), 'AJ-R44-1,AJ-R44-3');
select test.eq('the cancellation counts only what was kept, less the commission', (select (x ->> 'earnings_cents')::int from jsonb_array_elements(:'h'::jsonb -> 'rows') x where x ->> 'number' = 'AJ-R44-3'), 1800);
select test.eq('the totals count every rental in the list', (:'h'::jsonb ->> 'earnings_cents')::int, 9900);
select test.ok('no renter detail is ever in it', :'h'::text not like '%Ren Renter%' and :'h'::text not like '%r44renter%');
select test.eq('another lister sees none of it', jsonb_array_length(app.api('rental_history', jsonb_build_object('account_id', :'renter')) -> 'rows'), 0);

-- photos and their standard
update app.setting set value = '1' where key = 'photo_standard';
select test.ok('a photo made before the standard is due to be made again from its original', exists (select 1 from jsonb_array_elements(app.photo_redo_due(100)) x where x ->> 'listing_id' = :'free_id'));
update app.listing_photo set made_standard = 1 where listing_id = :'free_id';
select test.ok('and not once it is made under it', not exists (select 1 from jsonb_array_elements(app.photo_redo_due(100)) x where x ->> 'listing_id' = :'free_id'));
update app.setting set value = '0' where key = 'photo_standard';
