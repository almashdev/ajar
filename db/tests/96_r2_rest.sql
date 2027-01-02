-- R2, the rest: rental terms signed with each rental (YP-15), Book it now, holds and conflicting dates, cancelling with
-- the refund tiers, notices (email, account update, text only when urgent), the shop page (YP-05), files on a listing
-- (YP-11), category attributes and filters (YP-12), map search (YP-13), acting as a member (YP-16), content (YP-17).
select test.suite('r2_rest');
update app.setting set value = 'false' where key = 'id_check_on';  -- ID checks have their own suite (99_yp_ids)
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "shoplister@example.test", "name": "Sam Shop", "password_hash": "x"}') ->> 'id' as lister \gset
select app.api('account_register', '{"email": "shoprenter@example.test", "name": "Rae Renter", "password_hash": "x"}') ->> 'id' as renter \gset
update app.account set email_verified_at = now(), lister_status = 'approved', phone = '+14165550101' where id in (:'lister', :'renter');
select test.mk_staff('Ann', 'admin') as adm \gset
select test.mk_staff('Sid', 'support') as sup \gset
select test.mk_staff('Mira', 'marketing') as mkt \gset
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create function pg_temp.listing(p_lister uuid, p_title text, p_cat text, p_place text) returns text language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', p_cat, 'place_id', p_place, 'condition', 'good', 'price_day', '40',
    'description', 'Clean, complete and ready to use. Comes with every part shown in the photos.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/r2/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  return app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v)) ->> 'slug';
end $$;
select pg_temp.listing(:'lister', 'Camping tent for four', 'outdoor-camping', 'toronto') as s1 \gset
select pg_temp.listing(:'lister', 'Folding camp chairs', 'outdoor-camping', 'mississauga') as s2 \gset
select pg_temp.listing(:'lister', 'Cordless drill kit', 'tools', 'hamilton') as s3 \gset
select id as l1 from app.listing where slug = :'s1' \gset
-- the save refuses contact details in terms; an older text is still masked when printed
update app.listing set terms = '## Return it dry' || chr(10) || 'Call me at 416 555 0199 if late.' where id = :'l1';

