-- 0290 (REQ-150): leads in turns, call first, calls for who left only a number, booked calls, one email to everybody, lead finders.
select test.suite('lead gaps');
select test.mk_staff('Lg Admin', 'admin') as adm, test.mk_staff('Lg Support', 'support') as sup, test.mk_staff('Lg Sale One', 'marketing') as s1, test.mk_staff('Lg Sale Two', 'marketing') as s2, test.mk_staff('Lg Fin', 'finance') as fin \gset
create function pg_temp.go(p_staff uuid, p_call text, p_name text, p jsonb default '{}') returns jsonb language sql as $$ select app.door(p_staff, 'aal2', p_call, p_name, p) $$;
/* what a refusal says, or ok */
create function pg_temp.try(p_staff uuid, p_name text, p jsonb) returns text language plpgsql as $$ begin perform app.door(p_staff, 'aal2', 'staff_do', p_name, p); return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.ten(p_days integer default 0) returns timestamptz language sql stable as $$ select ((now() at time zone 'America/Toronto')::date + p_days + time '10:00') at time zone 'America/Toronto' $$;

-- ---- what is off on release
select test.eq('turns and bookings are off, calling first is on', (select string_agg(key || '=' || value::text, ' ' order by key) from app.setting where key in ('lead_waves_on', 'meetings_on', 'lead_call_first')), 'lead_call_first=true lead_waves_on=false meetings_on=false');
select test.eq('turns off: nobody is asked', app.lead_waves(pg_temp.ten()), 0);

-- ---- 1. turns
update app.lead set alerted_at = coalesce(alerted_at, now()) where status = 'new';   -- leads other tests left
update app.staff set active = false where role = 'marketing' and id not in (:'s1', :'s2');
update app.setting set value = 'true' where key = 'lead_waves_on';
insert into app.lead (id, name, email, phone, message, source, form, brand_id, created_at) values (test.id('lg:w'), 'Wanda Wave', 'lg-wanda@example.test', '+15550100201', 'I have tools to list, write to lg-wanda@example.test', 'website', 'contact', 'ajar', pg_temp.ten() - interval '2 hours');
insert into app.lead (name, email, source, form, brand_id, owner_id, status, last_contact_at) values ('Busy', 'lg-busy@example.test', 'website', 'contact', 'ajar', :'s1', 'contacted', now());
select test.eq('not at night', app.lead_waves(pg_temp.ten() - interval '5 hours'), 0);
select test.eq('in the day one lead goes out', app.lead_waves(pg_temp.ten()), 1);
select test.eq('first to who has the fewest open leads', (select string_agg(staff_id::text, ' ') from app.lead_offer where lead_id = test.id('lg:w')), :'s2');
select test.eq('one turn, not two in the same minutes', app.lead_waves(pg_temp.ten() + interval '5 minutes'), 0);
update app.lead set wave_until = now() + interval '10 minutes' where id = test.id('lg:w');
select test.eq('the one asked gets an alert, and it names nobody', (select count(*) || ':' || bool_or(title || body ~ 'Wanda|example') from app.alert where code = 'lead_offered' and staff_id = :'s2'), '1:false');
select test.ok('and reads what it is about without the address', pg_temp.go(:'s2', 'staff_read', 'lead_offers')::text like '%I have tools to list%' and pg_temp.go(:'s2', 'staff_read', 'lead_offers')::text !~ 'lg-wanda|Wanda|5550100201');
select test.eq('the other one sees no offer', pg_temp.go(:'s1', 'staff_read', 'lead_offers'), '[]'::jsonb);
select test.ok('and the next lead is not this one', pg_temp.try(:'s1', 'lead_take', '{}') is not null and (select owner_id is null from app.lead where id = test.id('lg:w')));
select test.eq('the one asked takes it by its number', pg_temp.try(:'s2', 'lead_take', jsonb_build_object('id', test.id('lg:w'))), 'ok');
select test.ok('the alert is read', (select bool_and(read_at is not null) from app.alert where code = 'lead_offered' and url like '%' || test.id('lg:w')));
select test.ok('two people never hold it', pg_temp.try(:'sup', 'lead_take', jsonb_build_object('id', test.id('lg:w'))) <> 'ok' and (select owner_id from app.lead where id = test.id('lg:w')) = :'s2');
insert into app.lead (id, name, phone, source, form, brand_id, created_at) values (test.id('lg:w2'), 'Two Turns', '+15550100202', 'website', 'contact', 'ajar', pg_temp.ten() - interval '1 hour');
select app.lead_waves(pg_temp.ten()); select app.lead_waves(pg_temp.ten() + interval '11 minutes');
select test.eq('nobody took it: the next one is asked too', (select count(*) from app.lead_offer where lead_id = test.id('lg:w2')), 2::bigint);
select app.lead_waves(pg_temp.ten() + interval '22 minutes');
select test.ok('everybody was asked: the turns are over and the whole team hears of it', (select wave_until is null from app.lead where id = test.id('lg:w2')));
update app.setting set value = 'false' where key = 'lead_waves_on';

