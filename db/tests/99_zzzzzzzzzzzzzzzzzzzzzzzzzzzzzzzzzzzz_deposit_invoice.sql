-- 0299 (REQ-150): documents to sign are chased, two days between two offers, a holiday greeting for listers, a held deposit on an invoice.
-- By hand: an invoice of 300.00 and 13% is 339.00. A hold of 200.00 pays 200.00 and leaves 139.00. A hold of 500.00 pays 339.00, leaves nothing, and 161.00 goes back.
select test.suite('Deposit on an invoice');
create temp table di_settings as select key, value from app.setting where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required', 'skip_closed_days', 'request_max_days', 'claim_finance_limit_cents', 'refund_admin_above_cents', 'wallet_on', 'invite_mail_address', 'email_ses_daily_cap');
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required', 'skip_closed_days', 'wallet_on');
update app.setting set value = '90' where key = 'request_max_days';
update app.setting set value = '30000' where key in ('claim_finance_limit_cents', 'refund_admin_above_cents');
select app.api('account_register', '{"email": "dilister@example.test", "name": "Livia Hask", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "direnter@example.test", "name": "Rupert Vane", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
select test.mk_staff('DiFin', 'finance') as fin \gset
select test.mk_staff('DiAdm', 'admin') as adm \gset
select test.mk_staff('DiSup', 'support') as sup \gset
create function pg_temp.d(n integer) returns date language sql as $$ select app.toronto_today() + n $$;
-- a closed rental with its deposit still held
create function pg_temp.rental(l uuid, r uuid, p_title text, p_day integer, p_hold bigint) returns uuid language plpgsql as $$
declare v uuid; q uuid; h uuid; s text; begin
  update app.listing set status = 'archived' where account_id = l;
  v := (app.api('listing_start', jsonb_build_object('account_id', l)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', l, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', '50', 'description', 'Clean, complete and ready to use for a gig or a week of practice.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/di/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  s := app.api('listing_submit', jsonb_build_object('account_id', l, 'id', v)) ->> 'slug';
  update app.listing set instant_book = false where id = v;
  q := (app.api('request_create', jsonb_build_object('slug', s, 'account_id', r, 'start', pg_temp.d(p_day), 'end', pg_temp.d(p_day + 1))) ->> 'id')::uuid;
  insert into app.payment (reference, party_id, kind, status, amount_cents, currency, intent_id, capture_before) select number, r, 'hold', 'authorized', p_hold, 'cad', 'pi_di_' || p_day, now() + interval '5 days' from app.rent_request where id = q returning id into h;
  update app.rent_request set status = 'closed', closed_at = now() - interval '3 days', deposit_cents = p_hold, deposit_payment_id = h where id = q; return q; end $$;
create function pg_temp.q(p uuid) returns app.rent_request language sql as $$ select q from app.rent_request q where id = p $$;
create function pg_temp.i(p text) returns app.invoice language sql as $$ select i from app.invoice i where id = p::uuid $$;
create function pg_temp.do(s uuid, p jsonb) returns jsonb language sql as $$ select app.door(s, 'aal2', 'staff_do', 'invoice_do', p) $$;
create function pg_temp.say(s uuid, n text, p jsonb) returns text language plpgsql as $$ begin return app.door(s, 'aal2', 'staff_do', n, p)::text; exception when others then return sqlerrm; end $$;
create function pg_temp.draft(p_number text, p_price text default '300', p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('do', 'save', 'to_name', 'Rupert Vane', 'to_email', 'direnter@example.test', 'text_1', 'A new case for the amplifier', 'price_1', p_price, 'tax_percent', '13', 'rental', p_number, 'use_deposit', 'on') || p_more $$;
create function pg_temp.bal(p_code text, p_key text) returns bigint language sql as $$
  select coalesce(sum(l.credit_cents - l.debit_cents), 0)::bigint from app.journal_line l join app.journal j on j.id = l.journal_id where l.account_code = p_code and j.source_key = p_key $$;

-- ---------- partly: the hold is smaller than the invoice
select pg_temp.rental(:'l', :'r', 'Guitar amplifier', 20, 20000) as a \gset
select number as an, deposit_payment_id as ah from app.rent_request where id = :'a' \gset
select test.ok('only Finance and an Admin', pg_temp.say(:'sup', 'invoice_do', pg_temp.draft(:'an')) like '%role%');
select test.ok('the wrong rental: the deposit of another person', pg_temp.say(:'fin', 'invoice_do', pg_temp.draft(:'an', '300', '{"to_email": "other@example.test"}')) like '%belongs to another person%');
select test.ok('a rental that is not there, and none at all', pg_temp.say(:'fin', 'invoice_do', pg_temp.draft('AJ-0')) like 'There is no rental AJ-0%' and pg_temp.say(:'fin', 'invoice_do', pg_temp.draft('')) like 'Write the number%');
select pg_temp.do(:'fin', pg_temp.draft(:'an')) ->> 'id' as i1 \gset
select test.ok('the database decides the amount: all that is held, 139.00 left', (select i.total_cents = 33900 and i.deposit_cents = 20000 and i.status = 'draft' from pg_temp.i(:'i1') i) and (select app.door(:'fin', 'aal2', 'staff_read', 'invoices', jsonb_build_object('id', :'i1')) @> '{"left_cents": 13900, "held_cents": 20000}'));
select test.ok('a second invoice does not use it too', pg_temp.say(:'fin', 'invoice_do', pg_temp.draft(:'an')) like 'Invoice AJV-% uses the deposit%');
select test.ok('it waits for the invoice: not by itself, not by hand, also not by an Admin with a reason', app.deposit_blockers(:'a') @> '[{"kind": "invoice"}]' and pg_temp.say(:'adm', 'deposit_release', jsonb_build_object('id', :'a', 'reason', 'They asked for it nicely')) like 'Invoice AJV-% uses this deposit%');
select test.ok('the rental says it', app.door(:'fin', 'aal2', 'staff_read', 'request_more', jsonb_build_object('id', :'a')) -> 'deposit_invoice' @> '{"cents": 20000, "collected": false}');
select pg_temp.do(:'fin', pg_temp.draft(:'an', '100', jsonb_build_object('id', :'i1')));
select test.eq('never more than the invoice', (pg_temp.i(:'i1')).deposit_cents, 11300::bigint);
select pg_temp.do(:'fin', pg_temp.draft(:'an', '100', jsonb_build_object('id', :'i1', 'use_deposit', '')));
select test.ok('unticked: the deposit is as it was', (pg_temp.i(:'i1')).deposit_request_id is null and app.deposit_blockers(:'a') = '[]');
select pg_temp.do(:'fin', pg_temp.draft(:'an', '300', jsonb_build_object('id', :'i1')));
-- a draft is cancelled: the hold is where it was
select pg_temp.do(:'fin', jsonb_build_object('do', 'void', 'id', :'i1', 'reason', 'Written twice'));
select test.ok('a cancelled draft leaves the hold in place, and nothing was asked back', (pg_temp.i(:'i1')).deposit_cents = 0 and (select status from app.payment where id = :'ah') = 'authorized' and (pg_temp.q(:'a')).deposit_released_at is null and app.deposit_blockers(:'a') = '[]' and not exists (select 1 from app.refund_ask where payment_id = :'ah'));
select pg_temp.do(:'fin', pg_temp.draft(:'an')) ->> 'id' as i2 \gset
update app.rent_request set status = 'returned' where id = :'a';
select test.ok('not while the lister can still report damage', pg_temp.say(:'fin', 'invoice_do', jsonb_build_object('do', 'send', 'id', :'i2')) like '%is not closed yet%');
update app.rent_request set status = 'closed' where id = :'a';
insert into app.claim (request_id, number, kind, description, amount_cents, status) select :'a', 'AJX-DI-1', (select code from app.charge_type limit 1), 'A scratch on the front', 5000, 'open' returning id as cl \gset
select test.ok('not while a claim is open', pg_temp.say(:'fin', 'invoice_do', jsonb_build_object('do', 'send', 'id', :'i2')) like 'A claim on % is still open%');
update app.claim set status = 'approved', approved_cents = 5000 where id = :'cl';
select test.ok('and the claim does not take the deposit of the invoice', pg_temp.say(:'fin', 'claim_capture', jsonb_build_object('id', :'cl')) like 'Invoice AJV-% uses this deposit%');
update app.claim set status = 'withdrawn' where id = :'cl';
-- sent: the processor is asked for exactly that amount, once
select pg_temp.do(:'fin', jsonb_build_object('do', 'send', 'id', :'i2')) as c \gset
select test.ok('the server is told what to collect, and nothing is sent yet', :'c'::jsonb -> 'collect' = jsonb_build_object('intent_id', 'pi_di_20', 'amount_cents', 20000) and not :'c'::jsonb ? 'notices' and (pg_temp.i(:'i2')).status = 'draft');
select test.ok('a second press waits', pg_temp.say(:'fin', 'invoice_do', jsonb_build_object('do', 'send', 'id', :'i2')) like '%being collected now%');
select test.ok('and it is not cancelled in between', pg_temp.say(:'fin', 'invoice_do', jsonb_build_object('do', 'void', 'id', :'i2', 'reason', 'Changed my mind')) like '%being collected now%');
select test.eq('said without the money in the books: nothing happens', app.api('invoice_collected', jsonb_build_object('id', :'i2')) ->> 'collected', 'false');
select app.api('invoice_collected', jsonb_build_object('id', :'i2', 'failed', true));
select test.ok('the bank said no: the draft and the hold are as before', (select i.status = 'draft' and i.deposit_asked_at is null and i.deposit_cents = 20000 from pg_temp.i(:'i2') i) and (select status from app.payment where id = :'ah') = 'authorized');
select pg_temp.do(:'fin', jsonb_build_object('do', 'send', 'id', :'i2'));
select app.hold_captured('pi_di_20', 20000);
select app.api('invoice_collected', jsonb_build_object('id', :'i2')) as n \gset
select test.ok('the email says the deposit and what is left', :'n'::jsonb #> '{notices,0,data}' @> '{"total_cents": 33900, "deposit_cents": 20000, "left_cents": 13900, "rest_cents": 0}' and :'n'::jsonb #>> '{notices,0,to,0}' = 'direnter@example.test');
select test.eq('told once', app.api('invoice_collected', jsonb_build_object('id', :'i2')) -> 'notices', '[]'::jsonb);
select number as i2n, view_key as i2k from app.invoice where id = :'i2' \gset
select test.ok('only the rest is open, everywhere', (pg_temp.i(:'i2')).status = 'sent' and app.owed_cents(:'i2n') = 13900 and app.back_left(:'i2n') = 13900 and (select cents from app.owed_open() where ref = :'i2n') = 13900 and app.api('invoice_view', jsonb_build_object('key', :'i2k')) @> '{"left_cents": 13900, "deposit_cents": 20000}');
select test.eq('the pay link asks for the rest', app.api('invoice_begin', jsonb_build_object('key', :'i2k', 'token_sha256', encode(sha256('di1'), 'hex'))) ->> 'amount_cents', '13900');
select test.ok('a deposit used this way is not given back', (pg_temp.q(:'a')).deposit_released_at is not null and pg_temp.say(:'adm', 'deposit_release', jsonb_build_object('id', :'a', 'reason', 'They asked for it nicely')) like 'There is no deposit hold in place%');
select test.ok('nor used a second time', pg_temp.say(:'fin', 'invoice_do', pg_temp.draft(:'an')) like 'Invoice AJV-% uses the deposit%');
select test.eq('a later claim does not count it as its own', app.owed_cents('AJX-DI-1'), 0::bigint);
select test.ok('the renter reads it on the rental', app.api('rental_money', jsonb_build_object('account_id', :'r', 'id', :'a')) -> 'deposit_invoice' = jsonb_build_object('number', :'i2n', 'cents', 20000, 'void', false) and app.api('rental_money', jsonb_build_object('account_id', :'l', 'id', :'a')) ->> 'deposit_invoice' is null);
-- the books: 20000 of 33900 is 17699.12 of the price and 2300.88 of the tax. Whole cents: each rounded down, the cent that is left on the first. None of it is the lister's
select app.ledger_payment((select y from app.payment y where id = :'ah'));
select test.eq('the books: our income and its tax, not the lister', pg_temp.bal('4040', 'pay:' || :'ah') || ' ' || pg_temp.bal('2100', 'pay:' || :'ah') || ' ' || pg_temp.bal('2000', 'pay:' || :'ah'), '17700 2300 0');
-- cancelled after it was collected
select pg_temp.do(:'fin', jsonb_build_object('do', 'void', 'id', :'i2', 'reason', 'The case was returned'));
select test.ok('cancelled: the money goes back as one refund, within the limit', (select count(*) = 1 and bool_and(a.amount_cents = 20000 and a.status = 'approved' and a.reason like 'Invoice ' || :'i2n' || ' was cancelled%') from app.refund_ask a where a.payment_id = :'ah'));
select test.ok('not twice', pg_temp.say(:'fin', 'invoice_do', jsonb_build_object('do', 'void', 'id', :'i2', 'reason', 'Once more')) like 'A paid invoice%' and (select count(*) from app.refund_ask where payment_id = :'ah') = 1);
select test.ok('already used and given back: not for a new invoice', pg_temp.say(:'fin', 'invoice_do', pg_temp.draft(:'an')) like '%used or given back already%');
insert into app.payment (reference, party_id, kind, status, amount_cents, captured_cents, currency, parent_id, refund_id) values (:'an', :'r', 'refund', 'succeeded', 20000, 0, 'cad', :'ah', 're_di_1') returning id as rf \gset
update app.refund_ask set status = 'done', refund_id = 're_di_1' where payment_id = :'ah';
select app.ledger_refund((select y from app.payment y where id = :'rf'));
select test.eq('the books turn it round', pg_temp.bal('4900', 'refund:' || :'rf') || ' ' || pg_temp.bal('2100', 'refund:' || :'rf') || ' ' || pg_temp.bal('2000', 'refund:' || :'rf'), '-17700 -2300 0');

-- ---------- more is held than the invoice needs
select pg_temp.rental(:'l', :'r', 'Bass amplifier', 24, 50000) as b \gset
select number as bn, deposit_payment_id as bh from app.rent_request where id = :'b' \gset
select pg_temp.do(:'fin', pg_temp.draft(:'bn')) ->> 'id' as i3 \gset
select test.ok('above the Finance limit an Admin sends it', pg_temp.say(:'fin', 'invoice_do', jsonb_build_object('do', 'send', 'id', :'i3')) like '%an Admin sends the invoice%');
select test.eq('339.00 of the 500.00 is asked', pg_temp.do(:'adm', jsonb_build_object('do', 'send', 'id', :'i3')) #>> '{collect,amount_cents}', '33900');
select app.hold_captured('pi_di_24', 33900);
-- the answer was lost: the tick finishes it
update app.invoice set deposit_asked_at = now() - interval '6 minutes' where id = :'i3';
select test.ok('the tick finishes it, and the invoice is paid with nothing left', exists (select 1 from jsonb_array_elements(app.api('tick_books') -> 'notices') e where e #>> '{data,left_cents}' = '0' and e #>> '{data,rest_cents}' = '16100') and (select i.status = 'paid' and i.paid_at is not null and i.payment_id is null and i.deposit_cents = 33900 from pg_temp.i(:'i3') i));
select test.ok('nothing is open on it', app.owed_cents((pg_temp.i(:'i3')).number) = 0 and not exists (select 1 from app.owed_open() where ref = (pg_temp.i(:'i3')).number));
select pg_temp.do(:'fin', jsonb_build_object('do', 'void', 'id', :'i3', 'reason', 'The case was returned'));
select test.ok('cancelled by Finance above the limit: an Admin decides the refund', (select a.status = 'waiting' and a.amount_cents = 33900 from app.refund_ask a where a.payment_id = :'bh') and exists (select 1 from app.todo t join app.refund_ask a on t.subject = 'refund:' || a.id where a.payment_id = :'bh' and t.role = 'admin' and t.done_at is null) and (pg_temp.i(:'i3')).status = 'void');

-- ---------- already returned, ended, another currency
select pg_temp.rental(:'l', :'r', 'Keyboard stand', 28, 20000) as e \gset
select number as en from app.rent_request where id = :'e' \gset
update app.rent_request set deposit_released_at = now() where id = :'e';
select test.ok('already returned', pg_temp.say(:'fin', 'invoice_do', pg_temp.draft(:'en')) like '%used or given back already%');
update app.rent_request set deposit_released_at = null where id = :'e';
update app.payment set capture_before = now() - interval '1 minute' where intent_id = 'pi_di_28';
select test.ok('a hold that ended is not held', pg_temp.say(:'fin', 'invoice_do', pg_temp.draft(:'en')) like 'No deposit is held%');
update app.payment set capture_before = now() + interval '5 days', currency = 'usd' where intent_id = 'pi_di_28';
select test.ok('another currency is refused', pg_temp.say(:'fin', 'invoice_do', pg_temp.draft(:'en')) like 'This deposit is in USD%');
update app.payment set currency = 'cad' where intent_id = 'pi_di_28';

-- ---------- two people at once, in two sessions: one keeps the deposit
select set_config('di.p', pg_temp.draft(:'en')::text, false) as dp \gset
\setenv DI_P :dp
\setenv DI_A :fin
\setenv DI_B :adm
\! for s in "$DI_A" "$DI_B"; do printf "begin; select app.door('%s', 'aal2', 'staff_do', 'invoice_do', '%s'); select pg_sleep(0.5); commit;" "$s" "$DI_P" | psql "$DATABASE_URL" -q >/dev/null 2>&1 & done; wait
select test.ok('two at once: one invoice uses it', (select count(*) = 1 and min(deposit_cents) = 20000 from app.invoice where deposit_request_id = :'e'));
select id as i4 from app.invoice where deposit_request_id = :'e' \gset
select set_config('di.p', jsonb_build_object('do', 'send', 'id', :'i4')::text, false) as dp \gset
\setenv DI_P :dp
\! for s in "$DI_A" "$DI_B"; do printf "begin; select app.door('%s', 'aal2', 'staff_do', 'invoice_do', '%s'); select pg_sleep(0.5); commit;" "$s" "$DI_P" | psql "$DATABASE_URL" -q >/dev/null 2>&1 & done; wait
select test.eq('two presses of Send: asked once', (select count(*) from app.audit_log where action = 'invoice.deposit' and subject = :'i4'), 1::bigint);
select app.api('invoice_collected', jsonb_build_object('id', :'i4', 'failed', true));
-- a draft that is forgotten
update app.invoice set created_at = now() - interval '3 days' where id = :'i4';
select app.api('tick_books');
select test.ok('a draft that keeps a deposit for days: Finance hears it, once', (select count(*) from app.todo where subject = 'invoice-deposit:' || :'i4' and role = 'finance') = 1);
select pg_temp.do(:'fin', jsonb_build_object('do', 'void', 'id', :'i4', 'reason', 'Not needed any more'));
select test.ok('and it closes with the draft', not app.todo_open('invoice-deposit:' || :'i4'));

-- ---------- two days between two offers
insert into app.notification_outbox (to_address, subject, html, body_text, category, template, unsubscribe_url, created_at) values ('Direnter@example.test', 'News', 'x', 'x', 'marketing', 'promo_mail', 'https://site.example.test/u', now() - interval '1 day'), ('dilister@example.test', 'Receipt', 'x', 'x', 'transactional', 'rental_receipt', null, now());
select test.ok('an offer yesterday: rest. A receipt is no offer', not app.marketing_rested('direnter@example.test') and app.marketing_rested('dilister@example.test') and app.marketing_rested('direnter@example.test', now() + interval '25 hours'));
select test.eq('every job that sends an offer asks it', (select string_agg(x, ' ') from unnest(array['offer_mail_may', 'promo_mail_next', 'lead_follow', 'lead_followups', 'source_claim_release', 'greeting_next']) x where not exists (select 1 from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname = x and p.prosrc like '%marketing_rested%')), null);
insert into app.contact_consent (email, brand_id, channel, status, basis, at) select e, 'ajar', 'email', 'granted', 'express', '2026-01-01' from unnest(array['direnter@example.test', 'dilister@example.test']) e;
update app.setting set value = '"1 Example Street, Toronto ON M5V 0A1"' where key = 'invite_mail_address';
update app.setting set value = '5000' where key = 'email_ses_daily_cap';
select app.api('text_stops_set', '{"numbers": []}');
insert into app.promo_mail (subject, body, status, send_on, created_by) values ('Tents for the summer', 'We have new tents near you. Have a look at them when you plan your trip.', 'sending', app.toronto_today(), :'adm') returning id as pm \gset
insert into app.promo_mail_send (mail_id, email) values (:'pm', 'direnter@example.test'), (:'pm', 'dilister@example.test');
select test.eq('who had an offer yesterday waits, the other one gets it', (select string_agg(e ->> 'email', ' ') from jsonb_array_elements(app.promo_mail_next(500, app.toronto_today()::timestamp at time zone 'America/Toronto' + interval '12 hours')) e where e ->> 'mail_id' = :'pm'), 'dilister@example.test');
select test.eq('and is not dropped', (select status || ' ' || tries from app.promo_mail_send where mail_id = :'pm' and email = 'direnter@example.test'), 'waiting 0');
select test.eq('two days later it is their turn', (select string_agg(e ->> 'email', ' ') from jsonb_array_elements(app.promo_mail_next(500, app.toronto_today()::timestamp at time zone 'America/Toronto' + interval '2 days 12 hours')) e where e ->> 'mail_id' = :'pm' and e ->> 'email' = 'direnter@example.test'), 'direnter@example.test');
delete from app.promo_mail where id = :'pm';
-- the greeting of a holiday goes to listers we work with
update app.account set lister_status = 'approved' where id = :'l';
update app.listing set status = 'published' where id = (pg_temp.q(:'e')).listing_id;
select test.ok('an approved lister with a live listing is greeted, a renter is not', exists (select 1 from app.greeting_partners() where email = 'dilister@example.test') and not exists (select 1 from app.greeting_partners() where email = 'direnter@example.test'));
update app.account set suspended_at = now() where id = :'l';
select test.ok('a suspended one is not', not exists (select 1 from app.greeting_partners() where email = 'dilister@example.test'));
update app.account set suspended_at = null where id = :'l';

-- ---------- documents to sign
create function pg_temp.at(p_hour integer, p_day integer default 0) returns timestamptz language sql as $$ select ((now() at time zone 'America/Toronto')::date + p_day + make_time(p_hour, 0, 0)) at time zone 'America/Toronto' $$;
insert into app.sign_doc (title, status, desk, file_key, file_sha256, bytes, pages, sent_key, sent_sha256, sent_at)
  values ('Terms of the year', 'sent', 'support', 'sign/2027/01/' || gen_random_uuid() || '.pdf', repeat('a', 64), 9, 1, 'sign/2027/01/' || gen_random_uuid() || '.pdf', repeat('b', 64), pg_temp.at(0, -2)) returning id as doc \gset
insert into app.sign_doc_signer (doc_id, place, name, email, told_at, told_count, link_until) values (:'doc', 0, 'Wanda Waits', 'diwanda@example.test', pg_temp.at(10, -2), 1, now() + interval '14 days');
delete from app.notice_once where code = 'sign_docs_chase';
select test.eq('not before the morning', app.sign_docs_morning(pg_temp.at(7)), '[]'::jsonb);
select app.sign_docs_morning(pg_temp.at(9)) as s1 \gset
select test.ok('two days later a reminder by itself', exists (select 1 from jsonb_array_elements(:'s1'::jsonb) m where m ->> 'to' = 'diwanda@example.test' and m ->> 'code' = 'document_reminder'));
select test.eq('one run a day', app.sign_docs_morning(pg_temp.at(10)), '[]'::jsonb);
update app.sign_doc_signer set told_at = pg_temp.at(9, -5), told_count = 4 where doc_id = :'doc';
select app.sign_docs_morning(pg_temp.at(9, 1));
select test.ok('after the last one the desk gets a To do to call', (select title like 'Call Wanda Waits: % is not signed yet' from app.todo where subject = 'sign_doc:' || :'doc' and done_at is null));
update app.sign_doc set status = 'withdrawn' where id = :'doc';
select test.ok('withdrawn: it closes', not app.todo_open('sign_doc:' || :'doc'));
delete from app.notice_once where code = 'sign_docs_chase';
update app.setting s set value = d.value from di_settings d where d.key = s.key;
