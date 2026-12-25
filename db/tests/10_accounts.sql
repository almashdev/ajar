select test.suite('accounts');
select test.lives('register', $$select app.account_register('Lina@Example.test', 'h', 'Lina Park')$$);
select test.throws('the same email cannot register twice', $$select app.account_register('lina@example.test', 'h', 'Lina')$$, 'already exists');
select test.throws('a bad email is refused', $$select app.account_register('nope', 'h', 'X')$$, 'valid email');
select test.eq('contact masking hides an email and a phone', app.mask_contact('mail me a.b@example.test or 416 555 0142 ok'), 'mail me [hidden] or [hidden] ok');
select test.eq('masking leaves prices and dates alone', app.mask_contact('2 days for 45.00 from Nov 14'), '2 days for 45.00 from Nov 14');
select test.eq('and every other way to write them: words, dots, links, handles, other digits, invisible characters', (select string_agg(x, ' | ') from unnest(array['four one six five five five zero one eight eight', 'four 1 six 555 oh one eight eight', 'me at example dot test', 'me (at) example (dot) com', 'https://wa.me/14165550188',
  'www.example.test/me', 'example.com/lana', 'on insta @lana_rents', '４１６５５５０１８８', E'416\u200B555\u200B0188']) x where position('[hidden]' in app.mask_contact(x)) = 0), null::text);
select test.eq('ordinary words stay, and so do links to Ajar', (select string_agg(x, ' | ') from unnest(array['$1500 for 10 days from 2026-12-28', 'size 10 x 20 x 300 cm', 'Meet me at 5.30 pm at home', 'It is 2.5 m. Me too', 'DeWalt DCD771 20V 1/2 in. drill', 'see https://ajar.rent/help please']) x where app.mask_contact(x) <> x), null::text);
select test.ok('a parcel number is not a phone number', app.tracking_text('7035 1234 5678 9012') = '7035 1234 5678 9012' and app.tracking_text('1Z999AA10123456784') = '1Z999AA10123456784' and app.tracking_text('call 416 555 0188') = 'call [hidden]');
select test.ok('the team may link to other sites on its pages, not to a phone number', not app.has_phone_email('Read https://example.test/guide') and app.has_phone_email('Call 416 555 0188'));
-- one-time links
insert into app.account_token (token_hash, account_id, kind, expires_at) select 'tok1', id, 'verify', now() + interval '1 hour' from app.account where email = 'lina@example.test';
select test.lives('a verify link works once', $$select app.account_token_use('tok1', 'verify')$$);
select test.ok('and verifies the email', (select email_verified_at is not null from app.account where email = 'lina@example.test'));
select test.throws('and not twice', $$select app.account_token_use('tok1', 'verify')$$, 'expired or was already used');
-- YP-01: configurable lister registration
select test.throws('a business lister must give the required fields', format($$select app.lister_apply(%L, 'business', '{"phone": "+14165550101"}')$$, (select id from app.account where email = 'lina@example.test')), 'Missing: Business name');
select app.door(test.mk_staff('Ada', 'admin'), 'aal2', 'admin_do', 'lister_field_set', '{"label": "Business number", "lister_type": "business", "state": "required"}');
select test.throws('an Admin-added required field blocks the application', format($$select app.lister_apply(%L, 'business', '{"phone": "+14165550101", "business_name": "Park Rentals"}')$$, (select id from app.account where email = 'lina@example.test')), 'Business number');
select test.eq('with it the application is stored and waits for approval', app.lister_apply((select id from app.account where email = 'lina@example.test'), 'business', '{"phone": "+14165550101", "business_name": "Park Rentals", "business_number": "BN 123", "ghost": "x"}'), 'pending');
select test.eq('the answer is on the lister profile', (select lister_answers ->> 'business_number' from app.account where email = 'lina@example.test'), 'BN 123');
select test.ok('unknown fields are dropped', (select not lister_answers ? 'ghost' from app.account where email = 'lina@example.test'));
select app.door(test.mk_staff('Ada', 'admin'), 'aal2', 'admin_do', 'lister_field_set', '{"key": "business_number", "label": "Business number", "lister_type": "business", "state": "hidden"}');
select test.eq('a hidden field leaves the form', (select count(*) from jsonb_array_elements(app.api('lister_form', '{}') -> 'fields') f where f ->> 'key' = 'business_number'), 0::bigint);
select app.lister_apply((select id from app.account where email = 'lina@example.test'), 'business', '{"phone": "+14165550101", "business_name": "Park Rentals", "business_number": "BN 9"}');
select test.ok('and new profiles do not store it', (select not lister_answers ? 'business_number' from app.account where email = 'lina@example.test'));
-- suspension ends access at once
select app.api('session_create', jsonb_build_object('account_id', (select id from app.account where email = 'lina@example.test'), 'token_hash', 'sess1'));
select test.ok('a session reads its account', app.api('session_get', '{"token_hash": "sess1"}') ->> 'email' = 'lina@example.test');
select app.account_suspend((select id from app.account where email = 'lina@example.test'), 'test reason');
select test.ok('suspending ends the session at once', app.api('session_get', '{"token_hash": "sess1"}') is null);
select app.account_suspend((select id from app.account where email = 'lina@example.test'), null, false);
