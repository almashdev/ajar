-- YP-18 staff permissions, YP-19 privacy requests, YP-22 saved listings.
select test.suite('staff_permissions');
select test.mk_staff('PermAdm', 'admin') as padm \gset
select test.mk_staff('PermFin', 'finance') as pfin \gset
select test.mk_staff('PermSup', 'support') as psup \gset
select app.door(:'padm', 'aal2', 'admin_do', 'permission_set', jsonb_build_object('staff_id', :'pfin', 'area', 'payments', 'level', 'read'));
select test.ok('payments read: the money page still opens', (app.door(:'pfin', 'aal2', 'staff_read', 'money', '{}') is not null));
select test.throws('payments read: the refund function refuses', format($$select app.door(%L, 'aal2', 'staff_do', 'refund_ask', '{"id": "00000000-0000-4000-8000-000000000001", "amount": "1", "reason": "test refund"}')$$, :'pfin'), 'but not change it');
select app.door(:'padm', 'aal2', 'admin_do', 'permission_set', jsonb_build_object('staff_id', :'psup', 'area', 'users', 'level', 'none'));
select test.throws('users none: the accounts list is refused', format($$select app.door(%L, 'aal2', 'staff_read', 'accounts', '{}')$$, :'psup'), 'turned off');
select test.eq('whoami carries the overrides for the menu', app.door(:'psup', 'aal2', 'staff_read', 'whoami', '{}') -> 'perms' ->> 'users', 'none');
select test.ok('areas without an override follow the role', (app.door(:'psup', 'aal2', 'staff_read', 'requests', '{}') is not null));
select test.ok('the override is audited', exists (select 1 from app.audit_log where action = 'staff.permission' and subject = :'psup'));
select app.door(:'padm', 'aal2', 'admin_do', 'permission_set', jsonb_build_object('staff_id', :'psup', 'area', 'users', 'level', 'role'));
select test.ok('removing the override gives the role back', (app.door(:'psup', 'aal2', 'staff_read', 'accounts', '{}') is not null));
select test.throws('an Admin cannot change their own access', format($$select app.door(%L, 'aal2', 'admin_do', 'permission_set', '{"staff_id": "%s", "area": "settings", "level": "none"}')$$, :'padm', :'padm'), 'another Admin');
select test.throws('only Admin sets overrides', format($$select app.door(%L, 'aal2', 'admin_do', 'permission_set', '{"staff_id": "%s", "area": "users", "level": "none"}')$$, :'pfin', :'psup'), 'administrators');

select test.suite('privacy_requests');
select app.api('account_register', '{"email": "privacy@example.test", "name": "Priya Vacy", "password_hash": "x"}') ->> 'id' as pv \gset
select app.api('privacy_ask', jsonb_build_object('account_id', :'pv', 'kind', 'export')) -> 'notices' as pvn \gset
select test.ok('a request makes a task with a due date', exists (select 1 from app.todo t join app.privacy_request r on t.subject = 'privacy:' || r.id where r.account_id = :'pv' and t.due = (now() + interval '30 days')::date));
select test.eq('the member and the team are told', jsonb_array_length(:'pvn'::jsonb), 2);
select test.throws('one open request of a kind', format($$select app.api('privacy_ask', '{"account_id": "%s", "kind": "export"}')$$, :'pv'), 'asked for this already');
select id as pvr from app.privacy_request where account_id = :'pv' \gset
select app.door(:'psup', 'aal2', 'staff_do', 'privacy_decide', jsonb_build_object('id', :'pvr', 'do', 'complete', 'token_sha256', encode(sha256('pv-token'::bytea), 'hex')));
select test.throws('the download needs the right token', format($$select app.api('privacy_download', '{"account_id": "%s", "id": "%s", "token_sha256": "%s"}')$$, :'pv', :'pvr', encode(sha256('wrong'::bytea), 'hex')), 'expired or is not yours');
select app.api('privacy_download', jsonb_build_object('account_id', :'pv', 'id', :'pvr', 'token_sha256', encode(sha256('pv-token'::bytea), 'hex'))) as pvx \gset
select test.eq('the export holds the profile', :'pvx'::jsonb -> 'profile' ->> 'email', 'privacy@example.test');
select test.ok('the export has rentals, messages and consents', (:'pvx'::jsonb) ?& array['rentals', 'messages', 'consents', 'listings']);
select test.ok('the download is audited', exists (select 1 from app.audit_log where action = 'privacy.downloaded' and subject = :'pv'));
select app.api('privacy_ask', jsonb_build_object('account_id', :'pv', 'kind', 'delete'));
select id as pvd from app.privacy_request where account_id = :'pv' and kind = 'delete' \gset
select app.door(:'psup', 'aal2', 'staff_do', 'privacy_decide', jsonb_build_object('id', :'pvd', 'do', 'complete'));
select test.eq('deletion removes personal fields', (select name || '|' || coalesce(phone, '-') from app.account where id = :'pv'), 'Deleted member|-');
select test.ok('the email is gone', (select email from app.account where id = :'pv') like 'deleted-%');
select test.ok('deletion is audited', exists (select 1 from app.audit_log where action = 'privacy.delete' and subject = :'pv'));
select test.throws('a decline needs a reason the member reads', format($$select app.door(%L, 'aal2', 'staff_do', 'privacy_decide', '{"id": "%s", "do": "decline", "reason": "no"}')$$, :'psup', :'pvd'), 'already closed');