-- ------------------------------------------------------------------ the rental terms (YP-15)
select (app.api('request_create', jsonb_build_object('slug', :'s1', 'account_id', :'renter', 'start', pg_temp.d(5), 'end', pg_temp.d(6))) ->> 'id') as q1 \gset
select app.api('request_answer', jsonb_build_object('account_id', :'lister', 'id', :'q1', 'action', 'accept'));
select app.api('pay_begin', jsonb_build_object('account_id', :'renter', 'id', :'q1', 'token_sha256', repeat('d', 64))) as b1 \gset
select app.api('terms_begin', jsonb_build_object('token_sha256', repeat('d', 64))) as t1 \gset
select test.ok('the terms carry the lister''s text without heading marks or contact details', (:'t1'::jsonb #>> '{fields,lister_terms}') !~ '^#' and (:'t1'::jsonb #>> '{fields,lister_terms}') !~ '555 0199' and (:'t1'::jsonb #>> '{fields,lister_terms}') ~ 'Return it dry');
select test.eq('the card waits until the terms are signed', app.api('pay_ready', jsonb_build_object('token_sha256', repeat('d', 64))) ->> 'signed', 'false');
-- what the server does with kit esign: a sign request with the fields as they are now, then the signature
select app.sign_request_create(null, jsonb_build_object('token_sha256', repeat('e', 64), 'agreement_version_id', (select id from app.agreement_version where kind = 'rental_terms' order by version desc limit 1), 'subject', :'t1'::jsonb ->> 'subject',
  'party_id', :'renter', 'signer_name', 'Rae Renter', 'signer_email', 'shoprenter@example.test', 'fields', :'t1'::jsonb -> 'fields', 'content_sha256', repeat('f', 64), 'expires_at', now() + interval '1 day')) as sr \gset
update app.listing set terms = 'Completely different terms now.' where id = :'l1';
select app.sign_complete(repeat('e', 64), jsonb_build_object('method', 'typed', 'signed_name', 'Rae Renter', 'consent', true, 'content_sha256', repeat('f', 64), 'consent_text', 'I agree to sign electronically.', 'ip', '127.0.0.1', 'user_agent', 'test'));
select test.ok('signing marks the rental signed and the card shows', (select signed_at is not null and sign_request_id = :'sr' from app.rent_request where id = :'q1') and (app.api('pay_ready', jsonb_build_object('token_sha256', repeat('d', 64))) ->> 'signed')::boolean);
select test.ok('the signed terms keep the lister''s text as it was', (select fields ->> 'lister_terms' from app.sign_request where id = :'sr') ~ 'Return it dry');
select test.ok('the platform clauses are fixed text that a lister cannot replace', (select body from app.agreement_version where kind = 'rental_terms' and version = 1) ~ '## Which terms apply' and (select count(*) from app.agreement_version where kind = 'rental_terms') >= 1);
select test.ok('a signed copy is queued once', exists (select 1 from app.pdf_job where kind = 'signed_copy' and ref = :'sr'));

-- ------------------------------------------------------------------ Book it now, drafts and holds
-- 0291: Marketing is sales, and books too
select test.throws('Finance cannot book for a renter', format($$select app.door(%L, 'aal2', 'staff_do', 'book_now', '{"slug": "%s", "renter_email": "shoprenter@example.test", "start": "%s", "end": "%s", "reason": "asked by phone"}')$$, test.mk_staff('BookFin', 'finance'), :'s2', pg_temp.d(9), pg_temp.d(10)), 'role cannot');
select test.throws('a reason is needed', format($$select app.door(%L, 'aal2', 'staff_do', 'book_now', '{"slug": "%s", "renter_email": "shoprenter@example.test", "start": "%s", "end": "%s", "reason": ""}')$$, :'sup', :'s2', pg_temp.d(9), pg_temp.d(10)), 'Write why');
select app.door(:'sup', 'aal2', 'staff_do', 'book_now', jsonb_build_object('slug', :'s2', 'renter_email', 'shoprenter@example.test', 'start', pg_temp.d(9), 'end', pg_temp.d(10), 'reason', 'Asked by phone', 'price', '70')) as bn \gset
select test.ok('Support books it: accepted for the renter to sign and pay, with the reason and the price', (select status = 'accepted' and booked_by = :'sup' and subtotal_cents = 7000 and book_now_reason = 'Asked by phone' from app.rent_request where id = (:'bn'::jsonb ->> 'id')::uuid));
select test.ok('the audit names who booked it', exists (select 1 from app.audit_log where action = 'rental.book_now' and actor = :'sup' and subject = :'bn'::jsonb ->> 'id'));
select app.door(:'sup', 'aal2', 'staff_do', 'draft_save', '{"kind": "book_now", "title": "Tent for Rae", "data": {"slug": "x"}}') ->> 'id' as dr \gset
select test.ok('a draft is kept for the person who wrote it only', jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'drafts')) = 1 and jsonb_array_length(app.door(:'adm', 'aal2', 'staff_read', 'drafts')) = 0);
select app.door(:'sup', 'aal2', 'staff_do', 'draft_close', jsonb_build_object('id', :'dr'));
select test.eq('a closed draft is gone', jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'drafts')), 0);
select app.door(:'sup', 'aal2', 'staff_do', 'hold_set', jsonb_build_object('slug', :'s3', 'start', pg_temp.d(3), 'end', pg_temp.d(4), 'note', 'Renter calls back tonight')) ->> 'id' as hold \gset
select test.throws('held days are not free for a request', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'s3', :'renter', pg_temp.d(3), pg_temp.d(3)));
update app.listing_block set expires_at = now() - interval '1 minute' where id = :'hold';
select test.eq('the tick lets an expired hold go', (app.api('tick_holds') ->> 'released')::integer, 1);
select (app.api('request_create', jsonb_build_object('slug', :'s3', 'account_id', :'renter', 'start', pg_temp.d(3), 'end', pg_temp.d(4))) ->> 'id') as c1 \gset
select app.api('account_register', '{"email": "second@example.test", "name": "Sol Second", "password_hash": "x"}') ->> 'id' as renter2 \gset
update app.account set email_verified_at = now() where id = :'renter2';
select (app.api('request_create', jsonb_build_object('slug', :'s3', 'account_id', :'renter2', 'start', pg_temp.d(4), 'end', pg_temp.d(4))) ->> 'id') as c2 \gset
select test.eq('a second request on the same days shows the conflict', app.door(:'sup', 'aal2', 'staff_read', 'request_more', jsonb_build_object('id', :'c2')) #>> '{conflicts,0,id}', :'c1');

-- ------------------------------------------------------------------ cancelling with the refund tiers
create function pg_temp.paid(p_q uuid, p_intent text) returns void language plpgsql as $$
declare b jsonb; begin
  b := app.api('pay_begin', jsonb_build_object('account_id', (select renter_id from app.rent_request where id = p_q), 'id', p_q, 'token_sha256', encode(sha256(convert_to(p_intent, 'UTF8')), 'hex')));
  perform app.payreq_attach((b ->> 'payreq_id')::uuid, p_intent);
  perform app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', p_intent, 'status', 'succeeded', 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_' || p_intent,
    'customer_id', 'cus_r2', 'method_id', 'pm_r2', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb));
