-- 0223 a typed rental price is checked (REQ-112): staff need an Admin far below the agreed price, a lister is asked once.
select test.suite('price guard');
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'rental_terms_required', 'skip_closed_days');
select app.api('account_register', '{"email": "pglister@example.test", "name": "Gil Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "pgrenter@example.test", "name": "Gem Renter", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
select test.mk_staff('PgAdm', 'admin') as adm \gset
select test.mk_staff('PgSup', 'support') as sup \gset
create function pg_temp.d(n integer) returns date language sql as $$ select (now() at time zone 'America/Toronto')::date + n $$;
-- a listing at $50 a day and a request for some days of it
select app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id' as li \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'li', 'fields', jsonb_build_object('title', 'Studio mixing desk', 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', '50', 'description', 'Clean, complete and ready to use for a gig or a week of practice.')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'li', 'listing/pg/desk.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'l', 'id', :'li')) ->> 'slug' as slug \gset
update app.listing set instant_book = false where id = :'li';
create function pg_temp.ask(p_slug text, r uuid, p_day integer) returns uuid language sql as $$ select (app.api('request_create', jsonb_build_object('slug', p_slug, 'account_id', r, 'start', pg_temp.d(p_day), 'end', pg_temp.d(p_day + 3))) ->> 'id')::uuid $$;
create function pg_temp.offer(l uuid, q uuid, x jsonb) returns jsonb language sql as $$ select app.api('request_offer', jsonb_build_object('account_id', l, 'id', q) || x) $$;
create function pg_temp.change(s uuid, q uuid, x jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'ops_do', 'request_change', jsonb_build_object('id', q) || x) $$;
create function pg_temp.sub(q uuid) returns integer language sql as $$ select subtotal_cents from app.rent_request where id = q $$;

-- the lister: $200 for 4 days on the listing
select pg_temp.ask(:'slug', :'r', 20) as q \gset
select test.ok('20 typed for 200 is asked about, with both prices', pg_temp.offer(:'l', :'q', '{"price": "20"}') ->> 'check' like 'Check the price: $20.00 % $200.00 %send it again.');
select test.ok('and the renter has nothing yet', (select status from app.rent_request where id = :'q') = 'new' and not exists (select 1 from app.rent_offer where request_id = :'q'));
select test.ok('another low price is asked about by itself', pg_temp.offer(:'l', :'q', '{"price": "25"}') ? 'check');
select test.eq('the same price again goes out: it is theirs to set', pg_temp.offer(:'l', :'q', '{"price": "25"}') ->> 'status', 'offered');
select test.eq('at that price', pg_temp.sub(:'q'), 2500);
select test.ok('the yes counted once', pg_temp.offer(:'l', :'q', '{"price": "25", "note": "Again"}') ? 'check');
select test.eq('30 percent below needs no question', pg_temp.offer(:'l', :'q', '{"price": "140"}') ->> 'status', 'offered');
select test.eq('other days alone need none', pg_temp.offer(:'l', :'q', jsonb_build_object('end', pg_temp.d(24))) ->> 'status', 'offered');
select test.eq('fewer days compare with the price of those days', pg_temp.offer(:'l', :'q', jsonb_build_object('end', pg_temp.d(20), 'price', '40')) ->> 'status', 'offered');
select test.throws('a price that is no number is refused in plain words', format($$select pg_temp.offer(%L, %L, '{"price": "1,200"}')$$, :'l', :'q'), 'Check the days and the price');
select test.ok('a low price for other days is asked about again', pg_temp.offer(:'l', :'q', jsonb_build_object('end', pg_temp.d(22), 'price', '20')) ? 'check' and pg_temp.offer(:'l', :'q', jsonb_build_object('end', pg_temp.d(23), 'price', '20')) ? 'check');