-- ---- 2. call first
create function pg_temp.write(p_staff uuid, p_lead uuid) returns text language sql as $$ select pg_temp.try(p_staff, 'lead_email', jsonb_build_object('id', p_lead, 'subject', 'Hello', 'body', 'Hello from us.', 'html', '<p>Hello</p>', 'text', 'Hello')) $$;
insert into app.lead (id, name, email, phone, message, source, form, brand_id) values
  (test.id('lg:c1'), 'Cal', 'lg-cal@example.test', '+15550100203', null, 'website', 'phone', 'ajar'),
  (test.id('lg:c2'), 'Wrote', 'lg-wrote@example.test', '+15550100204', 'Do you rent tents?', 'website', 'contact', 'ajar');
select test.ok('a number and no words: call first', pg_temp.write(:'sup', test.id('lg:c1')) like 'Call them first.%');
select test.eq('the lead says so too', pg_temp.go(:'sup', 'staff_read', 'lead', jsonb_build_object('id', test.id('lg:c1'))) ->> 'write_stop' is not null, true);
select test.eq('who wrote to us is answered at once', pg_temp.write(:'sup', test.id('lg:c2')), 'ok');
select pg_temp.go(:'sup', 'staff_do', 'lead_take', jsonb_build_object('id', test.id('lg:c1')));
select test.ok('taking it is not calling', pg_temp.write(:'sup', test.id('lg:c1')) like 'Call them first.%');
select test.mk_staff('Lg Other', 'support') as sup2 \gset
select test.ok('a colleague is calling now: nobody else writes', pg_temp.write(:'sup2', test.id('lg:c1')) like 'Lg Support% took this lead%');
select pg_temp.go(:'sup', 'staff_do', 'lead_outcome', jsonb_build_object('id', test.id('lg:c1'), 'how', 'call', 'result', 'no_answer'));
select test.eq('after the call they may write', pg_temp.write(:'sup', test.id('lg:c1')), 'ok');
select test.ok('a colleague asks first', pg_temp.write(:'sup2', test.id('lg:c1')) like 'Lg Support% has this lead%');
insert into app.staff (id, email, name, role) values (test.id('lg:agent'), 'lg-bot@agents.invalid', 'Lg Bot', 'support') on conflict do nothing;
update app.lead set called_at = null, owner_id = null where id = test.id('lg:c1');
select test.ok('the automatic agents are not stopped', app.lead_write_stop(test.id('lg:agent'), test.id('lg:c1')) is null and app.lead_write_stop(:'sup', test.id('lg:c1')) is not null);
update app.setting set value = 'false' where key = 'lead_call_first';
select test.ok('an Admin can switch the rule off', app.lead_write_stop(:'sup', test.id('lg:c1')) is null);
update app.setting set value = 'true' where key = 'lead_call_first';

-- ---- 4. only a phone number
insert into app.lead (id, name, phone, source, form, brand_id) values (test.id('lg:p'), 'Pam Phone', '+15550100205', 'website', 'phone', 'ajar');
select test.ok('a first call is planned', (select follow_up_at > now() from app.lead where id = test.id('lg:p')));
select count(*) as mails from app.notification_outbox \gset
select app.lead_follow(now() + interval '2 hours');
select test.eq('it is a To do for a person', (select title from app.todo where subject = 'lead:' || test.id('lg:p') and done_at is null), 'Contact a new lead: Pam Phone');
select app.lead_follow(now() + interval '26 hours');
select test.eq('a day late it says so, once', (select title from app.todo where subject = 'lead:' || test.id('lg:p') and done_at is null), 'Late: Contact a new lead: Pam Phone');
create function pg_temp.miss(p_staff uuid) returns integer language sql as $$
  select pg_temp.go(p_staff, 'staff_do', 'lead_outcome', jsonb_build_object('id', test.id('lg:p'), 'how', 'call', 'result', 'no_answer'));
  select round(extract(epoch from follow_up_at - now()) / 3600)::integer from app.lead where id = test.id('lg:p') $$;