end $$;
select pg_temp.paid(:'q1', 'pi_r2_q1');
select test.ok('early: the whole payment comes back', (app.api('cancel_quote', jsonb_build_object('id', :'q1', 'account_id', :'renter')) ->> 'full')::boolean);
update app.rent_request set start_date = pg_temp.d(1)::date, end_date = pg_temp.d(1)::date where id = :'q1';
select app.api('cancel_quote', jsonb_build_object('id', :'q1', 'account_id', :'renter')) as cq \gset
select test.eq('late: half the rental price comes back, the fee is kept', (:'cq'::jsonb ->> 'refund_cents')::integer, (select subtotal_cents / 2 from app.rent_request where id = :'q1'));
select test.throws('the lister must say why', format($$select app.api('rental_cancel', '{"id": "%s", "account_id": "%s"}')$$, :'q1', :'lister'), 'Write why');
select app.api('rental_cancel', jsonb_build_object('id', :'q1', 'account_id', :'renter')) as cx \gset
select test.ok('the renter cancels: the refund is approved by the rules and the lister keeps their share', (select status = 'cancelled' and cancelled_by = 'renter' and lister_earnings_cents > 0 from app.rent_request where id = :'q1')
  and exists (select 1 from app.refund_ask where request_id = :'q1' and status = 'approved' and asked_by is null));

-- ------------------------------------------------------------------ notices: an email, an update in the account, a text only when urgent
select app.api('notify', jsonb_build_object('rows', jsonb_build_array(
  jsonb_build_object('to', 'shoprenter@example.test', 'subject', 'Your receipt', 'html', '<p>x</p>', 'text', 'x', 'category', 'transactional', 'code', 'renter_payment_receipt', 'link', '/account', 'sms', 'Receipt'),
  jsonb_build_object('to', 'shoprenter@example.test', 'subject', 'Your rental was cancelled', 'html', '<p>x</p>', 'text', 'x', 'category', 'transactional', 'code', 'renter_booking_cancelled_by_us', 'link', '/account', 'sms', 'Ajar: rental cancelled, full refund.'),
  jsonb_build_object('to', 'nobody-here@example.test', 'subject', 'Staff note', 'html', '<p>x</p>', 'text', 'x', 'category', 'staff', 'code', 'staff_digest')))) as nt \gset
select test.ok('every email is queued, members get an update, only the urgent one is a text', (:'nt'::jsonb ->> 'queued')::integer = 3 and (:'nt'::jsonb ->> 'updates')::integer = 2 and (:'nt'::jsonb ->> 'texts')::integer = 1);
select test.eq('the account lists its updates, unread first time', (app.api('updates', jsonb_build_object('account_id', :'renter', 'mark_read', true)) ->> 'unread')::integer, 2);
select test.eq('and read after', (app.api('updates', jsonb_build_object('account_id', :'renter')) ->> 'unread')::integer, 0);
update app.setting set value = 'false' where key = 'texts_urgent_on';
select test.eq('with texts off, no text', (app.api('notify', jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('to', 'shoprenter@example.test', 'subject', 'Card declined again', 'html', 'x', 'text', 'x', 'code', 'renter_payment_failed', 'sms', 'Declined')))) ->> 'texts')::integer, 0);
update app.setting set value = 'true' where key = 'texts_urgent_on';
select test.eq('the text queue hands out each text once', jsonb_array_length(app.api('text_due')), 1);
select test.eq('and nothing more', jsonb_array_length(app.api('text_due')), 0);
-- 0296: a long text ends with a whole sentence and keeps its link; one that cannot fit is not sent, the email still is
select app.api('notify', jsonb_build_object('rows', jsonb_build_array(
  jsonb_build_object('to', 'shoprenter@example.test', 'subject', 'Card declined', 'html', 'x', 'text', 'x', 'code', 'renter_payment_failed', 'sms', 'Ajar: your payment did not go through. ' || repeat('Please use another card for it. ', 12) || 'Pay here: https://example.test/p/1'),
  jsonb_build_object('to', 'shoprenter@example.test', 'subject', 'Card declined', 'html', 'x', 'text', 'x', 'code', 'renter_payment_failed', 'sms', repeat('a', 400))))) as nt2 \gset
