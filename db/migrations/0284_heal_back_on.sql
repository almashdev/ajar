-- 0284_heal_back_on: repairs come back by themselves, failures are counted for a day, last month's plan is over (almash REQ-158).
-- The kit's sql/patch-fn.sql.tmpl, then sql/heal-back-on.sql.tmpl (kit 0.124.0) as it is. See docs/changes.
-- Put at the top of any migration that changes a function in place. Migrations are history (spec section 4): an applied
-- migration is never edited, so a change to a function is a new migration that wraps or patches it. patch_fn stops the
-- migration when the old text is not found, so a change another migration made to the same function is noticed instead
-- of overwritten.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- A new function that must be callable by the same roles as the one it replaces.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- Use:
--   select pg_temp.patch_fn('app.price_lines(jsonb)'::regprocedure, 'old text', 'new text');

-- Repairs come back by themselves, failures are counted for a day, last month's plan is over (REQ-158).
-- Apply after self-heal and todo-rules, with pg_temp.patch_fn (patch-fn.sql.tmpl) in front. Works on every version of self-heal.
--   1. A repair that switched itself off after failures in a row stayed off for good, and its To do waited for an Admin: on Jan 2 2027
--      four businesses had one open for up to 26 days. It now comes back after seven days. One more failure switches it off again.
--   2. A job that runs every minute never lost its old failures: the count was cleared only when the job had not run for a day, so the
--      summary said "25370 failures in 24 hours" of a job that was well. Failures are now counted by the hour.
--   3. "Approve the social plan for December" ends with December.
--   4. After a return to the previous build a person looks at the new one. When another build runs a day later, that is settled: the
--      To do stayed open (one business had two, the oldest a week old).
create table app.heal_tick_fail (
  job  text not null,
  hour timestamptz not null,
  n    integer not null default 1,
  primary key (job, hour)
);
alter table app.heal_tick_fail enable row level security;
revoke all on app.heal_tick_fail from public, anon, authenticated;
grant select on app.heal_tick_fail to service_role;

create function app.heal_tick_count() returns trigger
language plpgsql set search_path = app, pg_temp as $$
begin
  if not new.ok and (tg_op = 'INSERT' or new.at is distinct from old.at) then
    insert into app.heal_tick_fail as f (job, hour) values (new.job, date_trunc('hour', new.at)) on conflict (job, hour) do update set n = f.n + 1;
    delete from app.heal_tick_fail where job = new.job and hour < new.at - interval '2 days';
  end if;
  new.fails_24h := coalesce((select sum(f.n) from app.heal_tick_fail f where f.job = new.job and f.hour > new.at - interval '24 hours'), 0);
  return new;
end $$;
revoke all on function app.heal_tick_count() from public, anon, authenticated;
grant execute on function app.heal_tick_count() to service_role;
-- an insert that meets an existing row goes on as its update, so the failure is counted there and not twice
create trigger heal_tick_count_new after insert on app.heal_tick_run for each row when (not new.ok) execute function app.heal_tick_count();
create trigger heal_tick_count before update on app.heal_tick_run for each row execute function app.heal_tick_count();
update app.heal_tick_run set fails_24h = 0 where fails_24h <> 0;

-- a repair that is on again, by itself or by an Admin, asks nobody any more
create function app.heal_on_again() returns trigger
language plpgsql set search_path = app, pg_temp as $$
begin
  update app.todo set done_at = now() where source = 'heal_breaker:' || new.id and done_at is null;
  return null;
end $$;
revoke all on function app.heal_on_again() from public, anon, authenticated;
grant execute on function app.heal_on_again() to service_role;
create trigger heal_on_again after update of enabled on app.heal_playbook for each row when (new.enabled and not old.enabled) execute function app.heal_on_again();
update app.todo t set done_at = now() where t.done_at is null and exists (select 1 from app.heal_playbook b where b.enabled and t.source = 'heal_breaker:' || b.id);

create function app.heal_tidy(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare p record; n integer := 0;
begin
  -- what an Admin switched off stays off
  for p in update app.heal_playbook b set enabled = true, disabled_at = null, disabled_reason = null, updated_at = p_now,
                  consecutive_failures = greatest((select breaker_failures from app.heal_setting) - 1, 0)
            where not b.enabled and b.disabled_reason like '%circuit breaker%' and b.disabled_at < p_now - interval '7 days' returning b.id loop
    perform app.heal_audit('heal_back_on', 'heal_playbook:' || p.id, '{}'::jsonb);
    n := n + 1;
  end loop;
  -- a day later another build runs, and for an hour: the job closes the problem and its To do now, as it does any problem that is gone
  update app.heal_incident h set keep_open = false, updated_at = p_now from app.heal_server_state ss
   where h.keep_open and h.status = 'escalated' and h.escalated_at < p_now - interval '1 day' and ss.deployed_at > h.escalated_at and ss.deployed_at < p_now - interval '1 hour';
  -- the month of a plan is over: nobody can approve it any more (the source, subject or reference names the month)
  update app.todo t set done_at = p_now from (
    select x.id, substring(concat_ws(' ', to_jsonb(x) ->> 'source', to_jsonb(x) ->> 'subject', to_jsonb(x) ->> 'ref') from 'social(?:_plan)?:(2[0-9]{3}-(?:0[1-9]|1[0-2]))') as ym
      from app.todo x where x.done_at is null) m
   where t.id = m.id and m.ym is not null and (m.ym || '-01')::date + interval '1 month' <= p_now;
  return n;
end $$;
revoke all on function app.heal_tidy(timestamptz) from public, anon, authenticated;
grant execute on function app.heal_tidy(timestamptz) to service_role;
select pg_temp.patch_fn('app.job_heal(timestamptz)'::regprocedure, '  -- 1. the problems now: open or update their incidents', '  perform app.heal_tidy(p_now);
  -- 1. the problems now: open or update their incidents');

update app.schema_marker set version = 284, applied_at = now();
