-- 0290 (REQ-150): payments by hand, a split, the chase of an e-Transfer, invoices to anyone, lister statements, expenses.
select test.suite('Money gaps');
create temp table mg_settings as select key, value from app.setting where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required', 'skip_closed_days', 'request_max_days', 'etransfer_chase_on', 'etransfer_chase_days', 'statements_on', 'statements_day', 'expense_remind_on', 'invoice_tax_bps', 'gst_number', 'etransfer_email');
select test.ok('what is automatic and new ships off', not app.setting_bool('etransfer_chase_on') and not app.setting_bool('statements_on'));
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required', 'skip_closed_days');
update app.setting set value = '90' where key = 'request_max_days';
select app.api('account_register', '{"email": "mglister@example.test", "name": "Lena Lister", "password_hash": "x"}') ->> 'id' as l \gset
-- a name no other test file has: a bank email of the same name and amount would leave this customer alone, as it must
select app.api('account_register', '{"email": "mgrenter@example.test", "name": "Odalys Brenk", "password_hash": "x"}') ->> 'id' as r \gset
select app.api('account_register', '{"email": "mgother@example.test", "name": "Tova Quill", "password_hash": "x"}') ->> 'id' as z \gset
update app.account set email_verified_at = now() where id in (:'l', :'r', :'z');
select test.mk_staff('MgFin', 'finance') as fin \gset
select test.mk_staff('MgFinTwo', 'finance') as fin2 \gset
select test.mk_staff('MgSup', 'support') as sup \gset
create function pg_temp.d(n integer) returns date language sql as $$ select app.toronto_today() + n $$;
create function pg_temp.h(k text) returns text language sql as $$ select encode(sha256(convert_to(k, 'UTF8')), 'hex') $$;
create function pg_temp.rental(l uuid, r uuid, p_title text, p_day integer) returns uuid language plpgsql as $$
declare v uuid; q uuid; s text; begin
  update app.listing set status = 'archived' where account_id = l;
  v := (app.api('listing_start', jsonb_build_object('account_id', l)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', l, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', '50', 'description', 'Clean, complete and ready to use for a gig or a week of practice.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/mg/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  s := app.api('listing_submit', jsonb_build_object('account_id', l, 'id', v)) ->> 'slug';
  update app.listing set instant_book = false where id = v;
  q := (app.api('request_create', jsonb_build_object('slug', s, 'account_id', r, 'start', pg_temp.d(p_day), 'end', pg_temp.d(p_day + 1))) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', l, 'id', q, 'action', 'accept')); return q; end $$;
create function pg_temp.q(p uuid) returns app.rent_request language sql as $$ select q from app.rent_request q where id = p $$;
create function pg_temp.staff(s uuid, k text, n text, p jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', k, n, p) $$;
create function pg_temp.hand(s uuid, p jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'payment_hand', p) $$;
create function pg_temp.bal(p_code text, p_key text) returns bigint language sql as $$
  select coalesce(sum(l.debit_cents - l.credit_cents), 0)::bigint from app.journal_line l join app.journal j on j.id = l.journal_id where l.account_code = p_code and j.source_key like p_key $$;

-- ---------- 1. a payment by hand
select pg_temp.rental(:'l', :'r', 'Drum machine', 20) as a \gset
select pg_temp.rental(:'l', :'r', 'Loop station', 24) as b \gset
select pg_temp.rental(:'l', :'z', 'Field recorder', 28) as c \gset
select number as an, total_cents as at from app.rent_request where id = :'a' \gset
select number as bn, total_cents as bt from app.rent_request where id = :'b' \gset
select number as cn, total_cents as ct from app.rent_request where id = :'c' \gset
select test.throws('Support records no payment', format($$select pg_temp.hand(%L, '{"method": "cash"}')$$, :'sup'), 'role');
select test.throws('cash of the wrong amount is refused', format($$select pg_temp.hand(%L, '{"method": "cash", "reference_1": "%s", "amount_1": "1.00"}')$$, :'fin', :'an'), 'waiting for exactly');
select test.throws('an e-Transfer needs its bank reference', format($$select pg_temp.hand(%L, '{"method": "etransfer", "reference_1": "%s", "amount_1": "%s", "anyway": "on"}')$$, :'fin', :'an', app.dollars(:at)), 'bank''s reference');
select test.throws('no method, no record', format($$select pg_temp.hand(%L, '{"reference_1": "%s", "amount_1": "%s"}')$$, :'fin', :'an', app.dollars(:at)), 'Choose how');
-- a card that failed first does not stay on it
insert into app.payment (reference, party_id, kind, method, status, amount_cents, captured_cents, currency) values (:'an', :'r', 'charge', 'card', 'failed', :at, 0, 'cad');
select pg_temp.hand(:'fin', jsonb_build_object('method', 'cash', 'reference_1', :'an', 'amount_1', app.dollars(:at), 'note', 'At the office'));
select test.ok('cash books the rental, with who recorded it', (pg_temp.q(:'a')).status = 'confirmed' and (select y.method = 'cash' and y.bank_ref is null and y.recorded_by = :'fin' and y.status = 'succeeded' and y.captured_cents = :at and y.note like 'Cash. At the office%' from app.payment y where y.id = (pg_temp.q(:'a')).payment_id));
select test.throws('and it is not paid twice', format($$select pg_temp.hand(%L, '{"method": "cash", "reference_1": "%s", "amount_1": "%s"}')$$, :'fin', :'an', app.dollars(:at)), 'already paid');

-- ---------- 2. one payment over two rentals, whole or not at all
select test.throws('one line wrong: nothing is recorded', format($$select pg_temp.hand(%L, '{"method": "cheque", "bank_ref": "104", "reference_1": "%s", "amount_1": "%s", "reference_2": "%s", "amount_2": "2"}')$$, :'fin', :'bn', app.dollars(:bt), :'cn'), 'waiting for exactly');
select test.ok('the first line is not recorded either', (pg_temp.q(:'b')).status = 'accepted');
select test.throws('one reference on two lines', format($$select pg_temp.hand(%L, '{"method": "cash", "reference_1": "%s", "amount_1": "%s", "reference_2": "%s", "amount_2": "%s"}')$$, :'fin', :'bn', app.dollars(:bt), :'bn', app.dollars(:bt)), 'two lines');
select app.bank_receipt_take(jsonb_build_object('ref', 'mg1@bank.example.test', 'amount_cents', :bt + :ct + 100, 'sender_name', 'ODALYS BRENK', 'memo', 'two rentals', 'bank_reference', 'MGBANK001', 'sent_at', now(), 'verified', true, 'deposited', true));
select test.throws('the bank''s email says another total', format($$select pg_temp.hand(%L, '{"method": "etransfer", "bank_ref": "MGBANK001", "anyway": "on", "reference_1": "%s", "amount_1": "%s", "reference_2": "%s", "amount_2": "%s"}')$$, :'fin', :'bn', app.dollars(:bt), :'cn', app.dollars(:ct)), 'add up to');
update app.bank_receipt set amount_cents = :bt + :ct where bank_reference = 'MGBANK001';
select pg_temp.hand(:'fin', jsonb_build_object('method', 'etransfer', 'bank_ref', 'MGBANK001', 'anyway', 'on', 'reference_1', :'bn', 'amount_1', app.dollars(:bt), 'reference_2', :'cn', 'amount_2', app.dollars(:ct)));
select test.ok('one e-Transfer pays two rentals of two people', (pg_temp.q(:'b')).status = 'confirmed' and (pg_temp.q(:'c')).status = 'confirmed' and (select array_agg(bank_ref order by bank_ref) from app.payment where id in ((pg_temp.q(:'b')).payment_id, (pg_temp.q(:'c')).payment_id)) = array['MGBANK001', 'MGBANK001-2']);
select test.ok('its bank email is settled and says what it paid', (select status = 'ignored' and note like 'Split over ' || :'bn' || ', ' || :'cn' || '%' from app.bank_receipt where bank_reference = 'MGBANK001'));
select test.throws('the same e-Transfer does not pay again', format($$select pg_temp.hand(%L, '{"method": "etransfer", "bank_ref": "MGBANK001", "anyway": "on", "reference_1": "AJ-1", "amount_1": "5"}')$$, :'fin'), 'already recorded');

-- another currency
select pg_temp.rental(:'l', :'z', 'Shure set', 44) as u \gset
update app.rent_request set currency = 'USD' where id = :'u' returning number as un, total_cents as ut \gset
select test.throws('cash for a price in another currency: the words are about cash', format($$select pg_temp.hand(%L, '{"method": "cash", "reference_1": "%s", "amount_1": "%s"}')$$, :'fin', :'un', app.dollars(:ut)), 'is in USD, and a payment recorded by hand is in Canadian dollars');
select test.throws('an e-Transfer keeps its own', format($$select pg_temp.hand(%L, '{"method": "etransfer", "bank_ref": "MGUSD01", "anyway": "on", "reference_1": "%s", "amount_1": "%s"}')$$, :'fin', :'un', app.dollars(:ut)), 'Interac e-Transfer is in Canadian dollars');

-- ---------- 3. cash on the wrong record is moved
select pg_temp.rental(:'l', :'r', 'Stage piano', 32) as e \gset
select number as en, total_cents as et from app.rent_request where id = :'e' \gset
select test.eq('the two cost the same', :et::bigint, :at::bigint);
select pg_temp.staff(:'fin', 'staff_do', 'payment_fix', jsonb_build_object('payment_id', (pg_temp.q(:'a')).payment_id, 'do', 'move', 'to', :'en', 'reason', 'It was for the piano.')) as mv \gset
select test.ok('the cash sits on the right rental and the first one owes again', (select y.method = 'cash' from app.payment y where y.id = (pg_temp.q(:'e')).payment_id) and app.back_owed(:'an') = :at);

-- ---------- 4. an e-Transfer that was reported and is not here
update app.setting set value = '"pay@ajar.example.test"' where key = 'etransfer_email';
select app.api('tick_books');
select test.ok('a report is chased after the days in the settings, not before', not exists (select 1 from app.payment_request where chased_at is not null));
select pg_temp.rental(:'l', :'r', 'Tape echo', 36) as f \gset
select number as fn, total_cents as ft from app.rent_request where id = :'f' \gset
insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at, sent_at) values (pg_temp.h('mgf'), :'fn', :'r', 'charge', :ft, 'Rental', now() - interval '1 day', now() - interval '3 days');
select test.eq('with the switch off nobody is emailed', app.api('tick_books') -> 'notices', '[]'::jsonb);
select test.ok('Finance reads that it is not here', (select title like '%' || :'fn' || ' was reported on %is not here' and detail not like '%We asked%' from app.todo where subject = 'etransfer:' || :'fn' and done_at is null));
update app.payment_request set chased_at = null where reference = :'fn';
update app.setting set value = 'true' where key = 'etransfer_chase_on';
select (extract(hour from now() at time zone 'America/Toronto') between 9 and 19) as daytime \gset
select app.api('tick_books') -> 'notices' as n4 \gset
select test.ok('with it on the customer is asked once, by day', case when :'daytime'::boolean then jsonb_array_length(:'n4'::jsonb) = 1 and :'n4'::jsonb #>> '{0,code}' = 'renter_etransfer_not_found' and :'n4'::jsonb #>> '{0,to,0}' = 'mgrenter@example.test' else :'n4'::jsonb = '[]' end);
select test.eq('and not a second time', case when :'daytime'::boolean then app.api('tick_books') -> 'notices' else '[]' end, '[]'::jsonb);
update app.payment_request set chased_at = null where reference = :'fn';
select app.bank_receipt_take(jsonb_build_object('ref', 'mg2@bank.example.test', 'amount_cents', :ft, 'sender_name', 'ODALYS BRENK', 'memo', :'fn', 'bank_reference', 'MGBANK002', 'sent_at', now(), 'verified', false, 'deposited', true));
select test.ok('while its bank email waits for a person, the customer is left alone', app.api('tick_books') -> 'notices' = '[]' and (select chased_at is null from app.payment_request where reference = :'fn'));
update app.setting set value = 'false' where key = 'etransfer_chase_on';

-- ---------- 5. an invoice to anyone
select test.throws('Support writes no invoice', format($$select pg_temp.staff(%L, 'staff_do', 'invoice_do', '{"do": "save"}')$$, :'sup'), 'role');
select test.throws('an invoice has a line', format($$select pg_temp.staff(%L, 'staff_do', 'invoice_do', '{"do": "save", "to_name": "Nia Park", "to_email": "nia@partner.example.test"}')$$, :'fin'), 'at least one line');
select pg_temp.staff(:'fin', 'staff_do', 'invoice_do', '{"do": "save", "to_name": "Nia Park", "to_company": "Park Events", "to_email": "Nia@partner.example.test", "text_1": "Setup of the booth", "qty_1": "1.5", "price_1": "100", "text_2": "Delivery", "price_2": "50", "tax_percent": "13"}') as i1 \gset
select :'i1'::jsonb ->> 'id' as iid, :'i1'::jsonb ->> 'number' as inr \gset
select view_key as ikey from app.invoice where id = :'iid' \gset
select test.ok('the lines and the tax add up', (select subtotal_cents = 20000 and tax_cents = 2600 and total_cents = 22600 and to_email = 'nia@partner.example.test' and status = 'draft' from app.invoice where id = :'iid'));
select test.ok('a draft is not on the web, and nothing is owed', app.api('invoice_view', jsonb_build_object('key', :'ikey')) is null and coalesce(app.owed_cents(:'inr'), 0) = 0);
select test.throws('a draft is not paid', format($$select app.api('invoice_begin', jsonb_build_object('key', %L, 'token_sha256', pg_temp.h('x')))$$, :'ikey'), 'not found');
select pg_temp.staff(:'fin', 'staff_do', 'invoice_do', jsonb_build_object('do', 'send', 'id', :'iid')) -> 'notices' as i2 \gset
select test.ok('sent by a person, to the address on it, with the link', :'i2'::jsonb #>> '{0,code}' = 'invoice_sent' and :'i2'::jsonb #>> '{0,to,0}' = 'nia@partner.example.test' and :'i2'::jsonb #>> '{0,data,path}' = '/invoice/' || :'ikey');
select test.throws('a sent invoice is not changed', format($$select pg_temp.staff(%L, 'staff_do', 'invoice_do', '{"do": "save", "id": "%s", "to_name": "Nia Park", "to_email": "nia@partner.example.test", "text_1": "Setup", "price_1": "1"}')$$, :'fin', :'iid'), 'Only a draft');
select test.ok('the page shows it without our notes', (select v ->> 'total_cents' = '22600' and not v ? 'to_email' and not v ? 'view_key' from app.api('invoice_view', jsonb_build_object('key', :'ikey')) v));
select test.throws('no second email on the same day', format($$select pg_temp.staff(%L, 'staff_do', 'invoice_do', '{"do": "remind", "id": "%s"}')$$, :'fin', :'iid'), 'less than a day');
select app.api('invoice_begin', jsonb_build_object('key', :'ikey', 'token_sha256', pg_temp.h('mgi'))) as b1 \gset
select test.ok('the pay link asks for the whole amount', :'b1'::jsonb ->> 'amount_cents' = '22600' and (select v ->> 'kind' = 'invoice' and v ->> 'back' = '/invoice/' || :'ikey' and v ->> 'still_cents' = '22600' from app.api('owed_view', jsonb_build_object('token_sha256', pg_temp.h('mgi'))) v));
select test.ok('it is an open amount like the others', exists (select 1 from app.owed_open() o where o.ref = :'inr' and o.cents = 22600 and o.url = '/staff/invoices/' || :'iid' and o.path = '/invoice/' || :'ikey' and o.email = 'nia@partner.example.test'));
update app.invoice set due_on = app.toronto_today() - 1 where id = :'iid';
select app.api('tick_books'); select app.api('tick_books');
select test.eq('late: one To do for Finance, no email', (select count(*) from app.todo where subject = 'invoice:' || :'iid' and role = 'finance' and done_at is null), 1::bigint);
select pg_temp.hand(:'fin', jsonb_build_object('method', 'bank', 'reference_1', :'inr', 'amount_1', '226', 'anyway', 'on'));
select test.ok('paid by bank transfer: paid, the To do done, the books right', (select status = 'paid' and payment_id is not null from app.invoice where id = :'iid') and not exists (select 1 from app.todo where subject = 'invoice:' || :'iid' and done_at is null));
select app.api('tick_money') -> 'notices' as n5 \gset
select test.ok('they get a receipt', exists (select 1 from jsonb_array_elements(:'n5'::jsonb) n where n ->> 'code' = 'invoice_paid' and n #>> '{to,0}' = 'nia@partner.example.test' and n #>> '{data,number}' = :'inr'));
select app.api('ledger_sweep');
select test.ok('the income and the tax are in the books', (select sum(l.credit_cents - l.debit_cents) filter (where l.account_code = '4040') = 20000 and sum(l.credit_cents - l.debit_cents) filter (where l.account_code = '2100') = 2600 from app.journal_line l join app.journal j on j.id = l.journal_id where j.ref = :'inr'));
select test.ok('a paid one is not paid again', app.api('invoice_begin', jsonb_build_object('key', :'ikey', 'token_sha256', pg_temp.h('mgi2'))) = '{"nothing": true}');
select pg_temp.staff(:'fin', 'staff_do', 'payment_fix', jsonb_build_object('payment_id', (select payment_id from app.invoice where id = :'iid'), 'do', 'back', 'reason', 'The cheque did not clear.'));
select test.ok('a payment taken back: the invoice is open again', (select status = 'sent' and payment_id is null from app.invoice where id = :'iid') and app.owed_cents(:'inr') = 22600);
select test.throws('it is let go on Money, not here', format($$select pg_temp.staff(%L, 'staff_do', 'invoice_do', '{"do": "void", "id": "%s", "reason": "Not needed now"}')$$, :'fin', :'iid'), 'Let it go');
select pg_temp.staff(:'fin', 'staff_do', 'payment_fix', jsonb_build_object('do', 'close', 'back_id', (select id from app.payment_back where reference = :'inr' and settled_at is null), 'reason', 'They will not pay it.'));
select test.ok('let go: cancelled, and nothing is owed', (select status = 'void' from app.invoice where id = :'iid') and coalesce(app.owed_cents(:'inr'), 0) = 0);

-- a second one, paid by e-Transfer: reported, not found, told, and then found in the bank's emails
select pg_temp.staff(:'fin', 'staff_do', 'invoice_do', '{"do": "save", "to_name": "Omar Vale", "to_email": "omar@partner.example.test", "text_1": "Photo day", "price_1": "77.77", "tax_percent": "0"}') as j1 \gset
select :'j1'::jsonb ->> 'id' as jid, :'j1'::jsonb ->> 'number' as jnr \gset
select pg_temp.staff(:'fin', 'staff_do', 'invoice_do', jsonb_build_object('do', 'send', 'id', :'jid'));
select app.api('invoice_begin', jsonb_build_object('key', (select view_key from app.invoice where id = :'jid'), 'token_sha256', pg_temp.h('mgj')));
select app.api('etransfer_sent', jsonb_build_object('token_sha256', pg_temp.h('mgj')));
select test.ok('a reported e-Transfer: the page says so and asks for nothing', (app.api('invoice_view', jsonb_build_object('key', (select view_key from app.invoice where id = :'jid'))) ->> 'reported')::boolean);
select test.throws('it is not cancelled while money may be on its way', format($$select pg_temp.staff(%L, 'staff_do', 'invoice_do', '{"do": "void", "id": "%s", "reason": "Not needed now"}')$$, :'fin', :'jid'), 'may be on its way');
select pg_temp.staff(:'fin', 'staff_do', 'etransfer_declined', jsonb_build_object('reference', :'jnr', 'reason', 'The bank sent it back.')) -> 'notices' as j2 \gset
select test.ok('it did not work: the address on the invoice gets the reason and the page to pay', :'j2'::jsonb #>> '{0,to,0}' = 'omar@partner.example.test' and :'j2'::jsonb #>> '{0,data,path}' like '/invoice/%');
select app.bank_receipt_take(jsonb_build_object('ref', 'mg3@bank.example.test', 'amount_cents', 7777, 'sender_name', 'OMAR VALE', 'memo', 'invoice ' || :'jnr', 'bank_reference', 'MGBANK003', 'sent_at', now(), 'verified', true, 'deposited', true));
select pg_temp.staff(:'fin', 'staff_do', 'bank_receipt_settle', jsonb_build_object('id', (select id from app.bank_receipt where bank_reference = 'MGBANK003'), 'do', 'record', 'item', :'jnr'));
select test.ok('the bank''s email pays it', (select i.status = 'paid' and y.method = 'etransfer' and y.bank_ref = 'MGBANK003' from app.invoice i join app.payment y on y.id = i.payment_id where i.id = :'jid'));

-- ---------- 6. the statement of a lister
create function pg_temp.close(p uuid, p_at timestamptz) returns void language sql as $$
  update app.rent_request set status = 'closed', closed_at = p_at, lister_earnings_cents = coalesce(nullif(lister_earnings_cents, 0), 8000) where id = p $$;
create function pg_temp.m(n integer) returns date language sql as $$ select (date_trunc('month', app.toronto_today()) - make_interval(months => n))::date $$;
create function pg_temp.sdo(s uuid, p jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'statement_do', p) $$;
create function pg_temp.st(l uuid, n integer) returns app.statement language sql as $$ select s from app.statement s where account_id = l and month = pg_temp.m(n) $$;
select pg_temp.close(:'b', pg_temp.m(3) + interval '10 days 12 hours');
select pg_temp.close(:'c', pg_temp.m(2) + interval '10 days 12 hours');
select pg_temp.close(:'a', pg_temp.m(2) + interval '11 days 12 hours'); -- its cash was moved: not collected
select lister_earnings_cents as be from app.rent_request where id = :'b' \gset
select lister_earnings_cents as ce from app.rent_request where id = :'c' \gset
select lister_earnings_cents as ae from app.rent_request where id = :'a' \gset
select test.throws('this month is not over', format($$select pg_temp.sdo(%L, jsonb_build_object('do', 'draft', 'month', %L))$$, :'fin', to_char(app.toronto_today(), 'YYYY-MM')), 'not over yet');
select test.throws('Support drafts nothing', format($$select pg_temp.sdo(%L, '{"do": "draft", "month": "2026-01"}')$$, :'sup'), 'role');
select pg_temp.sdo(:'fin', jsonb_build_object('do', 'draft', 'month', to_char(pg_temp.m(2), 'YYYY-MM')));
select test.ok('the first statement carries what was open before it', (pg_temp.st(:'l', 2)).carried_cents = :be and (pg_temp.st(:'l', 2)).net_cents = :be + :ce);
select test.ok('money that was not collected is shown and not counted', (select jsonb_array_length(s.waiting) = 1 and s.waiting #>> '{0,ref}' = :'an' and s.waiting #>> '{0,cents}' = :'ae' from pg_temp.st(:'l', 2) s));
select test.eq('the lister sees no draft', app.api('statements', jsonb_build_object('account_id', :'l')), '[]'::jsonb);
select test.eq('the next month waits for this one', (pg_temp.sdo(:'fin', jsonb_build_object('do', 'draft', 'month', to_char(pg_temp.m(1), 'YYYY-MM'))), (select count(*) from app.statement where account_id = :'l'))::text, ('{"ok": true, "count": 0}'::jsonb, 1::bigint)::text);
select pg_temp.sdo(:'fin', jsonb_build_object('do', 'again', 'id', (pg_temp.st(:'l', 2)).id));
select test.eq('drafted again: nothing is doubled', (pg_temp.st(:'l', 2)).net_cents, :be + :ce::bigint);
select pg_temp.sdo(:'fin', jsonb_build_object('do', 'send', 'id', (pg_temp.st(:'l', 2)).id)) -> 'notices' as s1 \gset
select test.ok('approved and sent: the lister gets one email', :'s1'::jsonb #>> '{0,code}' = 'lister_statement' and :'s1'::jsonb #>> '{0,to,0}' = 'mglister@example.test' and (pg_temp.st(:'l', 2)).sent_by = :'fin');
select test.throws('a sent statement stays as it is', format($$select pg_temp.sdo(%L, jsonb_build_object('do', 'note', 'id', %L, 'note', 'x'))$$, :'fin', (pg_temp.st(:'l', 2)).id), 'stays as it is');
select test.ok('the lister reads it, nobody else does', app.api('statement', jsonb_build_object('account_id', :'l', 'id', (pg_temp.st(:'l', 2)).id)) ->> 'net_cents' = (:be + :ce)::text and app.api('statement', jsonb_build_object('account_id', :'z', 'id', (pg_temp.st(:'l', 2)).id)) is null);
-- last month: one payout went out, the rental that waited is paid, and one amount was changed after its statement
insert into app.payout (reference, party_id, amount_cents, currency, status, eligible_at, transfer_id, sent_at) values ('PO-MG1', :'l', :be, 'cad', 'sent', now(), 'tr-mg1', pg_temp.m(1) + interval '5 days 12 hours');
update app.rent_request set lister_earnings_cents = lister_earnings_cents - 300 where id = :'c';
select pg_temp.sdo(:'fin', jsonb_build_object('do', 'draft', 'month', to_char(pg_temp.m(1), 'YYYY-MM')));
select test.ok('each item once: only the payout and the change are on the next one', (select array_agg(l.kind || ':' || l.cents order by l.kind) from app.statement_line l where l.statement_id = (pg_temp.st(:'l', 1)).id) = array['payout:-' || :'be', 'rental:-300'] and (select correction from app.statement_line l where l.statement_id = (pg_temp.st(:'l', 1)).id and l.ref = :'cn'));
select test.ok('it carries on from the last one', (pg_temp.st(:'l', 1)).carried_cents = :be + :ce and (pg_temp.st(:'l', 1)).net_cents = :ce - 300);
select pg_temp.sdo(:'fin', jsonb_build_object('do', 'send_all', 'month', to_char(pg_temp.m(1), 'YYYY-MM'))) as s2 \gset
select test.ok('all drafts of a month go out together', (pg_temp.st(:'l', 1)).status = 'sent' and (:'s2'::jsonb ->> 'count')::integer >= 1);
delete from app.statement where month = pg_temp.m(1);
delete from app.books_month;
update app.setting set value = '1' where key = 'statements_day';
select app.api('tick_books');
select test.ok('with the switch off nothing is drafted by itself', (pg_temp.st(:'l', 1)).id is null);
update app.setting set value = 'true' where key = 'statements_on';
select app.api('tick_books'); select app.api('tick_books');
select test.ok('with it on the month is drafted once, and a person is asked to approve', (pg_temp.st(:'l', 1)).status = 'draft' and (select count(*) from app.todo where subject = 'statements:' || to_char(pg_temp.m(1), 'YYYY-MM')) = 1);

-- a parallel Approve and send: the redraft leaves a sent statement alone (the race itself needs two connections)
select test.ok('a draft written beside Approve and send never changes a sent statement', (select prosrc like '%where app.statement.status = ''draft'' returning * into s;%continue when s.id is null;%' from pg_proc where oid = 'app.statement_draft(uuid,date,uuid)'::regprocedure));

-- ---------- 6b. collected after the payout: the team pays the lister by hand
create function pg_temp.bal_of(l uuid, k text) returns bigint language sql as $$ select (app.lister_balance(l) ->> k)::bigint $$;
create function pg_temp.hp(p_item text) returns app.hand_payout language sql as $$ select h from app.hand_payout h where item = p_item order by created_at desc, number desc limit 1 $$;
create function pg_temp.owes(l uuid) returns bigint language sql as $$ select coalesce(sum(cents), 0)::bigint from app.statement_items(l) $$;
create function pg_temp.back(s uuid, p_ref text) returns jsonb language sql as $$
  select pg_temp.staff(s, 'staff_do', 'payment_fix', jsonb_build_object('payment_id', (select id from app.payment where reference = p_ref and status = 'succeeded'), 'do', 'back', 'reason', 'The cheque did not clear.')) $$;
create function pg_temp.charge(q uuid, p_cents integer, p_words text) returns text language plpgsql as $$
declare c app.claim; begin
  insert into app.claim (request_id, kind, amount_cents, description, status, approved_cents, decided_at) values (q, 'damage', p_cents, p_words, 'approved', p_cents, now()) returning * into c;
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Collect it', 1, 'claim', 'claim_capture', 'finance', '/staff/claims/' || c.id, 'claim-capture:' || c.id);
  return c.number; end $$;
update app.rent_request set payout_id = (select id from app.payout where reference = 'PO-MG1') where id = :'b';
select pg_temp.owes(:'l') as ow, pg_temp.bal_of(:'l', 'withdrawn_cents') as wd, pg_temp.bal_of(:'l', 'sent_cents') as se \gset
select pg_temp.charge(:'b', 4000, 'One pad was broken when it came back.') as k1n \gset
select id as k1 from app.claim where number = :'k1n' \gset
select pg_temp.hand(:'fin', jsonb_build_object('method', 'cash', 'reference_1', :'k1n', 'amount_1', '40'));
select test.ok('a late charge paid after the payout: an open line, and a To do that leads to it', (select h.cents = 4000 and h.paid_on is null and h.request_id = :'b' from pg_temp.hp(:'k1n') h) and (select url from app.todo where subject = 'claim-payout:' || :'k1' and done_at is null) = '/staff/statements?on=' || :'k1n');
select test.ok('the lister is owed it, and it does not read as withdrawn', pg_temp.owes(:'l') = :ow + 4000 and pg_temp.bal_of(:'l', 'withdrawn_cents') = :wd and pg_temp.bal_of(:'l', 'by_hand_cents') = 4000);
select test.ok('Finance has it in the list', (select count(*) = 1 and bool_and(x ->> 'cents' = '4000' and x ->> 'rental' = :'bn' and x ->> 'lister' = 'Lena Lister' and x ->> 'wait' = 'false') from jsonb_array_elements(pg_temp.staff(:'fin', 'staff_read', 'statements', '{}') -> 'by_hand') x where x ->> 'item' = :'k1n'));
select (pg_temp.hp(:'k1n')).id as h1 \gset
select test.throws('Support records no payout', format($$select pg_temp.sdo(%L, '{"do": "paid", "id": "%s", "bank_ref": "TR-1"}')$$, :'sup', :'h1'), 'role');
select test.throws('it needs a reference', format($$select pg_temp.sdo(%L, '{"do": "paid", "id": "%s"}')$$, :'fin', :'h1'), 'Enter the reference');
select test.throws('not a day to come', format($$select pg_temp.sdo(%L, jsonb_build_object('do', 'paid', 'id', %L, 'bank_ref', 'TR-1', 'day', pg_temp.d(1)))$$, :'fin', :'h1'), 'the day you paid it');
select test.throws('not a day before the money was there', format($$select pg_temp.sdo(%L, jsonb_build_object('do', 'paid', 'id', %L, 'bank_ref', 'TR-1', 'day', pg_temp.d(-1)))$$, :'fin', :'h1'), 'the day you paid it');
select pg_temp.sdo(:'fin', jsonb_build_object('do', 'paid', 'id', :'h1', 'bank_ref', 'TR-1', 'day', pg_temp.d(0)));
select test.ok('recorded: who, when and its reference, and the To do is done', (select h.paid_on = pg_temp.d(0) and h.bank_ref = 'TR-1' and h.recorded_by = :'fin' and h.paid_to = :'l' from pg_temp.hp(:'k1n') h) and not app.todo_open('claim-payout:' || :'k1'));
select test.throws('once', format($$select pg_temp.sdo(%L, '{"do": "paid", "id": "%s", "bank_ref": "TR-2"}')$$, :'fin', :'h1'), 'paid already');
select test.ok('nothing is owed for ever: the statement and the balance count it', pg_temp.owes(:'l') = :ow and pg_temp.bal_of(:'l', 'by_hand_cents') = 0 and pg_temp.bal_of(:'l', 'withdrawn_cents') = :wd + 4000 and pg_temp.bal_of(:'l', 'sent_cents') = :se + 4000);
select test.ok('no payout is made for it, and the books have it', not exists (select 1 from app.payout where party_id = :'l' and amount_cents = 4000) and pg_temp.bal('2000', 'hand_payout:' || :'h1') = 4000 and pg_temp.bal('1010', 'hand_payout:' || :'h1') = -4000);
select pg_temp.sdo(:'fin', jsonb_build_object('do', 'send', 'id', (pg_temp.st(:'l', 1)).id));
select app.statement_draft(:'l', pg_temp.m(0), null);
select test.ok('the next statement has the charge and the payment, each as its own line', (select array_agg(l.kind || ':' || l.cents order by l.kind) filter (where l.ref in (:'bn', (pg_temp.hp(:'k1n')).number)) from app.statement_line l where l.statement_id = (pg_temp.st(:'l', 0)).id) = array['payout:-4000', 'rental:4000']
  and (select title like '%by hand for ' || :'k1n' || '%TR-1%' from app.statement_line where statement_id = (pg_temp.st(:'l', 0)).id and ref = (pg_temp.hp(:'k1n')).number));
select pg_temp.back(:'fin', :'k1n');
select test.ok('the customer''s payment is taken back after that: we know the lister has it', (select in_payout from app.payment_back where reference = :'k1n' and settled_at is null));
select pg_temp.hand(:'fin', jsonb_build_object('method', 'cash', 'reference_1', :'k1n', 'amount_1', '40'));
select test.eq('paid again by the customer: the lister is not paid twice', (select count(*) from app.hand_payout where item = :'k1n'), 1::bigint);
-- taken back before the lister was paid
select pg_temp.charge(:'b', 1500, 'The power lead was not in the bag.') as k2n \gset
select id as k2 from app.claim where number = :'k2n' \gset
select pg_temp.hand(:'fin', jsonb_build_object('method', 'cash', 'reference_1', :'k2n', 'amount_1', '15'));
select pg_temp.back(:'fin', :'k2n');
select test.ok('taken back before the lister was paid: nobody pays it', (pg_temp.hp(:'k2n')).id is null and not app.todo_open('claim-payout:' || :'k2') and pg_temp.owes(:'l') = :ow);
-- extra days
insert into app.rental_extension (request_id, old_end, new_end, total_cents, currency, status, quote, pay_by, no_card)
  select id, end_date, end_date + 1, 6215, currency, 'accepted', '{"subtotal_cents": 5000, "renter_fee_cents": 500, "tax_cents": 715, "total_cents": 6215, "commission_cents": 500, "lister_earnings_cents": 4500, "billable_days": 1}', now(), true from app.rent_request where id = :'b' returning id as x1i, number as x1n \gset
select pg_temp.hand(:'fin', jsonb_build_object('method', 'cash', 'reference_1', :'x1n', 'amount_1', '62.15'));
select test.ok('extra days paid after the payout are an open line too', (pg_temp.hp(:'x1n')).cents = 4500 and pg_temp.owes(:'l') = :ow + 4500 and app.todo_open('extra-days-payout:' || :'x1i'));
select pg_temp.back(:'fin', :'x1n');
select test.throws('not paid while the customer''s money is not there', format($$select pg_temp.sdo(%L, '{"do": "paid", "id": "%s", "bank_ref": "TR-3"}')$$, :'fin', (pg_temp.hp(:'x1n')).id), 'taken back');
select pg_temp.staff(:'fin', 'staff_do', 'payment_fix', jsonb_build_object('do', 'close', 'back_id', (select id from app.payment_back where reference = :'x1n' and settled_at is null), 'reason', 'They will not pay it.'));
select test.ok('let go: the lister does not earn it, and nothing stays owed', (pg_temp.hp(:'x1n')).id is null and pg_temp.owes(:'l') = :ow and not app.todo_open('extra-days-payout:' || :'x1i') and (select amount_cents = :be and status = 'sent' from app.payout where reference = 'PO-MG1'));
select test.ok('one person is paid once: the lines lock with the rental', (select prosrc like '%from app.rent_request where id = (select x.request_id%for update;%from app.hand_payout where id%for update;%' from pg_proc where proname = 'hand_payout_paid'));

-- ---------- 7. expenses
create function pg_temp.ex(s uuid, p jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'expense_do', p) $$;
select test.throws('Support adds no expense', format($$select pg_temp.ex(%L, '{"do": "add"}')$$, :'sup'), 'role');
select pg_temp.ex(:'fin', '{"do": "add", "vendor": "Paper Shop", "what": "Labels", "account": "5120", "amount": "113", "tax": "13"}') as x1 \gset
select :'x1'::jsonb ->> 'id' as xid \gset
select test.ok('it is in the books: cost, tax, bank', pg_temp.bal('5120', 'expense:' || :'xid') = 10000 and pg_temp.bal('1300', 'expense:' || :'xid') = 1300 and pg_temp.bal('1010', 'expense:' || :'xid') = -11300);
select test.throws('the same one twice is asked about', format($$select pg_temp.ex(%L, '{"do": "add", "vendor": "paper shop", "what": "Labels", "account": "5120", "amount": "113"}')$$, :'fin'), 'there already');
select test.ok('pressed twice at once: one waits for the other before it looks', (select strpos(prosrc, 'pg_advisory_xact_lock(hashtext(''app.expense''))') between 1 and strpos(prosrc, 'exists (select 1 from app.expense x') from pg_proc where oid = 'app.d_expense_do(jsonb)'::regprocedure));
select test.throws('no day in the future', format($$select pg_temp.ex(%L, jsonb_build_object('do', 'add', 'vendor', 'Paper Shop', 'what', 'Labels', 'account', '5120', 'amount', '9', 'day', pg_temp.d(1)))$$, :'fin'), 'today or before');
select test.throws('the tax is a part of it', format($$select pg_temp.ex(%L, '{"do": "add", "vendor": "Paper Shop", "what": "Labels", "account": "5120", "amount": "9", "tax": "9"}')$$, :'fin'), 'less than it');
select test.throws('a made up file is refused', format($$select pg_temp.staff(%L, 'staff_do', 'expense_receipt', '{"id": "%s", "key": "listing/x.jpg", "content_type": "image/jpeg"}')$$, :'fin', :'xid'), 'did not arrive');
select pg_temp.staff(:'fin', 'staff_do', 'expense_receipt', jsonb_build_object('id', :'xid', 'key', 'receipt/' || replace(:'xid', '-', '') || '/' || md5('r') || '.pdf', 'content_type', 'application/pdf'));
select test.ok('the receipt is on it, and the store knows the file', (pg_temp.staff(:'fin', 'staff_read', 'expenses', jsonb_build_object('file', :'xid'))) ->> 'type' = 'application/pdf' and app.upload_known('receipt/' || replace(:'xid', '-', '') || '/' || md5('r') || '.pdf'));
select pg_temp.ex(:'fin', jsonb_build_object('do', 'add', 'vendor', 'City Parking', 'what', 'Parking at the demo day', 'account', '5140', 'amount', '20', 'staff_id', :'fin')) ->> 'id' as x2 \gset
select test.ok('paid by a team member: we owe it', pg_temp.bal('2500', 'expense:' || :'x2') = -2000 and (pg_temp.staff(:'fin', 'staff_read', 'expenses', '{}')) @> '{"owed": [{"cents": 2000}]}');
select test.throws('nobody marks their own as paid back', format($$select pg_temp.ex(%L, '{"do": "paid_back", "id": "%s"}')$$, :'fin', :'x2'), 'Another person');
select pg_temp.ex(:'fin2', jsonb_build_object('do', 'paid_back', 'id', :'x2'));
select test.ok('paid back: nothing is owed', pg_temp.bal('2500', 'expense%:' || :'x2') = 0 and pg_temp.bal('1010', 'expense_back:' || :'x2') = -2000);
select test.throws('once', format($$select pg_temp.ex(%L, '{"do": "paid_back", "id": "%s"}')$$, :'fin2', :'x2'), 'paid back already');
select pg_temp.ex(:'fin', jsonb_build_object('do', 'void', 'id', :'xid', 'reason', 'Entered twice'));
select test.ok('taken off: the books are back to zero, the line stays', pg_temp.bal('5120', 'expense%:' || :'xid') = 0 and pg_temp.bal('1010', 'expense%:' || :'xid') = 0 and (select voided_at is not null from app.expense where id = :'xid'));
select pg_temp.ex(:'fin', jsonb_build_object('do', 'plan_add', 'vendor', 'Mail Tool', 'what', 'Email sending', 'account', '5100', 'amount', '22.60', 'tax', '2.60', 'every', 'month', 'day', pg_temp.d(-1))) ->> 'id' as pl \gset
select pg_temp.ex(:'fin', jsonb_build_object('do', 'plan_record', 'id', :'pl', 'amount', '45.20')) ->> 'id' as x3 \gset
select test.ok('a subscription is recorded on its day and moves a month on', (select amount_cents = 4520 and tax_cents = 520 and spent_on = pg_temp.d(-1) and plan_id = :'pl' from app.expense where id = :'x3') and (select next_on = (pg_temp.d(-1) + interval '1 month')::date from app.expense_plan where id = :'pl'));
select test.eq('one To do a month, with what is missing', (select count(*) from app.todo where subject like 'expenses:%' and role = 'finance' and url = '/staff/expenses'), 0::bigint);
delete from app.books_month;
select app.api('tick_books'); select app.api('tick_books');
select test.eq('and it comes once', (select count(*) from app.todo where subject = 'expenses:' || to_char(pg_temp.m(1), 'YYYY-MM')), 1::bigint);
select pg_temp.ex(:'fin', jsonb_build_object('do', 'plan_end', 'id', :'pl'));
select test.ok('the books are in balance', not exists (select 1 from app.journal_line group by journal_id having sum(debit_cents) <> sum(credit_cents)));
select test.ok('no browser role reads any of it', (select bool_and(not has_table_privilege(r, t, 'select')) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['app.invoice', 'app.statement', 'app.statement_line', 'app.expense', 'app.expense_plan', 'app.books_month', 'app.hand_payout']) t));

update app.setting s set value = o.value from mg_settings o where o.key = s.key;