select test.eq('two emails, one text', (:'nt2'::jsonb ->> 'queued') || ' ' || (:'nt2'::jsonb ->> 'texts'), '2 1');
select test.ok('at most 300 letters, whole sentences, with the link (app.text_fit)', (select length(body) <= 300 and body ~ '^Ajar: your payment did not go through\. (Please use another card for it\. )+Pay here: https://example\.test/p/1$' from app.text_outbox where body like 'Ajar: your payment did not go through%'));
delete from app.text_outbox where body like 'Ajar: your payment did not go through%';

-- ------------------------------------------------------------------ the shop page (YP-05)
select app.api('shop_save', jsonb_build_object('account_id', :'lister', 'handle', 'sams-gear', 'name', 'Sam''s gear', 'bio', 'Camping and tools for weekend projects across the GTA.', 'place_id', 'toronto'));
select app.api('shop_get', '{"handle": "sams-gear"}') as sh \gset
select test.eq('the shop lists exactly the lister''s three live listings', jsonb_array_length(:'sh'::jsonb -> 'listings'), 3);
select test.ok('the shop never shows a phone, an email or an address', :'sh'::jsonb::text !~ '(example\.test|555 01|\+1416|"address")');
select test.throws('contact details are refused in the bio', format($$select app.api('shop_save', '{"account_id": "%s", "handle": "sams-gear", "name": "Sam", "bio": "Text me at 416 555 0101"}')$$, :'lister'), 'Keep phone numbers');
select test.throws('a reserved address is refused', format($$select app.api('shop_save', '{"account_id": "%s", "handle": "admin", "name": "Sam"}')$$, :'lister'), 'taken');
select app.api('listing_pause', jsonb_build_object('account_id', :'lister', 'id', (select id from app.listing where slug = :'s2'), 'on', true));
select test.eq('a paused listing leaves the shop', jsonb_array_length(app.api('shop_get', '{"handle": "sams-gear"}') -> 'listings'), 2);
select test.ok('the shop is in the sitemap list', app.api('shop_pages')::text ~ 'sams-gear');

