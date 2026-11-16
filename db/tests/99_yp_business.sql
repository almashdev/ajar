-- YP-42 business accounts: the company, its team and roles, the shared list, one monthly invoice on net terms.
select test.suite('yp_business');
update app.setting set value = 'false' where key = 'id_check_on';  -- ID checks have their own suite (99_yp_ids)
update app.setting set value = 'false' where key = 'require_lister_approval';
update app.setting set value = 'false' where key = 'payout_auto';
select test.mk_staff('YbFin', 'finance') as fin \gset
select test.mk_staff('YbSup', 'support') as sup \gset
select app.api('account_register', '{"email": "ybl@example.test", "name": "Bea Lists", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "ybo@example.test", "name": "Omar Owner", "password_hash": "x"}') ->> 'id' as o \gset
select app.api('account_register', '{"email": "ybb@example.test", "name": "Bo Booker", "password_hash": "x"}') ->> 'id' as b \gset
select app.api('account_register', '{"email": "ybv@example.test", "name": "Vi Viewer", "password_hash": "x"}') ->> 'id' as v \gset
update app.account set email_verified_at = now() where id in (:'l', :'o', :'b', :'v');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create function pg_temp.rental(p_renter uuid, p_from integer, p_to integer, p_price text default '60') returns uuid language plpgsql as $$
declare v uuid; q uuid; l uuid := (select id from app.account where email = 'ybl@example.test'); begin
  v := (app.api('listing_start', jsonb_build_object('account_id', l)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', l, 'id', v, 'fields', jsonb_build_object('title', 'Event tent with sides ' || p_from, 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', p_price, 'description', 'A sturdy tent for outdoor events, with walls, pegs and a carry bag.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/yb/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  perform app.api('listing_submit', jsonb_build_object('account_id', l, 'id', v));
  update app.listing set status = 'published', published_at = coalesce(published_at, now()) where id = v;
  q := (app.api('request_create', jsonb_build_object('slug', (select slug from app.listing where id = v), 'account_id', p_renter, 'start', pg_temp.d(p_from), 'end', pg_temp.d(p_to))) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', l, 'id', q, 'action', 'accept'));
  return q;
end $$;
create function pg_temp.pay(p_request uuid, p_intent text, p_plan text) returns jsonb language plpgsql as $$
declare b jsonb; begin
  b := app.api('pay_begin', jsonb_build_object('account_id', (select renter_id from app.rent_request where id = p_request), 'id', p_request, 'token_sha256', encode(sha256(convert_to(p_intent, 'UTF8')), 'hex'), 'plan', p_plan));
  perform app.payreq_attach((b ->> 'payreq_id')::uuid, p_intent);
  return b || app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', p_intent, 'status', 'succeeded', 'amount', 0, 'amount_received', 0, 'currency', 'cad',
    'customer_id', 'cus_yb', 'method_id', 'pm_yb', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb));
end $$;

-- the company and its team
select app.api('company_save', jsonb_build_object('account_id', :'o', 'name', 'Brightside Events', 'legal_name', 'Brightside Events Ltd.', 'tax_number', '123456789 rt0001', 'billing_email', 'ybaccounts@example.test')) ->> 'id' as co \gset
select test.ok('the founder is its owner, it waits for approval, Finance has a to do', (select status = 'pending' and tax_number = '123456789 RT0001' from app.company where id = :'co')
  and (select role from app.company_member where account_id = :'o') = 'owner' and exists (select 1 from app.todo where subject = 'company:' || :'co' and done_at is null));
select app.api('company_invite', jsonb_build_object('account_id', :'o', 'email', 'YBB@example.test', 'role', 'booker', 'token', 'tokb', 'token_sha256', encode(sha256('tokb'), 'hex'))) as inv \gset
select test.eq('the invite email goes to the person', :'inv'::jsonb #>> '{notices,0,to,0}', 'ybb@example.test');
select app.api('company_invite', jsonb_build_object('account_id', :'o', 'email', 'ybv@example.test', 'role', 'viewer', 'token', 'tokv', 'token_sha256', encode(sha256('tokv'), 'hex')));
select test.throws('only an owner invites', format($$select app.api('company_invite', '{"account_id": "%s", "email": "x@example.test", "token_sha256": "%s"}')$$, :'l', repeat('a', 64)), 'owner');
select test.throws('an invite works only for its email', format($$select app.api('company_join', '{"account_id": "%s", "token_sha256": "%s"}')$$, :'v', encode(sha256('tokb'), 'hex')), 'This invite is for');
select app.api('company_join', jsonb_build_object('account_id', :'b', 'token_sha256', encode(sha256('tokb'), 'hex')));
select app.api('company_join', jsonb_build_object('account_id', :'v', 'token_sha256', encode(sha256('tokv'), 'hex')));
select test.throws('an invite is used once', format($$select app.api('company_join', '{"account_id": "%s", "token_sha256": "%s"}')$$, :'b', encode(sha256('tokb'), 'hex')), 'expired or was already used');
select test.eq('the team has three people with roles', (select string_agg(role, ',' order by role) from app.company_member where company_id = :'co'), 'booker,owner,viewer');
select test.throws('a booker cannot change roles', format($$select app.api('company_member', '{"account_id": "%s", "member_id": "%s", "action": "owner"}')$$, :'b', :'v'), 'owner');
select test.throws('the last owner cannot leave', format($$select app.api('company_member', '{"account_id": "%s", "action": "remove"}')$$, :'o'), 'another owner');

-- the shared list
select pg_temp.rental(:'b', 3, 4) as q1 \gset
select app.api('company_list', jsonb_build_object('account_id', :'b', 'listing_id', (select listing_id from app.rent_request where id = :'q1'), 'note', 'Our usual tent'));
select test.ok('a booker shares a listing and the team sees it', app.api('company_get', jsonb_build_object('account_id', :'v')) -> 'shared' @> jsonb_build_array(jsonb_build_object('id', (select listing_id from app.rent_request where id = :'q1'), 'note', 'Our usual tent')));
select test.throws('a viewer cannot change the list', format($$select app.api('company_list', '{"account_id": "%s", "listing_id": "%s", "on": false}')$$, :'v', (select listing_id from app.rent_request where id = :'q1')), 'view the list');

-- renting on the invoice: approval, roles, the credit limit
select test.throws('not before approval', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s", "plan": "invoice"}')$$, :'b', :'q1', repeat('b', 64)), 'waiting for approval');
select test.throws('Support cannot approve', format($$select app.door(%L, 'aal2', 'staff_do', 'company_decide', '{"id": "%s", "action": "approve"}')$$, :'sup', :'co'), 'role');
select app.door(:'fin', 'aal2', 'staff_do', 'company_decide', jsonb_build_object('id', :'co', 'action', 'approve', 'net_days', '30', 'credit', '300')) as ap \gset
select test.ok('Finance approves with terms and the company hears', (select status = 'approved' and net_days = 30 and credit_limit_cents = 30000 from app.company where id = :'co') and :'ap'::jsonb #>> '{notices,0,code}' = 'company_approved');
select test.ok('the rental page offers the invoice', (app.api('rental_money', jsonb_build_object('account_id', :'b', 'id', :'q1')) #>> '{company,offer}')::boolean);
select pg_temp.pay(:'q1', 'seti_yb_q1', 'invoice') as p1 \gset
select test.ok('a card is saved (nothing charged) and the rental is booked on the invoice', :'p1'::jsonb ->> 'kind' = 'setup' and (:'p1'::jsonb ->> 'amount_cents')::bigint = 0
  and (select status = 'confirmed' and payment_plan = 'invoice' and company_id = :'co' and paid_at is null and payment_id is null from app.rent_request where id = :'q1'));
select app.api('tick_money') as t1 \gset
select test.ok('the booker and the lister hear it is booked', (select count(*) = 2 from jsonb_array_elements(:'t1'::jsonb -> 'notices') n where n ->> 'code' in ('company_rental_booked', 'lister_booked_company') and n #>> '{data,id}' = :'q1'));
select pg_temp.rental(:'v', 5, 6) as qv \gset
select test.throws('a viewer cannot rent on the invoice', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s", "plan": "invoice"}')$$, :'v', :'qv', repeat('c', 64)), 'view rentals');
select pg_temp.rental(:'b', 7, 9, '120') as q2 \gset
select test.throws('going over the credit limit is refused', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s", "plan": "invoice"}')$$, :'b', :'q2', repeat('d', 64)), 'credit limit');
select test.throws('someone outside a company cannot rent on invoice', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s", "plan": "invoice"}')$$, :'l', :'q2', repeat('e', 64)), 'not found');

-- one invoice a month, due after the net days
update app.rent_request set company_booked_at = now() - interval '40 days' where id = :'q1';
select app.api('tick_money') as t2 \gset
select id as inv1, number as invno from app.company_invoice where company_id = :'co' \gset
select test.ok('last month''s rentals are on one invoice, due in 30 days, with the tax', (select total_cents = (select total_cents from app.rent_request where id = :'q1') and due_on = (now() at time zone 'America/Toronto')::date + 30 from app.company_invoice where id = :'inv1')
  and (select company_invoice_id from app.rent_request where id = :'q1') = :'inv1');
select test.ok('the billing email gets it', exists (select 1 from jsonb_array_elements(:'t2'::jsonb -> 'notices') n where n ->> 'code' = 'company_invoice_issued' and n #>> '{to,0}' = 'ybaccounts@example.test'));
select test.ok('every member reads it, with the tax number', app.api('company_invoice', jsonb_build_object('account_id', :'v', 'id', :'inv1')) #>> '{company,tax_number}' = '123456789 RT0001'
  and app.api('company_invoice', jsonb_build_object('account_id', :'l', 'id', :'inv1')) is null);
select test.eq('it is on the statement', app.api('company_get', jsonb_build_object('account_id', :'o')) #>> '{invoices,0,number}', :'invno');

-- reminders, overdue, hold, and the payment that pays the listers
update app.company_invoice set due_on = (now() at time zone 'America/Toronto')::date + 2 where id = :'inv1';
select test.ok('a reminder a few days before it is due', exists (select 1 from jsonb_array_elements(app.api('tick_money') -> 'notices') n where n ->> 'code' = 'company_invoice_soon' and n #>> '{data,id}' = :'inv1'));
update app.company_invoice set due_on = (now() at time zone 'America/Toronto')::date - 20 where id = :'inv1';
select app.api('tick_money') as t3 \gset
select test.ok('overdue: the company hears, Finance has a to do, and after 15 days it is on hold', exists (select 1 from jsonb_array_elements(:'t3'::jsonb -> 'notices') n where n ->> 'code' = 'company_invoice_overdue')
  and exists (select 1 from app.todo where subject = 'company_invoice:' || :'inv1' and done_at is null) and (select status from app.company where id = :'co') = 'on_hold');
select test.throws('on hold, no new rentals on invoice', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s", "plan": "invoice"}')$$, :'b', :'q2', repeat('f', 64)), 'on hold');
select app.door(:'fin', 'aal2', 'staff_do', 'company_paid', jsonb_build_object('id', :'inv1', 'method', 'etransfer')) as paid \gset
select test.ok('the payment books every rental on it and reopens the company', (select status = 'paid' from app.company_invoice where id = :'inv1')
  and (select paid_at is not null and payment_id is not null from app.rent_request where id = :'q1') and (select status from app.company where id = :'co') = 'approved'
  and :'paid'::jsonb #>> '{notices,0,code}' = 'company_invoice_paid');
select test.throws('an invoice is paid once', format($$select app.door(%L, 'aal2', 'staff_do', 'company_paid', '{"id": "%s", "method": "bank"}')$$, :'fin', :'inv1'), 'already paid');
select app.api('ledger_sweep') as lg \gset
select test.ok('the ledger books the bank payment split over the rental', (select sum(l.debit_cents) = sum(l.credit_cents) and bool_or(l.account_code = '1010' and l.debit_cents > 0) and bool_or(l.account_code = '2000' and l.credit_cents > 0)
  from app.journal j join app.journal_line l on l.journal_id = j.id where j.ref = :'invno'));
update app.rent_request set status = 'closed', closed_at = now() where id = :'q1';
select app.lister_withdraw(:'l') as wd \gset
select test.ok('once closed, the lister can withdraw it', (:'wd'::jsonb ->> 'payouts')::integer >= 1 and (select payout_id is not null from app.rent_request where id = :'q1'));