-- staff: the agreed price
select pg_temp.ask(:'slug', :'r', 40) as q2 \gset
select app.api('request_answer', jsonb_build_object('account_id', :'l', 'id', :'q2', 'action', 'accept'));
select test.eq('agreed at the listing price', pg_temp.sub(:'q2'), 20000);
select test.throws('Support cannot send 20 for 200', format($$select pg_temp.change(%L, %L, '{"price": "20"}')$$, :'sup', :'q2'), 'needs an Admin');
select pg_temp.change(:'sup', :'q2', '{"price": "150"}');
select test.throws('two cuts count as one', format($$select pg_temp.change(%L, %L, '{"price": "130"}')$$, :'sup', :'q2'), 'needs an Admin');
select pg_temp.change(:'sup', :'q2', jsonb_build_object('end', pg_temp.d(41), 'price', '75'));
select test.eq('half the days at half the price is no cut', pg_temp.sub(:'q2'), 7500);
select test.throws('more days at the same price can be', format($$select pg_temp.change(%L, %L, jsonb_build_object('end', pg_temp.d(43), 'price', '75'))$$, :'sup', :'q2'), 'needs an Admin');
select pg_temp.change(:'adm', :'q2', '{"price": "20"}');
select test.eq('an Admin gives more', pg_temp.sub(:'q2'), 2000);
select pg_temp.change(:'sup', :'q2', '{"price": "30"}');
select test.eq('a higher price is always theirs', pg_temp.sub(:'q2'), 3000);
select pg_temp.change(:'sup', :'q2', '{"price": "2000"}');
select pg_temp.change(:'adm', :'q2', '{"price": "200"}');
select pg_temp.change(:'sup', :'q2', '{"price": "190"}');
select test.eq('an Admin who corrects a price starts the count again', pg_temp.sub(:'q2'), 19000);

-- a booking by phone
create function pg_temp.book(s uuid, p_slug text, p_day integer, p_price text) returns uuid language sql as $$ select (app.door(s, 'aal2', 'staff_do', 'book_now', jsonb_build_object('slug', p_slug, 'renter_email', 'pgrenter@example.test', 'start', pg_temp.d(p_day), 'end', pg_temp.d(p_day + 3), 'price', p_price, 'reason', 'Asked by phone')) ->> 'id')::uuid $$;
select test.throws('Support cannot book 200 at 5', format($$select pg_temp.book(%L, %L, 75, '5')$$, :'sup', :'slug'), 'needs an Admin');
select pg_temp.book(:'sup', :'slug', 75, '140') as bk \gset
select test.eq('30 percent is still theirs', pg_temp.sub(:'bk'), 14000);
select pg_temp.book(:'adm', :'slug', 82, '50') as bk2 \gset
select test.eq('an Admin books at any price', pg_temp.sub(:'bk2'), 5000);

-- a quote for an open request
insert into app.quote_request (renter_id, category_id, place_id, title, details, start_date, end_date, expires_at) values (:'r', 'music-gear', 'toronto', 'A mixing desk', 'For a small show in the park.', pg_temp.d(60), pg_temp.d(63), now() + interval '3 days') returning id as rq \gset
insert into app.quote_invite (quote_request_id, lister_id) values (:'rq', :'l') on conflict do nothing;
create function pg_temp.reply(l uuid, q uuid, li uuid, p_price text) returns jsonb language sql as $$ select app.api('rfq_reply', jsonb_build_object('account_id', l, 'id', q, 'listing_id', li, 'price', p_price)) $$;
select test.ok('a low quote is asked about', pg_temp.reply(:'l', :'rq', :'li', '20') ? 'check' and not exists (select 1 from app.quote_reply where quote_request_id = :'rq'));
select test.ok('and sent the second time', pg_temp.reply(:'l', :'rq', :'li', '20') ? 'id');
select test.ok('at that price', (select price_cents from app.quote_reply where quote_request_id = :'rq') = 2000);
select test.ok('the check is not open to a browser', not has_function_privilege('anon', 'app.low_price_ask(uuid, integer, integer, text)', 'execute') and not has_table_privilege('authenticated', 'app.low_price_seen', 'select'));