-- ------------------------------------------------------------------ files on a listing (YP-11)
select app.api('attachment_add', jsonb_build_object('account_id', :'lister', 'listing_id', :'l1', 'key', 'attach/r2/manual1.pdf', 'label', 'Set-up guide', 'content_type', 'application/pdf', 'bytes', 3145728)) ->> 'id' as at1 \gset
select test.ok('the file shows on the public listing', (app.api('listing_get', jsonb_build_object('slug', :'s1')) #>> '{files,0,label}') = 'Set-up guide');
select test.ok('anyone may download a live listing''s file', (app.api('media_access', '{"key": "attach/r2/manual1.pdf"}') ->> 'ok')::boolean);
select test.throws('another member cannot add files to the listing', format($$select app.api('attachment_add', '{"account_id": "%s", "listing_id": "%s", "key": "attach/r2/x.pdf", "label": "x", "content_type": "application/pdf", "bytes": 10}')$$, :'renter', :'l1'), 'not found');
select test.throws('only PDF, JPEG and PNG are kept', format($$select app.api('attachment_add', '{"account_id": "%s", "listing_id": "%s", "key": "attach/r2/x.exe", "label": "x", "content_type": "application/x-msdownload", "bytes": 10}')$$, :'lister', :'l1'));
select test.throws('a file over 15 MB is refused', format($$select app.api('attachment_add', '{"account_id": "%s", "listing_id": "%s", "key": "attach/r2/big.pdf", "label": "x", "content_type": "application/pdf", "bytes": 26214400}')$$, :'lister', :'l1'));
select test.throws('only the lister removes a file', format($$select app.api('attachment_remove', '{"account_id": "%s", "id": "%s"}')$$, :'renter', :'at1'), 'not found');

-- ------------------------------------------------------------------ attributes and filters (YP-12)
select app.door(:'adm', 'aal2', 'admin_do', 'attribute_set', '{"category_id": "outdoor-camping", "label": "Brand", "kind": "choice", "choices": "Coleman, MEC, Other", "required": true, "is_filter": true}') ->> 'id' as attr \gset
select test.throws('a list needs two choices', format($$select app.door(%L, 'aal2', 'admin_do', 'attribute_set', '{"category_id": "tools", "label": "Make", "kind": "choice", "choices": "One"}')$$, :'adm'), 'two choices');
select test.throws('only an Admin defines attributes', format($$select app.door(%L, 'aal2', 'admin_do', 'attribute_set', '{"category_id": "tools", "label": "Make"}')$$, :'sup'), 'administrators');
select test.ok('a camping listing must fill the brand', 'Brand' = any (app.listing_missing(:'l1')));
select test.throws('a value outside the list is refused', format($$select app.api('attributes_save', '{"account_id": "%s", "id": "%s", "values": {"brand": "Acme"}}')$$, :'lister', :'l1'), 'from the list');
select app.api('attributes_save', jsonb_build_object('account_id', :'lister', 'id', :'l1', 'values', '{"brand": "Coleman"}'::jsonb));
select app.api('listing_search', '{"category": "outdoor-camping"}') as srch \gset
select test.eq('the category page shows a Brand filter with its count', (select (v ->> 'count')::integer from jsonb_array_elements(:'srch'::jsonb -> 'filters') f, jsonb_array_elements(f -> 'values') v where f ->> 'key' = 'brand' and v ->> 'value' = 'Coleman'), 1);
select test.eq('filtering by brand keeps the matching listing', jsonb_array_length(app.api('listing_search', '{"category": "outdoor-camping", "attrs": {"brand": "Coleman"}}') -> 'rows'), 1);
select test.eq('a category without the attribute has no such filter', jsonb_array_length(app.api('listing_search', '{"category": "tools"}') -> 'filters'), 0);

-- ------------------------------------------------------------------ map search (YP-13)
select app.api('attributes_save', jsonb_build_object('account_id', :'lister', 'id', (select id from app.listing where slug = :'s2'), 'values', '{"brand": "MEC"}'::jsonb));
select app.api('listing_pause', jsonb_build_object('account_id', :'lister', 'id', (select id from app.listing where slug = :'s2'), 'on', false));
select app.api('map_search', '{"near": "hamilton", "sort": "distance"}') as ms \gset
select test.eq('sorted by distance from Hamilton: Hamilton, then Mississauga, then Toronto', (select string_agg(r ->> 'slug', ' ' order by o) from jsonb_array_elements(:'ms'::jsonb -> 'rows') with ordinality x(r, o) where r ->> 'slug' in (:'s1', :'s2', :'s3')), :'s3' || ' ' || :'s2' || ' ' || :'s1');
select test.ok('pins are the area centre only, never an address', not (:'ms'::jsonb::text ~ '(address|street|postal)') and (:'ms'::jsonb #>> '{rows,0,area,lat}') is not null);
select test.ok('the list follows the map bounds', (select bool_and(r #>> '{area,name}' = (select name from app.place where id = 'hamilton')) and count(*) >= 1 from jsonb_array_elements(app.api('map_search', jsonb_build_object('bounds', (select jsonb_build_object('s', lat - 0.05, 'n', lat + 0.05, 'w', lng - 0.05, 'e', lng + 0.05) from app.place where id = 'hamilton'))) -> 'rows') r));
update app.setting set value = '1' where key = 'maps_daily_cap';
select test.ok('the daily map cap stops new map loads', (app.api('map_load') ->> 'ok')::boolean and not (app.api('map_load') ->> 'ok')::boolean);

-- ------------------------------------------------------------------ an Admin acts as a member (YP-16)
select test.throws('only an Admin acts as a member', format($$select app.door(%L, 'aal2', 'admin_do', 'act_as_start', '{"account_id": "%s", "reason": "help", "token_hash": "%s"}')$$, :'sup', :'lister', repeat('1', 64)), 'administrators');
select app.door(:'adm', 'aal2', 'admin_do', 'act_as_start', jsonb_build_object('account_id', :'lister', 'reason', 'Help with the first listing', 'token_hash', repeat('2', 64)));
select test.ok('the window reads back for that Admin only', app.api('act_as_get', jsonb_build_object('token_hash', repeat('2', 64), 'staff_id', :'adm')) is not null and app.api('act_as_get', jsonb_build_object('token_hash', repeat('2', 64), 'staff_id', :'sup')) is null);
select app.api('listing_save', jsonb_build_object('account_id', :'lister', '_act_as', :'adm', 'id', :'l1', 'fields', jsonb_build_object('title', 'Camping tent for four people')));
select test.ok('an edit is audited with the Admin as actor and the member as subject', exists (select 1 from app.audit_log where actor = :'adm' and subject = :'lister' and action = 'act_as.listing_save'));
select test.throws('payouts are read-only in this mode', format($$select app.api('withdraw', '{"account_id": "%s", "_act_as": "%s"}')$$, :'lister', :'adm'), 'read-only');
select test.throws('a call outside a live window is refused', format($$select app.api('listing_save', '{"account_id": "%s", "_act_as": "%s", "id": "%s", "fields": {}}')$$, :'renter', :'adm', :'l1'), 'has ended');
select app.api('act_as_end', jsonb_build_object('token_hash', repeat('2', 64)));
select test.ok('the log lists the window and its calls', (app.door(:'adm', 'aal2', 'admin_read', 'act_as_log') #>> '{0,calls}')::integer >= 1);

-- ------------------------------------------------------------------ content pages, blog, FAQ and navigation (YP-17)
select test.throws('a post without a meta description cannot be published', format($$select app.door(%L, 'aal2', 'admin_do', 'content_save', '{"kind": "post", "title": "Renting a tent for the first time", "body": "Pitch it once in the yard before you go, and check every pole and peg is there.", "status": "published"}')$$, :'adm'), 'meta description');
select app.door(:'adm', 'aal2', 'admin_do', 'content_save', jsonb_build_object('kind', 'post', 'title', 'Renting a tent for the first time', 'body', 'Pitch it once in the yard before you go, and check every pole and peg is there.',
  'meta_title', 'Renting a tent for the first time | Ajar', 'meta_description', 'What to check when you rent a tent from a neighbour: poles, pegs, the fly and how to give it back dry.', 'status', 'published')) as po \gset
select test.ok('a published post is live and in the sitemap list', (:'po'::jsonb ->> 'live')::boolean and app.api('content_pages')::text ~ '/blog/renting-a-tent-for-the-first-time');
select app.api('tick_content');
select test.ok('the tick sends it and the blog to IndexNow once', (select count(*) from app.indexnow_queue where path in ('/blog/renting-a-tent-for-the-first-time', '/blog')) = 2 and (app.api('tick_content') ->> 'queued')::integer = 0);
select app.door(:'adm', 'aal2', 'admin_do', 'content_save', jsonb_build_object('kind', 'post', 'title', 'Later post about pricing', 'body', 'A later post that is written now and goes out next week on its own.',
  'meta_title', 'A later post about pricing on Ajar', 'meta_description', 'A post written now that goes live next week by itself, at the time chosen when it was saved.', 'status', 'published', 'publish_at', (now() + interval '7 days')::text));
select test.ok('a post set for later is not live yet', app.api('content_list', '{"kind": "post"}')::text not like '%Later post about pricing%');
select test.ok('the FAQ lists its published answers', jsonb_array_length(app.api('content_list', '{"kind": "faq"}')) = 4);
select app.door(:'adm', 'aal2', 'admin_do', 'nav_set', '{"area": "footer", "label": "Camping guide", "href": "/blog"}');
select test.ok('a footer link added in Admin is on every page', app.api('site_boot') -> 'nav' @> '[{"area": "footer", "href": "/blog"}]');
select test.throws('a link must be a path or https', format($$select app.door(%L, 'aal2', 'admin_do', 'nav_set', '{"area": "footer", "label": "Bad", "href": "javascript:alert(1)"}')$$, :'adm'), 'starts with');

-- ------------------------------------------------------------------ the staff digest
update app.setting set value = '0' where key = 'digest_hour';
select app.api('digest_due') as dg \gset
select test.ok('each active staff member gets one digest a day', jsonb_array_length(:'dg'::jsonb -> 'notices') >= 3 and jsonb_array_length(app.api('digest_due') -> 'notices') = 0);

-- ------------------------------------------------------------------ staff search and cancelling by staff
select test.ok('staff find a rental by the renter''s email in any status', app.door(:'sup', 'aal2', 'staff_read', 'requests', '{"q": "shoprenter@example.test"}')::text ~ (select number from app.rent_request where id = :'q1'));
select test.throws('Marketing cannot cancel a rental', format($$select app.door(%L, 'aal2', 'ops_do', 'rental_cancel', '{"id": "%s", "reason": "lister unwell"}')$$, :'mkt', (:'bn'::jsonb ->> 'id')), 'role cannot');
