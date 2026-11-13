-- The rate check as the server role calls it, and the audit log's lock.
select test.suite('kit rate check');
grant usage on schema test to anon, authenticated, service_role;   -- so an assertion can run as the role it is about

-- The statement of security/rate.ts (RATE_CHECK_SQL), prepared with untyped parameters the way the driver sends it.
set role service_role;
prepare rc as select app.rate_check($1, $2, $3) as ok;
select test.lives('the kit''s statement runs as service_role', $$execute rc('t:run', 2, '1 hour')$$);
create temp table rc_out (n integer, ok boolean);
grant all on rc_out to public;
insert into rc_out select 1, app.rate_check('t:k', 2, '1 hour');
insert into rc_out select 2, app.rate_check('t:k', 2, '1 hour');
insert into rc_out select 3, app.rate_check('t:k', 2, '1 hour');
select test.eq('two calls are allowed, the third is refused', (select string_agg(ok::text, ',' order by n) from rc_out), 'true,true,false');
select test.eq('another key is not affected', app.rate_check('t:other', 2, '1 hour'), true);
-- a new window starts a new count: fill a one-second window, wait it out, and the next call is the first of its window
select app.rate_limit('t:w', 1, interval '1 second'), app.rate_limit('t:w', 1, interval '1 second');
select pg_sleep(1.1);
select test.eq('the limit is per window', app.rate_limit('t:w', 1, interval '1 second'), true);
select test.throws('service_role cannot clear the hits to lift a limit', 'delete from app.rate_limit_hits', 'permission denied');
reset role;

set role anon;
select test.throws('anon cannot call the rate check', $$select app.rate_check('t:anon', 2, '1 hour')$$, 'permission denied');
reset role;
set role authenticated;
select test.throws('authenticated cannot call the rate check', $$select app.rate_check('t:auth', 2, '1 hour')$$, 'permission denied');
select test.throws('authenticated cannot call the audit trigger function', 'select app.audit_log_no_change()', 'permission denied');
reset role;

select test.suite('kit audit log');
insert into app.audit_log (actor, action) values ('test', 'made');
select test.throws('an audit row cannot be updated', $$update app.audit_log set action = 'x'$$, 'cannot be changed');
select test.throws('an audit row cannot be deleted', 'delete from app.audit_log', 'cannot be changed');
select test.throws('the audit log cannot be emptied', 'truncate app.audit_log', 'cannot be changed');
select test.eq('the row is still there', (select count(*) from app.audit_log where actor = 'test'), 1::bigint);
