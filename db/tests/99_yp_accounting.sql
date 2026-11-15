-- YP-39 invoices, sales, refunds and payouts pushed to the books.
select test.suite('yp_accounting');
select test.mk_staff('YacFin', 'finance') as fin \gset
select test.mk_staff('YacAdm', 'admin') as adm \gset
select test.mk_staff('YacSup', 'support') as sup \gset
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "yacl@example.test", "name": "Lia Books", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "yacr@example.test", "name": "Rae Books", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as lid \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('title', 'Carpet cleaner with upholstery tool', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', '40', 'description', 'Deep cleans carpets and stairs, comes with the hand tool and a bottle of shampoo for one room.')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'lid', 'listing/yac/' || replace(:'lid', '-', '') || '.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'l', 'id', :'lid')) ->> 'slug' as slug \gset
select app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'r', 'start', pg_temp.d(3), 'end', pg_temp.d(4))) ->> 'id' as q0 \gset
update app.rent_request set paid_at = now() - interval '1 hour', status = 'confirmed' where id = :'q0';

select test.eq('nothing is pushed before the books are connected', jsonb_array_length(app.api('acct_due') -> 'rows'), 0);
select test.throws('only Admin connects the books', format($$select app.door('%s', 'aal2', 'admin_do', 'acct_connect', '{"provider": "xero"}')$$, :'fin'), '');
select test.throws('the provider is one of the two', format($$select app.door('%s', 'aal2', 'admin_do', 'acct_connect', '{"provider": "abacus"}')$$, :'adm'), 'Xero or QuickBooks');
select app.door(:'adm', 'aal2', 'admin_do', 'acct_connect', '{"provider": "xero", "org_name": "Ajar Marketplace Inc."}');
select app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'r', 'start', pg_temp.d(8), 'end', pg_temp.d(9))) ->> 'id' as q1 \gset
update app.rent_request set paid_at = now(), status = 'confirmed' where id = :'q1';
select app.api('acct_due') as due \gset
select test.eq('only money after connecting is pushed', jsonb_array_length(:'due'::jsonb -> 'rows'), 1);
select test.eq('the invoice carries the rental number', :'due'::jsonb #>> '{rows,0,payload,ref}', (select number from app.rent_request where id = :'q1'));
select test.eq('its lines and tax add up to the total', (select sum((x ->> 'cents')::bigint) from jsonb_array_elements(:'due'::jsonb #> '{rows,0,payload,lines}') x) + (:'due'::jsonb #>> '{rows,0,payload,tax_cents}')::bigint,
  (select total_cents::bigint from app.rent_request where id = :'q1'));
select test.eq('the renter is the contact', :'due'::jsonb #>> '{rows,0,payload,contact,email}', 'yacr@example.test');
select (:'due'::jsonb #>> '{rows,0,id}') as pid \gset
select app.api('acct_result', jsonb_build_object('results', jsonb_build_array(jsonb_build_object('id', :'pid', 'status', 'failed', 'error', 'Token expired'))));
select test.eq('a failure waits and tries again later', (select status || ':' || tries from app.acct_push where id = :'pid'), 'waiting:1');
select test.eq('not handed over again before its time', jsonb_array_length(app.api('acct_due') -> 'rows'), 0);
update app.setting set value = '2' where key = 'acct_max_tries';
update app.acct_push set next_at = now() where id = :'pid';
select app.api('acct_result', jsonb_build_object('results', jsonb_build_array(jsonb_build_object('id', :'pid', 'status', 'failed', 'error', 'Token expired')))) as res \gset
select test.ok('after the last try Finance hears by email', :'res'::jsonb -> 'notices' @> '[{"code": "staff_acct_failed"}]');
select test.ok('and gets a to do', exists (select 1 from app.todo where subject = 'acct:' || :'pid' and done_at is null));
select test.eq('the staff page lists the failure first', app.door(:'fin', 'aal2', 'staff_read', 'accounting') #>> '{rows,0,status}', 'failed');
select test.throws('support cannot retry', format($$select app.door('%s', 'aal2', 'staff_do', 'acct_retry', '{"id": "%s"}')$$, :'sup', :'pid'), '');
select app.door(:'fin', 'aal2', 'staff_do', 'acct_retry', jsonb_build_object('id', :'pid'));
select test.ok('a retry closes the to do', not exists (select 1 from app.todo where subject = 'acct:' || :'pid' and done_at is null));
select app.api('acct_result', jsonb_build_object('results', jsonb_build_array(jsonb_build_object('id', :'pid', 'status', 'sent', 'external_id', 'INV-0001'))));
select test.eq('sent with the books'' number', (select status || ':' || external_id from app.acct_push where id = :'pid'), 'sent:INV-0001');
select test.ok('the connection shows the last push', (app.door(:'adm', 'aal2', 'staff_read', 'accounting') #>> '{link,last_push_at}') is not null);
insert into app.payment (reference, kind, status, amount_cents) values ((select number from app.rent_request where id = :'q1'), 'charge', 'succeeded', 9000) returning id as pay \gset
insert into app.refund_ask (request_id, payment_id, amount_cents, reason, status, decided_at) values (:'q1', :'pay', 500, 'Late pickup', 'done', now());
select test.ok('a refund goes as a credit', app.api('acct_due') -> 'rows' @> '[{"payload": {"kind": "refund"}}]');
select app.door(:'adm', 'aal2', 'admin_do', 'acct_connect', '{"action": "pause"}');
select test.eq('paused books get nothing', jsonb_array_length(app.api('acct_due') -> 'rows'), 0);
update app.setting set value = '5' where key = 'acct_max_tries';
delete from app.acct_push; delete from app.acct_link;
