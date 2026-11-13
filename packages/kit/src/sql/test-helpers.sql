-- Test helpers. Loaded once, after the migrations, by scripts/test.sh. Not a migration.
-- Assertions record a row in test.results and never abort the run, so one run reports everything.

create schema if not exists test;

create table test.results (
  id      bigint generated always as identity primary key,
  suite   text not null,
  name    text not null,
  passed  boolean not null,
  detail  text
);

-- The one function that writes results; it runs as its owner so assertions made while acting
-- as a restricted role can still record their outcome.
create or replace function test.record(p_name text, p_passed boolean, p_detail text default null) returns void
language plpgsql security definer set search_path = test, pg_catalog as $$
begin
  insert into test.results (suite, name, passed, detail)
  values (coalesce(nullif(current_setting('test.suite', true), ''), 'unnamed'), p_name, coalesce(p_passed, false), p_detail);
  if not coalesce(p_passed, false) then
    raise warning 'FAIL  %  %', p_name, coalesce(p_detail, '');
  end if;
end $$;

create or replace function test.suite(p_name text) returns void
language sql as $$ select set_config('test.suite', p_name, false); $$;

create or replace function test.ok(p_name text, p_condition boolean, p_detail text default null) returns void
language sql as $$ select test.record(p_name, p_condition, p_detail) $$;

-- Compare as text, so money in cents, dates and enums all read the same way.
create or replace function test.eq(p_name text, p_got anycompatible, p_want anycompatible) returns void
language sql as $$
  select test.record(p_name, p_got is not distinct from p_want,
                     case when p_got is distinct from p_want then format('got %s, want %s', p_got::text, p_want::text) end)
$$;

-- Dollars as written in the specifications: test.money('1,922.25') = 192225 cents.
create or replace function test.money(p_dollars text) returns bigint
language sql immutable as $$ select round(replace(replace(p_dollars, ',', ''), '$', '')::numeric * 100)::bigint $$;

-- The statement must fail, with a message containing p_like. Runs with the caller's rights,
-- so it also proves what a restricted role cannot do.
create or replace function test.throws(p_name text, p_sql text, p_like text default null) returns void
language plpgsql as $$
declare
  v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_msg = message_text;
    perform test.record(p_name, p_like is null or v_msg ilike '%' || p_like || '%',
                        case when p_like is not null and v_msg not ilike '%' || p_like || '%'
                             then format('failed with "%s", wanted "%s"', v_msg, p_like) end);
    return;
  end;
  perform test.record(p_name, false, 'statement succeeded but should have failed');
end $$;

-- The statement must succeed.
create or replace function test.lives(p_name text, p_sql text) returns void
language plpgsql as $$
declare
  v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_msg = message_text;
    perform test.record(p_name, false, 'failed with "' || v_msg || '"');
    return;
  end;
  perform test.record(p_name, true);
end $$;

-- Rows a write statement touched (an UPDATE that row-level security hides affects 0 rows).
create or replace function test.affected(p_sql text) returns bigint
language plpgsql as $$
declare
  n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;

-- Rows a query returns to the caller; -1 when the caller has no privilege at all.
create or replace function test.visible(p_sql text) returns bigint
language plpgsql as $$
declare
  n bigint;
begin
  execute 'select count(*) from (' || p_sql || ') q' into n;
  return n;
exception when insufficient_privilege then
  return -1;
end $$;

-- ------------------------------------------------------------------ fixtures
-- A stable uuid from a label, so a suite refers to the same row by name.
create or replace function test.id(p_label text) returns uuid
language sql immutable as $$ select md5('almash-test:' || p_label)::uuid $$;

-- A staff member of the business (app.staff of platform.sql.tmpl), active, with a role.
create or replace function test.mk_staff(p_label text, p_role text default 'staff', p_owner boolean default false) returns uuid
language plpgsql as $$
declare v_id uuid := test.id('staff:' || p_label);
begin
  insert into app.staff (id, email, name, role, owner) values (v_id, lower(p_label) || '@example.test', p_label, p_role, p_owner)
  on conflict (id) do nothing;
  return v_id;
end $$;

-- Usage in db/tests/NN_name.sql:  select test.suite('orders'); select test.eq('total', app.order_total(...), 1299);
-- Results: select * from test.results where not passed;  (CI fails when any row is returned)