select pg_temp.miss(:'sup') as m1 \gset
select pg_temp.miss(:'sup') as m2 \gset
select pg_temp.miss(:'sup') as m3 \gset
select coalesce(pg_temp.miss(:'sup')::text, 'none') as m4 \gset
select test.eq('the next calls come after 1, 2 and 4 days, then no more', :'m1' || ' ' || :'m2' || ' ' || :'m3' || ' ' || :'m4', '20 44 92 none');
select test.ok('the lead says it was tried four times', exists (select 1 from app.lead_note where lead_id = test.id('lg:p') and body like 'Four tries%'));
select test.eq('and no message was sent to them', (select count(*) from app.notification_outbox), :mails::bigint);

-- ---- 3. a booked call
create function pg_temp.book(p_at text, p_email text, p_phone text, p_more jsonb default '{}') returns text language plpgsql as $$ begin return app.api('meeting_book', jsonb_build_object('at', p_at, 'name', 'Kay Call', 'email', p_email, 'phone', p_phone, 'topic', 'listing', 'note', 'About my tools') || p_more)::text; exception when others then return sqlerrm; end $$;
select test.ok('off: no times, no booking', app.api('meeting_slots') = '{"on": false, "slots": [], "minutes": 20}' and pg_temp.book(now()::text, 'lg-kay@example.test', '+15550100206') like 'Calls cannot be booked%');
update app.setting set value = 'true' where key = 'meetings_on';
select test.eq('on without hours: still no times', app.api('meeting_slots') -> 'slots', '[]'::jsonb);
select test.ok('hours need an end after the start', pg_temp.try(:'sup', 'meeting_do', '{"do": "hours", "opens_1": "17:00", "closes_1": "09:00"}') like 'Give a start%');
select test.ok('Sales does not set them', pg_temp.try(:'s1', 'meeting_do', '{"do": "hours"}') <> 'ok');
select pg_temp.go(:'sup', 'staff_do', 'meeting_do', (select jsonb_object_agg('opens_' || d, '9:00') || jsonb_object_agg('closes_' || d, '12:00') || '{"do": "hours"}' from generate_series(0, 6) d));
select test.eq('each time is inside the hours, in Toronto time', (select min((s at time zone 'America/Toronto')::time)::text || ' ' || max((s at time zone 'America/Toronto')::time)::text from app.meeting_slots(pg_temp.ten()) s), '09:00:00 11:40:00');
select test.ok('none within the notice, none after the last day', (select min(s) >= now() + interval '4 hours' and max(s) < now() + interval '15 days' from app.meeting_slots() s));
select s::text as at, (s + interval '20 minutes')::text as at2 from app.meeting_slots() s where (s at time zone 'America/Toronto')::time = '10:00' and s > now() + interval '3 days' order by s limit 1 \gset
select test.ok('a time of one''s own is refused', pg_temp.book((:'at'::timestamptz + interval '7 minutes')::text, 'lg-kay@example.test', '+15550100206') like 'That time was just taken%');
select test.ok('name, address and number are asked for', pg_temp.book(:'at', 'lg-kay', '+15550100206') like 'Give your name%');
select pg_temp.book(:'at', 'LG-Kay@example.test', '+15550100206') as b \gset
select test.ok('booked: one email, without a name or their words', :'b'::jsonb #>> '{notices,0,code}' = 'call_booked' and :'b'::jsonb #>> '{notices,0,to,0}' = 'lg-kay@example.test' and (:'b'::jsonb -> 'notices')::text !~ 'Kay C|my tools');
select test.ok('two people never have one time', pg_temp.book(:'at', 'lg-ken@example.test', '+15550100207') like 'That time was just taken%');
select test.ok('one person has one call', pg_temp.book(:'at2', 'lg-kay@example.test', '+15550100207') like 'A call is booked%' and pg_temp.book(:'at2', 'lg-ken@example.test', '+15550100206') like 'A call is booked%');
select test.ok('the team sees it with its time', pg_temp.go(:'sup', 'staff_read', 'meetings') -> 'rows' @> '[{"name": "Kay Call", "topic": "listing", "note": "About my tools"}]' and pg_temp.go(:'sup', 'staff_read', 'lead', jsonb_build_object('id', :'b'::jsonb ->> 'lead_id')) #>> '{call,topic}' = 'listing');
select test.ok('the public answer has no name and no number', app.api('meeting', jsonb_build_object('id', :'b'::jsonb ->> 'id'))::text !~ 'Kay|5550100206');
select test.ok('a call ahead: no automatic follow-up', app.meeting_ahead((:'b'::jsonb ->> 'lead_id')::uuid));
select test.eq('no reminder days before', app.api('meetings_due') -> 'notices', '[]'::jsonb);
update app.meeting set created_at = now() - interval '9 days', starts_at = now() + interval '20 hours', ends_at = now() + interval '20 hours 20 minutes' where id = (:'b'::jsonb ->> 'id')::uuid;
select app.api('meetings_due') as d1 \gset
select test.ok('one reminder the day before', jsonb_array_length(:'d1'::jsonb -> 'notices') = 1 and :'d1'::jsonb #>> '{notices,0,code}' = 'call_reminder' and app.api('meetings_due') -> 'notices' = '[]');
update app.meeting set starts_at = now() + interval '9 minutes', ends_at = now() + interval '29 minutes' where id = (:'b'::jsonb ->> 'id')::uuid;
select app.api('meetings_due');
select test.ok('ten minutes before, a To do', (select title like 'Call at % as booked: Kay Call' from app.todo where subject = 'lead:' || (:'b'::jsonb ->> 'lead_id') and done_at is null));
select app.api('meeting_cancel', jsonb_build_object('id', :'b'::jsonb ->> 'id')) as c \gset
select test.ok('they cancel: an email, and the To do is done', :'c'::jsonb #>> '{notices,0,code}' = 'call_cancelled' and not exists (select 1 from app.todo where subject = 'lead:' || (:'b'::jsonb ->> 'lead_id') and done_at is null));
select test.throws('once', format($$select app.api('meeting_cancel', '{"id": "%s"}')$$, :'b'::jsonb ->> 'id'), 'cancelled before');
select pg_temp.book(:'at2', 'lg-ken@example.test', '+15550100207') as b2 \gset
select test.ok('we cancel: they get an email', pg_temp.go(:'sup', 'staff_do', 'meeting_do', jsonb_build_object('do', 'cancel', 'id', :'b2'::jsonb ->> 'id')) #>> '{notices,0,data,by}' = 'us');
update app.setting set value = 'false' where key = 'meetings_on';

-- ---- 5. one email to everybody
update app.setting set value = '"1 Test Street, Toronto"' where key = 'invite_mail_address';
update app.setting set value = '5000' where key = 'email_ses_daily_cap';
select app.api('text_stops_set', '{"numbers": ["+14165550151"]}');
create function pg_temp.member(p_name text, p_yes boolean) returns uuid language plpgsql as $$
declare v uuid := (app.api('account_register', jsonb_build_object('email', 'lg-' || p_name || '@example.test', 'name', initcap(p_name) || ' Member', 'password_hash', 'x')) ->> 'id')::uuid; begin
  update app.account set email_verified_at = now() where id = v;
  if p_yes then insert into app.contact_consent (email, brand_id, channel, status, basis, at) values ('lg-' || p_name || '@example.test', 'ajar', 'email', 'granted', 'express', '2026-01-01'); end if;
  return v; end $$;
select pg_temp.member('yes', true) as yes, pg_temp.member('later', true) as later, pg_temp.member('never', false) as never \gset
select (pg_temp.go(:'s1', 'staff_read', 'promo_mails') ->> 'people')::integer as n \gset
select test.ok('the count is shown before, and it is who agreed', :n = (select count(*) from app.promo_mail_people()) and exists (select 1 from app.promo_mail_people() where email = 'lg-yes@example.test') and not exists (select 1 from app.promo_mail_people() where email = 'lg-never@example.test'));
create function pg_temp.mail(p_staff uuid, p jsonb) returns text language plpgsql as $$ begin return app.door(p_staff, 'aal2', 'staff_do', 'promo_mail_do', p) ->> 'id'; exception when others then return sqlerrm; end $$;
select jsonb_build_object('do', 'save', 'subject', 'Tents for the summer', 'body', 'Tents and stoves are on the site for the summer.', 'send_on', (now() at time zone 'America/Toronto')::date + 1) as draft \gset
select test.ok('a wrong promo code is refused', pg_temp.mail(:'s1', :'draft'::jsonb || '{"code": "NOSUCH"}') like 'That promo code%');
select test.ok('another site is refused', pg_temp.mail(:'s1', :'draft'::jsonb || '{"link": "https://example.test"}') like 'The button opens%');
select test.ok('Finance does not write it', pg_temp.mail(:'fin', :'draft'::jsonb) like '%role%');
select pg_temp.mail(:'s1', :'draft'::jsonb) as m \gset
select pg_temp.mail(:'s1', jsonb_build_object('do', 'ask', 'id', :'m'));
select test.ok('the writer does not approve it', pg_temp.mail(:'s1', jsonb_build_object('do', 'approve', 'id', :'m')) like 'Somebody else approves%');
select test.eq('an Admin has a To do', (select role from app.todo where subject = 'promo_mail:' || :'m' and done_at is null), 'admin');
select test.eq('not approved: nothing is sent', app.promo_mail_next(500, pg_temp.ten(1)), '[]'::jsonb);
select test.eq('a second person approves it', pg_temp.mail(:'s2', jsonb_build_object('do', 'approve', 'id', :'m')), :'m');
select test.ok('its words are fixed now', pg_temp.mail(:'s1', :'draft'::jsonb || jsonb_build_object('id', :'m')) like 'This email was approved already%');
select test.eq('not before its day', app.promo_mail_next(500, pg_temp.ten()), '[]'::jsonb);
select test.eq('not in the evening', app.promo_mail_next(500, pg_temp.ten(1) + interval '11 hours'), '[]'::jsonb);
select app.promo_mail_next(1, pg_temp.ten(1)) as first \gset
select app.api('unsubscribe', '{"email": "lg-later@example.test"}');
select app.promo_mail_next(500, pg_temp.ten(1)) as rows \gset
select test.ok('on its day who agreed gets it, and who left in between does not', :'rows'::jsonb @> '[{"email": "lg-yes@example.test", "name": "Yes"}]' and not :'rows'::jsonb @> '[{"email": "lg-later@example.test"}]' and not :'rows'::jsonb @> '[{"email": "lg-never@example.test"}]');
select jsonb_build_object('mail_id', :'m', 'email', 'lg-yes@example.test', 'subject', 'Tents for the summer', 'html', '<p>Tents</p>', 'text', 'Tents', 'unsubscribe', 'https://site.example.test/unsubscribe?x=1') as q \gset
select test.eq('each person once', app.api('promo_mail_queue', :'q'::jsonb)::text || app.api('promo_mail_queue', :'q'::jsonb)::text, 'truefalse');
select test.eq('as marketing, with a way out', (select category || ' ' || (unsubscribe_url is not null) from app.notification_outbox where template = 'promo_mail' and to_address = 'lg-yes@example.test'), 'marketing true');
select pg_temp.mail(:'s1', jsonb_build_object('do', 'stop', 'id', :'m'));
select test.ok('stopped: nobody waits and what was not sent yet is held back', not exists (select 1 from app.promo_mail_send where mail_id = :'m' and status = 'waiting') and (select status from app.notification_outbox where template = 'promo_mail' and to_address = 'lg-yes@example.test') = 'suppressed');
select pg_temp.mail(:'adm', :'draft'::jsonb) as m2 \gset
select pg_temp.mail(:'adm', jsonb_build_object('do', 'ask', 'id', :'m2'));
select pg_temp.mail(:'s1', jsonb_build_object('do', 'decline', 'id', :'m2', 'note', 'Shorter please'));
select test.ok('declined: a draft again, with why', pg_temp.go(:'adm', 'staff_read', 'promo_mails') -> 'rows' @> jsonb_build_array(jsonb_build_object('id', :'m2', 'status', 'draft', 'note', 'Shorter please')));
select pg_temp.mail(:'adm', jsonb_build_object('do', 'ask', 'id', :'m2'));
select test.eq('an Admin may approve their own', pg_temp.mail(:'adm', jsonb_build_object('do', 'approve', 'id', :'m2')), :'m2');
select pg_temp.mail(:'adm', jsonb_build_object('do', 'stop', 'id', :'m2'));

-- ---- 6. lead finders
select pg_temp.member('finder', false) as finder \gset
create function pg_temp.bring(p_who uuid, p_phone text, p_more jsonb default '{}') returns text language plpgsql as $$ begin return app.api('finder_bring', jsonb_build_object('account_id', p_who, 'business', 'Example Tools', 'phone', p_phone, 'agreed', true) || p_more)::text; exception when others then return sqlerrm; end $$;
select test.ok('a member who is not one has no page', app.api('finder_mine', jsonb_build_object('account_id', :'finder')) is null and pg_temp.bring(:'finder', '+15550100210') like 'This page is not open%');
select test.ok('only an Admin adds one', pg_temp.try(:'fin', 'lead_finder_do', '{"do": "add", "email": "lg-finder@example.test", "fee": "50"}') <> 'ok');
select test.eq('with a fee', pg_temp.try(:'adm', 'lead_finder_do', '{"do": "add", "email": "LG-finder@example.test", "fee": "50"}'), 'ok');
select test.ok('they must have asked the business', pg_temp.bring(:'finder', '+15550100210', '{"agreed": false}') like 'Ask them first%');
select pg_temp.bring(:'finder', '+15550100210') as f \gset
select test.ok('a lead for the team, with a call planned', (select source || ':' || status || ':' || (follow_up_at is not null) from app.lead where id = (:'f'::jsonb ->> 'id')::uuid) = 'finder:new:true');
select test.ok('the same number again is no second lead and no fee', (pg_temp.bring(:'finder', '+15550100210')::jsonb ->> 'known')::boolean and (select count(*) from app.lead where phone = '+15550100210') = 1);
select count(*) as ledger from app.journal \gset
update app.lead set status = 'won' where id = (:'f'::jsonb ->> 'id')::uuid;
select test.ok('won: Finance has a To do with the fee', (select title || role from app.todo where subject like 'finder_fee:%' and done_at is null and title like '%Example Tools%') = 'Pay a lead finder $50.00 for Example Toolsfinance');
update app.lead set status = 'contacted' where id = (:'f'::jsonb ->> 'id')::uuid;
select test.ok('opened again: the fee is taken back', not exists (select 1 from app.todo where subject like 'finder_fee:%' and done_at is null and title like '%Example Tools%'));
update app.lead set status = 'won' where id = (:'f'::jsonb ->> 'id')::uuid;
select id as fl from app.finder_lead where lead_id = (:'f'::jsonb ->> 'id')::uuid \gset
select test.ok('the finder reads the state, and nothing of the lead', app.api('finder_mine', jsonb_build_object('account_id', :'finder')) -> 'rows' @> '[{"business": "Example Tools", "state": "ready", "fee_cents": 5000}]' and app.api('finder_mine', jsonb_build_object('account_id', :'finder'))::text !~ '5550100210');
select test.ok('Sales does not settle it', pg_temp.try(:'s1', 'lead_finder_do', jsonb_build_object('do', 'paid', 'id', :'fl')) <> 'ok');
select test.ok('a refusal says why', pg_temp.try(:'fin', 'lead_finder_do', jsonb_build_object('do', 'refuse', 'id', :'fl')) like 'Say why%');
select test.eq('Finance writes down that it was paid', pg_temp.try(:'fin', 'lead_finder_do', jsonb_build_object('do', 'paid', 'id', :'fl')), 'ok');
select test.ok('once', pg_temp.try(:'fin', 'lead_finder_do', jsonb_build_object('do', 'paid', 'id', :'fl')) like 'This fee was settled%');
select test.eq('and no money moved here', (select count(*) from app.journal), :ledger::bigint);
select pg_temp.bring(:'finder', '+15550100212', '{"business": "Example Boats"}')::jsonb ->> 'id' as dup \gset
insert into app.lead (id, name, email, source, form, brand_id) values (test.id('lg:keep'), 'Example Boats', 'lg-boats@example.test', 'website', 'contact', 'ajar');
select pg_temp.go(:'adm', 'staff_do', 'lead_merge', jsonb_build_object('keep', test.id('lg:keep'), 'other', :'dup'));
update app.lead set status = 'won' where id = test.id('lg:keep');
select test.eq('merged with another lead: the fee follows the one that stays', (select state from app.finder_lead where lead_id = test.id('lg:keep')), 'ready');
select pg_temp.go(:'adm', 'staff_do', 'lead_finder_do', jsonb_build_object('do', 'stop', 'id', :'finder'));
select test.ok('stopped: they read their list and bring no more', (app.api('finder_mine', jsonb_build_object('account_id', :'finder')) ->> 'active') = 'false' and pg_temp.bring(:'finder', '+15550100211') like 'This page is not open%');
-- what the next files expect
update app.staff set active = false where name like 'Lg %';
