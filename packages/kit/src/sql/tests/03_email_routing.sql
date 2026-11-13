-- Email routing by category in the database: what the outbox accepts, and who never gets what.
select test.suite('kit email routing');
insert into app.email_suppression (address, reason) values ('unsub@example.test', 'unsubscribe'), ('bounced@example.test', 'bounce');

select test.ok('an unsubscribed address may not get marketing', not app.email_may_send(' Unsub@Example.test ', 'marketing'));
select test.ok('an unsubscribed address still gets a booking email', app.email_may_send('unsub@example.test', 'booking'));
select test.ok('a bounced address gets nothing', not app.email_may_send('bounced@example.test', 'payment') and not app.email_may_send('bounced@example.test', 'marketing'));
select test.ok('anyone else gets both', app.email_may_send('pat@example.test', 'marketing') and app.email_may_send('pat@example.test', 'order'));

-- the server role queues mail under the business's own policy (row-level security is on, and hides the suppression
-- list from it: the guard must still see the list)
create policy test_server_writes on app.notification_outbox for all to service_role using (true) with check (true);
set role service_role;
insert into app.notification_outbox (to_address, subject, html, body_text, category, unsubscribe_url) values
  ('Unsub@example.test', 'm-unsub', 'h', 't', 'marketing', 'https://example.test/u/1'),
  ('pat@example.test', 'm-pat', 'h', 't', 'marketing', 'https://example.test/u/2');
insert into app.notification_outbox (to_address, subject, html, body_text, category)
  select a, c || '-' || a, 'h', 't', c from unnest(array['unsub@example.test', 'bounced@example.test']) a, unnest(array['transactional', 'booking', 'payment', 'account', 'staff', 'owner', 'order']) c;
select test.eq('the server role cannot read the suppression list itself', (select count(*) from app.email_suppression), 0::bigint);
reset role;
drop policy test_server_writes on app.notification_outbox;
select test.eq('marketing queued for an unsubscribed address is suppressed as it is written', (select status from app.notification_outbox where subject = 'm-unsub'), 'suppressed');
select test.eq('marketing for anyone else is queued', (select status from app.notification_outbox where subject = 'm-pat'), 'queued');
select test.eq('every transactional category is queued for an unsubscribed address',
  (select count(*) from app.notification_outbox where to_address = 'unsub@example.test' and status = 'queued'), 7::bigint);
select test.eq('nothing is queued for a bounced address',
  (select count(*) from app.notification_outbox where to_address = 'bounced@example.test' and status = 'queued'), 0::bigint);
update app.notification_outbox set status = 'queued' where subject = 'm-unsub';
select test.eq('a suppressed row put back in the queue is suppressed again', (select status from app.notification_outbox where subject = 'm-unsub'), 'suppressed');

select test.throws('marketing cannot be recorded as sent by SES', $$update app.notification_outbox set status = 'sent', provider = 'ses' where subject = 'm-pat'$$, 'notification_outbox_marketing_not_ses');
select test.lives('marketing is recorded as sent by Resend', $$update app.notification_outbox set status = 'sent', provider = 'resend' where subject = 'm-pat'$$);
select test.lives('a booking email is recorded as sent by SES', $$update app.notification_outbox set status = 'sent', provider = 'ses' where subject = 'booking-unsub@example.test'$$);
select test.throws('no third provider', $$update app.notification_outbox set provider = 'cloudflare' where subject = 'order-unsub@example.test'$$, 'notification_outbox_provider_check');
select test.throws('marketing needs an unsubscribe link', $$insert into app.notification_outbox (to_address, subject, html, body_text, category) values ('pat@example.test', 's', 'h', 't', 'marketing')$$, 'notification_outbox_marketing_unsubscribe');
select test.throws('a row needs a known category', $$insert into app.notification_outbox (to_address, subject, html, body_text, category) values ('pat@example.test', 's', 'h', 't', 'digest')$$, 'notification_outbox_category_check');
select test.throws('a row needs a category at all', $$insert into app.notification_outbox (to_address, subject, html, body_text) values ('pat@example.test', 's', 'h', 't')$$, 'null value');

-- unsubscribing takes queued marketing out and leaves the receipts
insert into app.notification_outbox (to_address, subject, html, body_text, category, unsubscribe_url) values ('Sam@example.test', 'm-sam', 'h', 't', 'marketing', 'https://example.test/u/3');
insert into app.notification_outbox (to_address, subject, html, body_text, category) values ('sam@example.test', 'r-sam', 'h', 't', 'payment');
set role service_role;
select test.eq('unsubscribe suppresses the queued marketing', app.email_suppress(' SAM@example.test '), 1);
reset role;
select test.eq('the marketing row is suppressed', (select status from app.notification_outbox where subject = 'm-sam'), 'suppressed');
select test.eq('the receipt still goes', (select status from app.notification_outbox where subject = 'r-sam'), 'queued');
select test.eq('a complaint then stops the receipt too', app.email_suppress('sam@example.test', 'complaint'), 1);
select app.email_suppress('sam@example.test');
select test.eq('a later unsubscribe does not downgrade a complaint', (select reason from app.email_suppression where address = 'sam@example.test'), 'complaint');
select test.throws('junk is not an address', $$select app.email_suppress('not an address')$$, 'not an email');
