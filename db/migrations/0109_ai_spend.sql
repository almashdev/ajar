-- 0109 REQ-107 (CarmaCars REQ-861): AI spend guard from the kit (sql/ai-spend.sql.tmpl, kit 0.35.1): paid calls recorded with their cost, alert US$20 and stop US$40 a month.
-- AI spend guard (CarmaCars REQ-861, Almash REQ-107): every paid AI call is recorded with its cost; this month's total (Toronto
-- calendar month) opens one To do at the alert line and a second at the stop line; at the stop line background AI work waits
-- until next month. Apply after alerts.sql.tmpl (app.todo). The lines are a row an Admin may change, never constants in code.
create table app.ai_served (
  id        bigint generated always as identity primary key,
  purpose   text not null check (length(purpose) between 1 and 60),
  provider  text not null check (length(provider) between 1 and 30),
  ok        boolean not null,
  reason    text check (length(reason) <= 40),
  model     text check (length(model) <= 120),
  ms        integer check (ms >= 0),
  usd       numeric(12,6) check (usd >= 0),
  at        timestamptz not null default now()
);
create index ai_served_at_idx on app.ai_served (at);
create table app.ai_spend_line (
  one        boolean primary key default true check (one),
  alert_usd  numeric not null default 20 check (alert_usd > 0),
  stop_usd   numeric not null default 40 check (stop_usd >= alert_usd)
);
insert into app.ai_spend_line default values;
do $$
declare t text;
begin
  foreach t in array array['ai_served', 'ai_spend_line'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', t);
    execute format('grant select, insert, update on app.%I to service_role', t);
  end loop;
end $$;
revoke all on sequence app.ai_served_id_seq from public, anon, authenticated;
grant usage on sequence app.ai_served_id_seq to service_role;

-- one call, never awaited by the site; a bad row is dropped, never an error
create function app.ai_served_add(p jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.ai_served (purpose, provider, ok, reason, model, ms, usd)
  values (left(coalesce(p ->> 'purpose', 'unknown'), 60), left(coalesce(p ->> 'provider', 'none'), 30), coalesce((p ->> 'ok')::boolean, false),
          left(p ->> 'reason', 40), left(p ->> 'model', 120), nullif(p ->> 'ms', '')::integer, nullif(p ->> 'usd', '')::numeric);
exception when others then null;
end $$;

-- this month's spend against the lines; opens the To do's once each
create function app.ai_spend(p_now timestamptz default now()) returns jsonb
language plpgsql volatile security definer set search_path = app, pg_temp as $$
declare
  v_month date := date_trunc('month', p_now at time zone 'America/Toronto')::date;
  v_start timestamptz := (v_month::timestamp) at time zone 'America/Toronto';
  v_key text := to_char(v_month, 'YYYY-MM');
  v_usd numeric;
  v_alert numeric;
  v_stop numeric;
begin
  select alert_usd, stop_usd into v_alert, v_stop from app.ai_spend_line where one;
  select coalesce(sum(usd), 0) into v_usd from app.ai_served where at >= v_start and at <= p_now and usd is not null;
  if v_usd >= v_alert and not exists (select 1 from app.todo where source = 'ai_spend_alert:' || v_key) then
    insert into app.todo (title, priority, source)
    values (format('AI spend passed US$%s this month', v_alert), 1, 'ai_spend_alert:' || v_key);
  end if;
  if v_usd >= v_stop and not exists (select 1 from app.todo where source = 'ai_spend_stop:' || v_key) then
    insert into app.todo (title, priority, source)
    values (format('AI spend reached US$%s: background AI stopped until next month', v_stop), 1, 'ai_spend_stop:' || v_key);
  end if;
  return jsonb_build_object('usd', round(v_usd, 4), 'alert_usd', v_alert, 'stop_usd', v_stop, 'stopped', v_usd >= v_stop, 'month', v_key);
end $$;
revoke all on function app.ai_served_add(jsonb), app.ai_spend(timestamptz) from public, anon, authenticated;
grant execute on function app.ai_served_add(jsonb), app.ai_spend(timestamptz) to service_role;
update app.schema_marker set version = 109, applied_at = now();
