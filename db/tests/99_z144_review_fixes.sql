-- 0144: a cart paid by e-Transfer is paid; an old link cannot book on credit that is gone or at an old price; an inbox owner takes an account over.
select test.suite('review_fixes');
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto');
select test.mk_staff('RfFin', 'finance') as fin \gset
select app.api('account_register', '{"email": "rfl@example.test", "name": "Rf Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "rfr@example.test", "name": "Rf Renter", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
create or replace function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create or replace function pg_temp.tok(t text) returns text language sql as $$ select encode(sha256(t::bytea), 'hex') $$;
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as lid \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('title', 'Plate compactor', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', '80', 'description', 'A plate compactor for a path or a patio base, with a water tank.')));
update app.listing set status = 'published', published_at = now(), units = 9, slug = 'plate-rf-' || left(replace(id::text, '-', ''), 8) where id = :'lid';
select slug from app.listing where id = :'lid' \gset
create or replace function pg_temp.book(p_slug text, p_r text, p_l text, n integer) returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.api('request_create', jsonb_build_object('slug', p_slug, 'account_id', p_r, 'start', pg_temp.d(n), 'end', pg_temp.d(n + 1))) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', p_l, 'id', v, 'action', 'accept'));
  return v; end $$;
create or replace function pg_temp.got(p_fin text, p_ref text, p_cents bigint, p_bank text) returns jsonb language sql as $$
  select app.door(p_fin::uuid, 'aal2', 'staff_do', 'etransfer_record', jsonb_build_object('reference', p_ref, 'amount', round(p_cents::numeric / 100, 2)::text, 'bank_ref', p_bank)) $$;

-- a cart, paid by e-Transfer, one rental cancelled by the lister: that rental's money goes back
select pg_temp.book(:'slug', :'r', :'l', 5) as q1 \gset
select pg_temp.book(:'slug', :'r', :'l', 9) as q2 \gset
select app.api('cart_begin', jsonb_build_object('account_id', :'r', 'token_sha256', pg_temp.tok('rf-c'))) as b \gset
select reference as cref, amount_cents as camt from app.payment_request where token_sha256 = pg_temp.tok('rf-c') \gset
select pg_temp.got(:'fin', :'cref', :camt, 'RFBANK1');
select test.eq('both rentals of the cart are booked', (select count(*) from app.rent_request where id in (:'q1', :'q2') and status = 'confirmed'), 2::bigint);
select test.eq('each one counts as paid in full', (select app.kept_cents(q) from app.rent_request q where id = :'q1'), (select total_cents::bigint from app.rent_request where id = :'q1'));
select test.eq('a cancellation by the lister gives its whole price back by hand', (select (app.cancel_money(q, 'lister') ->> 'hand_cents')::bigint from app.rent_request q where id = :'q1'), (select total_cents::bigint from app.rent_request where id = :'q1'));

-- credit: the old link counted on $50 that a second rental spent
select app.wallet_add(:'r'::uuid, 5000, 'refund', 'test credit');
select pg_temp.book(:'slug', :'r', :'l', 14) as q3 \gset
select number as n3 from app.rent_request where id = :'q3' \gset
select app.api('pay_begin', jsonb_build_object('account_id', :'r', 'id', :'q3', 'token_sha256', pg_temp.tok('rf-3')));
select amount_cents as a3, wallet_cents as w3 from app.payment_request where token_sha256 = pg_temp.tok('rf-3') \gset
select test.eq('the link counts on the credit', :w3::bigint, 5000::bigint);
update app.payment_request set status = 'expired', expires_at = now() - interval '1 day' where token_sha256 = pg_temp.tok('rf-3');
select app.wallet_add(:'r'::uuid, -5000, 'spent', 'spent elsewhere');
select test.throws('credit that is gone cannot pay a second time', format('select pg_temp.got(%L, %L, %s, ''RFBANK3'')', :'fin', :'n3', :a3), 'spent the credit');
select test.eq('and the wallet stays at zero', app.wallet_balance(:'r'::uuid)::bigint, 0::bigint);

-- price: an old link at an old price
select pg_temp.book(:'slug', :'r', :'l', 19) as q4 \gset
select number as n4 from app.rent_request where id = :'q4' \gset
select app.api('pay_begin', jsonb_build_object('account_id', :'r', 'id', :'q4', 'token_sha256', pg_temp.tok('rf-4')));
select amount_cents as a4 from app.payment_request where token_sha256 = pg_temp.tok('rf-4') \gset
update app.payment_request set status = 'expired' where token_sha256 = pg_temp.tok('rf-4');
update app.rent_request set total_cents = total_cents + 1000 where id = :'q4';
select test.throws('an old price does not book the rental', format('select pg_temp.got(%L, %L, %s, ''RFBANK4'')', :'fin', :'n4', :a4), 'price of');

-- somebody registered another person's address with a password; the owner of the inbox signs in with a link
select app.api('account_register', '{"email": "rfv@example.test", "name": "Rf Victim", "password_hash": "somebody-elses"}') ->> 'id' as v \gset
insert into app.account_session (token_hash, account_id, expires_at) values (pg_temp.tok('rf-s'), :'v', now() + interval '1 day');
insert into app.account_token (token_hash, account_id, kind, expires_at) values (pg_temp.tok('rf-l'), :'v', 'link', now() + interval '1 hour');
select app.account_token_use(pg_temp.tok('rf-l'), 'link');
select test.ok('the first password and its sessions are gone, the address is confirmed', (select password_hash is null and email_verified_at is not null from app.account where id = :'v') and not exists (select 1 from app.account_session where account_id = :'v'));
update app.account set password_hash = 'mine' where id = :'v';
insert into app.account_token (token_hash, account_id, kind, expires_at) values (pg_temp.tok('rf-l2'), :'v', 'link', now() + interval '1 hour');
select app.account_token_use(pg_temp.tok('rf-l2'), 'link');
select test.eq('a confirmed account keeps its own password', (select password_hash from app.account where id = :'v'), 'mine');