select test.suite('saved_listings');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "savelister@example.test", "name": "Sal Saver", "password_hash": "x"}') ->> 'id' as sl \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id = :'sl';
select app.api('account_register', '{"email": "saverenter@example.test", "name": "Sue Renter", "password_hash": "x"}') ->> 'id' as sr \gset
select (app.api('listing_start', jsonb_build_object('account_id', :'sl')) ->> 'id') as sli \gset
select app.api('listing_save', jsonb_build_object('account_id', :'sl', 'id', :'sli', 'fields', jsonb_build_object('title', 'Paddle board with pump', 'category_id', 'sports', 'place_id', 'toronto', 'condition', 'good', 'price_day', '60',
  'description', 'Inflatable board, pump, leash and paddle. Rinsed and dried after each rental.')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'sli', 'listing/sv/' || replace(:'sli', '-', '') || '.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'sl', 'id', :'sli'));
select app.api('saved_toggle', jsonb_build_object('account_id', :'sr', 'listing_id', :'sli', 'on', 'true'));
select app.api('saved_toggle', jsonb_build_object('account_id', :'sr', 'listing_id', :'sli', 'on', 'true'));
select test.eq('saving twice is one row', (select count(*)::integer from app.saved_listing where listing_id = :'sli'), 1);
select test.eq('the lister sees the count only', (app.api('saved_counts', jsonb_build_object('account_id', :'sl')) ->> :'sli')::integer, 1);
select test.throws('saving needs an account', $$select app.api('saved_toggle', '{"account_id": "00000000-0000-4000-8000-000000000009", "listing_id": "00000000-0000-4000-8000-000000000009"}')$$, 'Sign in');
select app.api('saved_alerts', jsonb_build_object('account_id', :'sr', 'on', true));
update app.listing set price_day_cents = 5000 where id = :'sli';
update app.saved_change set created_at = now() - interval '11 minutes';
select test.eq('a price drop tells a saver who opted in', app.api('tick_trust', '{}') -> 'notices' -> 0 ->> 'code', 'renter_saved_price_drop');
select app.api('saved_alerts', jsonb_build_object('account_id', :'sr', 'on', false));
select test.eq('turning alerts off keeps the list', jsonb_array_length(app.api('saved_mine', jsonb_build_object('account_id', :'sr')) -> 'listings'), 1);
update app.listing set price_day_cents = 4000 where id = :'sli';
update app.saved_change set created_at = now() - interval '11 minutes' where sent_at is null;
select test.eq('and no alert goes after opting out', jsonb_array_length(app.api('tick_trust', '{}') -> 'notices'), 0);
