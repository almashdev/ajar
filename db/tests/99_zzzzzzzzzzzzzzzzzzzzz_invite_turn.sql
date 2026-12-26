-- 0209: Ajar writes first to an address on its own 30 days of 120, 30 days or more away from Boook's.
select test.suite('whose turn an invitation is');
create temp table turn as select e, d, app.invite_turn(e, false, date '2026-12-26' + d) as ajar, app.invite_turn(e, true, date '2026-12-26' + d) as other from unnest(array['info@pine.example.test', 'stay@oak.example.test', 'hello@lake.example.test']) e, generate_series(0, 359) d;
select test.eq('each brand has 90 days of 360', (select array_agg(distinct array[a, b]) from (select count(*) filter (where ajar) a, count(*) filter (where other) b from turn group by e) x), array[array[90, 90]]::bigint[]);
select test.ok('never within 30 days of each other', not exists (select 1 from turn x join turn y on y.e = x.e and x.ajar and y.other and abs(x.d - y.d) <= 30));
-- two shops that pass every other line, one with its turn today
select 'https://t' || min(n) filter (where t) || '.example.test/' as yes, 'https://t' || min(n) filter (where not t) || '.example.test/' as no
  from (select n, app.invite_turn('info@t' || n || '.example.test', false, (now() at time zone 'America/Toronto')::date) as t from generate_series(1, 400) n) x \gset
insert into app.account (email, name, place_id, lister_status, lister_type, marketing_email) select x || '@sourced.example.test', x, 'ottawa', 'approved', 'business', false from unnest(array['turn-yes', 'turn-no']) x;
insert into app.source_business (source, source_ref, name, place_id, account_id, listed, website, site_state, site_read_at, slug)
  select 'fixture', a.name, a.name, 'ottawa', a.id, true, case a.name when 'turn-yes' then :'yes' else :'no' end, 'ok', now(), a.name from app.account a where a.email in ('turn-yes@sourced.example.test', 'turn-no@sourced.example.test');
insert into app.source_claim_mail (business_id, to_email, status, page_email, page_sure, found_url, no_solicit) select id, x.m, 'held', x.m, x.m, website || 'contact', false from app.source_business b, lateral (select 'info@' || split_part(b.website, '/', 3) as m) x where source_ref like 'turn-%';
select test.eq('both pass every other line', (select count(*)::int from app.source_claim_mail m join app.source_business b on b.id = m.business_id where b.source_ref like 'turn-%' and app.invite_block(m) is null), 2);
select test.ok('the Admin sees how many have their turn now', (app.invite_counts() ->> 'turn')::int between 1 and (app.invite_counts() ->> 'ready')::int - 1);
update app.setting set value = case key when 'invite_from_hour' then '0' else '24' end::jsonb where key in ('invite_from_hour', 'invite_to_hour'); -- 0218: at any hour here
create temp table kept as select key, value from app.setting where key in ('sourced_claim_email_on', 'invite_mail_address', 'mail_events_at', 'invite_daily_cap', 'invite_warm_start');
update app.source_claim_mail set complained_at = null, bounced_at = null where complained_at is not null or bounced_at is not null;
update app.setting set value = case key when 'sourced_claim_email_on' then 'true' when 'invite_mail_address' then '"100 Sample Street, Toronto, Ontario M5V 0A0"' when 'mail_events_at' then to_jsonb(now()::text) else '100' end::jsonb, updated_at = clock_timestamp() where key in (select key from kept);
-- a business that texted STOP on the shared line is not invited (REQ-132); START ends it
update app.source_business set phone = '+14165550153' where source_ref in ('turn-yes', 'turn-no');
select app.api('text_stops_set', '{"numbers": ["+14165550153"]}');
select test.eq('a business on STOP passes no invitation line', (select count(*)::int from app.source_claim_mail m join app.source_business b on b.id = m.business_id where b.source_ref like 'turn-%' and app.invite_block(m) is null), 0);
select app.api('text_stops_set', '{"numbers": []}');
select app.api('source_claim_release', '{"limit": 100}') as r \gset
select test.eq('only the one with its turn is written to', (select string_agg(b.source_ref || ' ' || m.status, ',' order by b.source_ref) from app.source_claim_mail m join app.source_business b on b.id = m.business_id where b.source_ref like 'turn-%'), 'turn-no held,turn-yes queued');
-- 0218: after a comparison with Boook only a shop that both list waits, and one added since then
update app.source_claim_mail set status = 'held', invited_at = null where business_id in (select id from app.source_business where source_ref like 'turn-%');
select test.ok('the list holds hashes and days, no name', (select bool_and(k ~ '^[0-9a-f]{64}$' and coalesce(v, '2026-01-01') ~ '^\d{4}-\d\d-\d\d$') from jsonb_each_text(app.invite_domains()) x(k, v)));
select test.ok('both shops are on it', app.invite_domains() ? app.invite_domain_key(split_part(:'yes', '/', 3)) and app.invite_domains() ? app.invite_domain_key(split_part(:'no', '/', 3)));
select app.invite_compare('replace', app.invite_domains(), jsonb_build_object(app.invite_domain_key(split_part(:'yes', '/', 3)), current_date - 3)) as c \gset
select app.api('source_claim_release', '{"limit": 100}') as r \gset
select test.eq('Boook wrote to one 3 days ago: it waits, though it has its turn; the other is only on our list and goes', (select string_agg(b.source_ref || ' ' || m.status, ',' order by b.source_ref) from app.source_claim_mail m join app.source_business b on b.id = m.business_id where b.source_ref like 'turn-%'), 'turn-no queued,turn-yes held');
select test.eq('and our list says that we wrote today', app.invite_domains() ->> app.invite_domain_key(split_part(:'no', '/', 3)), ((now() at time zone 'America/Toronto')::date)::text);
delete from app.invite_compared where true;
update app.setting s set value = k.value from kept k where k.key = s.key;
delete from app.source_business where source_ref in ('turn-yes', 'turn-no');
