-- ID checks at checkout: upload, review, the pay gate, the one-minute View link with its log, and the 90-day purge.
select test.suite('yp_ids');
update app.setting set value = 'true' where key = 'id_check_on';
update app.setting set value = 'false' where key = 'require_lister_approval';
select test.mk_staff('YiTs', 'trust_safety') as ts \gset
select test.mk_staff('YiFin', 'finance') as fin \gset
select app.api('account_register', '{"email": "yil@example.test", "name": "Ida Lists", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "yir@example.test", "name": "Rex Renter", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as lid \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('title', 'Projector with a pull-down screen', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', '35', 'description', 'Bright enough for a backyard movie night, with the cables and a carry case.')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'lid', 'listing/yi/' || replace(:'lid', '-', '') || '.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'l', 'id', :'lid'));
update app.listing set status = 'published', published_at = coalesce(published_at, now()) where id = :'lid';
select app.api('request_create', jsonb_build_object('slug', (select slug from app.listing where id = :'lid'), 'account_id', :'r', 'start', pg_temp.d(4), 'end', pg_temp.d(5))) ->> 'id' as q \gset
select app.api('request_answer', jsonb_build_object('account_id', :'l', 'id', :'q', 'action', 'accept'));

-- the pay gate and the rental page
select test.throws('no ID, no payment', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s"}')$$, :'r', :'q', repeat('a', 64)), 'Verify your ID');
select test.ok('the rental page asks for the ID', not (app.api('rental_money', jsonb_build_object('account_id', :'r', 'id', :'q')) #>> '{id,ok}')::boolean);
select test.ok('the lister''s view of the rental carries nothing about the ID', app.api('rental_money', jsonb_build_object('account_id', :'l', 'id', :'q')) -> 'id' = 'null'::jsonb);

-- upload and submit
select test.throws('a key outside the renter''s own folder is refused', format($$select app.api('id_add', '{"account_id": "%s", "side": "front", "key": "id/someoneelse/abc.jpg"}')$$, :'r'), 'not available');
select app.api('id_add', jsonb_build_object('account_id', :'r', 'side', 'front', 'key', 'id/' || replace(:'r', '-', '') || '/aaa111.jpg', 'content_type', 'image/jpeg'));
select test.throws('the selfie is asked for', format($$select app.api('id_submit', '{"account_id": "%s", "doc_kind": "passport"}')$$, :'r'), 'selfie');
select app.api('id_add', jsonb_build_object('account_id', :'r', 'side', 'selfie', 'key', 'id/' || replace(:'r', '-', '') || '/bbb222.jpg', 'content_type', 'image/jpeg'));
select test.eq('a replaced image comes back to be deleted', app.api('id_add', jsonb_build_object('account_id', :'r', 'side', 'selfie', 'key', 'id/' || replace(:'r', '-', '') || '/ccc333.jpg', 'content_type', 'image/jpeg')) ->> 'old_key',
  'id/' || replace(:'r', '-', '') || '/bbb222.jpg');
select test.throws('an expired ID is refused', format($$select app.api('id_submit', '{"account_id": "%s", "doc_kind": "passport", "expires_on": "2020-01-01"}')$$, :'r'), 'expired');
select app.api('id_submit', jsonb_build_object('account_id', :'r', 'doc_kind', 'drivers_licence', 'expires_on', pg_temp.d(400)));
select id as chk from app.id_check where account_id = :'r' \gset
select test.ok('it waits for Trust and Safety with a to do', (select status from app.id_check where id = :'chk') = 'pending' and exists (select 1 from app.todo where subject = 'id:' || :'chk' and role = 'trust_safety' and done_at is null));
select test.throws('while it is checked, payment waits', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s"}')$$, :'r', :'q', repeat('b', 64)), 'being checked');

-- the View button: one-minute link, logged, only reviewers
select test.throws('Finance cannot open an ID', format($$select app.door(%L, 'aal2', 'staff_do', 'id_view', '{"id": "%s", "token_sha256": "%s"}')$$, :'fin', :'chk', repeat('c', 64)), 'role');
select app.door(:'ts', 'aal2', 'staff_do', 'id_view', jsonb_build_object('id', :'chk', 'side', 'selfie', 'token_sha256', encode(sha256('view-1'), 'hex')));
select test.ok('the view is logged', exists (select 1 from app.audit_log where action = 'id.view' and subject = :'chk' and actor = :'ts'));
select test.eq('the link opens the image for the same person', app.api('id_view_open', jsonb_build_object('token_sha256', encode(sha256('view-1'), 'hex'), 'staff_id', :'ts')) ->> 'key', 'id/' || replace(:'r', '-', '') || '/ccc333.jpg');
select test.eq('not for anyone else', (app.api('id_view_open', jsonb_build_object('token_sha256', encode(sha256('view-1'), 'hex'), 'staff_id', :'fin')) ->> 'ok')::boolean, false);
update app.id_view set expires_at = now() - interval '1 second' where token_sha256 = encode(sha256('view-1'), 'hex');
select test.eq('and not after its minute', (app.api('id_view_open', jsonb_build_object('token_sha256', encode(sha256('view-1'), 'hex'), 'staff_id', :'ts')) ->> 'ok')::boolean, false);
select test.ok('the staff list never carries an image key', app.door(:'ts', 'aal2', 'staff_read', 'id_checks', '{}')::text not like '%ccc333%');

-- the decision
select test.throws('a refusal needs a reason', format($$select app.door(%L, 'aal2', 'staff_do', 'id_decide', '{"id": "%s", "action": "reject"}')$$, :'ts', :'chk'), 'Say why');
select app.door(:'ts', 'aal2', 'staff_do', 'id_decide', jsonb_build_object('id', :'chk', 'action', 'approve')) as dec \gset
select test.ok('approved: the renter is emailed, it is good until the ID expires at the latest, and the purge is set for 90 days', :'dec'::jsonb #>> '{notices,0,code}' = 'id_check_approved'
  and (select valid_until <= (now() at time zone 'America/Toronto')::date + 400 and purge_after::date = (now() + interval '90 days')::date from app.id_check where id = :'chk'));
select test.ok('the renter can pay now', app.api('pay_begin', jsonb_build_object('account_id', :'r', 'id', :'q', 'token_sha256', encode(sha256('yi-pay-ok'), 'hex'))) ->> 'payreq_id' is not null);
select test.throws('a reviewed ID opens only during a booked or live rental or an open claim', format($$select app.door(%L, 'aal2', 'staff_do', 'id_view', '{"id": "%s", "token_sha256": "%s"}')$$, :'ts', :'chk', repeat('e', 64)), 'booked or live rental');
update app.rent_request set status = 'confirmed' where id = :'q';
select test.ok('during the rental it opens again', (app.door(:'ts', 'aal2', 'staff_do', 'id_view', jsonb_build_object('id', :'chk', 'token_sha256', repeat('f', 64))) ->> 'ok')::boolean);

-- the purge after 90 days: images go, the record stays with the date
update app.id_check set purge_after = now() - interval '1 minute' where id = :'chk';
select test.ok('the purge lists its images', app.api('id_purge_due') @> jsonb_build_array(jsonb_build_object('id', :'chk')));
select app.api('id_purged', jsonb_build_object('ids', jsonb_build_array(:'chk')));
select test.ok('removed: no keys left, still approved, with the removal date', (select front_key is null and selfie_key is null and status = 'approved' and purged_at is not null from app.id_check where id = :'chk')
  and app.door(:'ts', 'aal2', 'staff_read', 'id_checks', '{}') -> 'rows' @> jsonb_build_array(jsonb_build_object('id', :'chk', 'viewable', false)));
select test.throws('after the purge, View says when they went', format($$select app.door(%L, 'aal2', 'staff_do', 'id_view', '{"id": "%s", "token_sha256": "%s"}')$$, :'ts', :'chk', repeat('9', 64)), 'were removed on');
select test.ok('the renter sees the removal date too', app.api('id_mine', jsonb_build_object('account_id', :'r')) #>> '{current,removed_on}' is not null);
-- an upload never sent is removed after the keeping period as well
select app.api('id_add', jsonb_build_object('account_id', :'l', 'side', 'front', 'key', 'id/' || replace(:'l', '-', '') || '/ddd444.jpg', 'content_type', 'image/jpeg'));
update app.id_check set created_at = now() - interval '91 days' where account_id = :'l';
select test.ok('an unsent upload is purged after the period', app.api('id_purge_due') @> jsonb_build_array(jsonb_build_object('keys', jsonb_build_array('id/' || replace(:'l', '-', '') || '/ddd444.jpg'))));
select app.api('id_purged', jsonb_build_object('ids', (select jsonb_agg(id) from app.id_check where account_id = :'l')));
update app.setting set value = 'true' where key = 'id_check_on';
