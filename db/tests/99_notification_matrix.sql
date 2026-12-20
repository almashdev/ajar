-- REQ-035 (0113): the notification matrix. Every email in emails/catalogue.json has a recipient and a channel (the
-- outbox category), staff emails go to staff only, codes are unique, and every notice the database hands the server
-- to send ('code', '<x>', 'to') is catalogued, so a new event cannot ship with no recipient or channel.
\set cat `cat emails/catalogue.json`
select test.suite('notification matrix');
create temp table nm as select e ->> 'code' code, e ->> 'to' rcpt, e ->> 'category' category from jsonb_array_elements((:'cat'::jsonb) -> 'emails') e;
select test.ok('the catalogue lists the emails', (select count(*) from nm) > 100);
select test.eq('every email has a code, a recipient and a channel', (select count(*) from nm where coalesce(code, '') = '' or coalesce(rcpt, '') = '' or coalesce(category, '') = ''), 0::bigint);
select test.eq('every recipient is a known one (names any other)', (select string_agg(distinct rcpt, ', ') from nm where rcpt not in ('renter', 'lister', 'staff', 'person', 'member', 'renter and lister', 'customer')), null);
select test.eq('every channel is an outbox category (names any other)', (select string_agg(distinct category, ', ') from nm
  where category not in (select unnest(regexp_matches(pg_get_constraintdef(c.oid), '''([a-z]+)''', 'g')) from pg_constraint c where c.conname = 'notification_outbox_category_check')), null);
select test.eq('staff emails go to staff, and only staff get them (names any other)', (select string_agg(code, ', ') from nm where (rcpt = 'staff') <> (category = 'staff')), null);
select test.eq('codes are unique', (select count(*) - count(distinct code) from nm), 0::bigint);
select test.eq('every notice the database sends is catalogued (names any other)', (select string_agg(distinct m[1], ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  cross join lateral regexp_matches(p.prosrc, '''code'', ''([a-z][a-z0-9_]+)'', ''to''', 'g') m where n.nspname = 'app' and m[1] not in (select code from nm)), null);
drop table nm;
