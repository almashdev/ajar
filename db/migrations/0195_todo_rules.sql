-- 0195 (almash REQ-112): To do rules. Each To do goes to the role that can do it, and an Admin gets one only with a written reason. One
-- person has one "contact this person" To do. Work an agent handed back closes once somebody answered. A staff request reaches whoever
-- decides, and the answer reaches whoever asked. A bug report opens again when its fault comes back. Kit 0.76.0.
-- Test: db/tests/99_todo_rules.sql.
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

-- Ajar's hand-back had both checks in one line: the kit's two lines, so that the same change fits
select pg_temp.patch_fn('app._agent_handback(app.agent_item)'::regprocedure, $old$if p_item.source = 'todo' or exists (select 1 from app.todo where source = v_src and done_at is null) then return; end if;$old$, $new$if p_item.source = 'todo' then return; end if;
  if exists (select 1 from app.todo where source = v_src and done_at is null) then return; end if;$new$);

-- ---------------------------------------------------------------- @almash/kit sql/todo-rules.sql.tmpl
-- To do rules (kit 0.76.0, REQ-112; reference platform REQ-1022, 1338, 1373, 1375, 1377). Apply after todo-admin, reply-watch, self-heal,
-- bug-report, role-agents and alert-who, with pg_temp.patch_fn (patch-fn.sql.tmpl) in front.
--   1. The right role. A To do written without a role gets the one its rule names. An Admin only gets a kind with a written reason.
--   2. One To do per person. A second "contact this person" To do is added to the open one as a line, not as another To do.
--      Not merged: anything about money, a missed call or a waiting chat (each stays until it is answered), a To do that is paused, or
--      that belongs to somebody else. When a job closes the first one, what joined it opens again.
--   3. Work an agent handed back: a new note goes on the open To do. It closes once the person has their answer, the next daily check
--      went through, or the month it was about is over. What was handed back only because the agents were paused goes back to them.
--   4. A staff request is told to whoever decides, and the answer to whoever asked.
--   5. A bug report about a fault that comes back opens again, and the same fault does not file a second report.
-- The business adds its own rows to app.todo_rule (its kinds and its roles), then runs: select app.todo_rules_apply();
-- Placeholders: app.staff, s.active, s.role = 'admin' as in learn.sql.tmpl; assignee_staff_id: the column of app.todo that names
-- the person it was given to. app.todo needs the columns kind, detail, role and url.
create table app.todo_rule (
  src        text primary key check (src ~ '^[a-z][a-z0-9_-]{1,40}$'),  -- the first word of the To do's source, else its kind, else the first word of its subject
  role       text,                                                     -- who gets it when the writer named nobody
  admin_only text,                                                     -- why only an Admin can do it
  one_person boolean not null default false,                           -- "contact this person": one open To do for each person
  ask        boolean not null default false,                           -- a staff request with no alert of its own
  url        text check (url ~ '^/'),                                  -- its page when the writer gave none
  check (role is distinct from 'admin' or char_length(btrim(coalesce(admin_only, ''))) >= 10)
);
alter table app.todo_rule enable row level security;
revoke all on app.todo_rule from public, anon, authenticated, service_role;
grant select on app.todo_rule to service_role;
insert into app.todo_rule (src, role, admin_only) values
  ('bug', 'admin', 'Only an Admin reads and triages bug reports.'),
  ('crash', 'admin', 'Only an Admin sees the website errors.'),
  ('heal', 'admin', 'Only an Admin sees the self-healing page.'),
  ('heal_breaker', 'admin', 'Only an Admin switches a self-healing fix on again.'),
  ('ai_spend_alert', 'admin', 'Only an Admin changes the AI spending limits.'),
  ('ai_spend_stop', 'admin', 'Only an Admin changes the AI spending limits.'),
  ('agent_spend', 'admin', 'Only an Admin changes the budget of the agents.'),
  ('social', 'admin', 'Only an Admin approves the social plan, unless the business names a role.'),
  ('payout_approve', 'admin', 'Only an Admin approves money that goes out.'),
  ('payout_failed', 'admin', 'Only an Admin releases or cancels a payout.'),
  ('payout_wallet', 'admin', 'Only an Admin moves money to the payout account.'),
  ('payout_bank', 'admin', 'Only an Admin confirms the bank account a payout goes to.'),
  ('agent_handback', null, 'The agent of the Admins handed it back.'),
  ('staff', null, 'A person chose an Admin for it.'),
  ('manual', null, 'A person chose an Admin for it.');
insert into app.todo_rule (src, role) values ('card_refused', 'finance'), ('payout', 'finance'), ('payout_settle', 'finance');

alter table app.todo add column asked_by uuid, add column who text[],
  add column merged jsonb not null default '[]'::jsonb; -- the To dos that joined this one, whole
create index todo_asked_by on app.todo (asked_by) where asked_by is not null;

-- the rule of a To do, given as its row
create function app.todo_rule_of(t jsonb) returns app.todo_rule
language sql stable set search_path = pg_catalog, pg_temp as $$
  select r from app.todo_rule r, lateral (select array[case when t ->> 'source' like 'agent_handback:%:agent_spend:%' then 'agent_spend' end, split_part(t ->> 'source', ':', 1),
      t ->> 'kind', split_part(coalesce(t ->> 'subject', t ->> 'ref'), ':', 1)] as keys) k
   where r.src = any (k.keys) order by array_position(k.keys, r.src) limit 1 $$;

-- one line of the list of a To do that joined another
create function app.todo_also(p_title text, p_detail text) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$ select 'Also: ' || p_title || coalesce(': ' || nullif(btrim(p_detail), ''), '') $$;

create function app.todo_rules() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare j jsonb := to_jsonb(new); k app.todo_rule := app.todo_rule_of(j); o app.todo; v_also text := app.todo_also(new.title, new.detail); v_same text[] := array['kind', 'source', 'subject', 'subject_id', 'ref', 'object_id', 'lead_id', 'url'];
begin
  if new.role is null then
    new.role := case when new.source like 'agent_handback:%' and k.src is distinct from 'agent_spend' then split_part(new.source, ':', 2) else k.role end;
  end if;
  new.url := coalesce(new.url, k.url);
  -- the tests of a business set this, so that nobody adds an Admin To do without saying why it is an Admin's
  if new.role = 'admin' and k.admin_only is null and current_setting('app.todo_strict', true) = 'on' then
    raise exception 'A To do for an Admin needs its reason in app.todo_rule.admin_only: %', j;
  end if;
  if k.ask then new.asked_by := coalesce(new.asked_by, nullif(current_setting('app.staff_id', true), '')::uuid); end if;
  if k.one_person and new.url is not null then new.who := app.alert_who(new.url); end if;
  if new.who is null or new.done_at is not null or new.snoozed_until > now() then return new; end if;
  -- the same To do written again is the writer's business (its own "on conflict")
  if exists (select 1 from app.todo t where t.done_at is null and t.who && new.who
             and (select jsonb_agg(to_jsonb(t) -> c) from unnest(v_same) c) = (select jsonb_agg(j -> c) from unnest(v_same) c)) then return new; end if;
  select * into o from app.todo t where t.done_at is null and t.who && new.who and (t.snoozed_until is null or t.snoozed_until <= now())
     and t.role is not distinct from new.role and t.assignee_staff_id is not distinct from new.assignee_staff_id order by t.created_at, t.id limit 1 for update;
  if o.id is null then return new; end if;
  -- raised again by its job: it is in there already
  if exists (select 1 from jsonb_array_elements(o.merged) m where (select jsonb_agg(m -> c) from unnest(v_same || 'title'::text) c) = (select jsonb_agg(j -> c) from unnest(v_same || 'title'::text) c)) then return null; end if;
  -- no room to show it: it stays a To do of its own
  if length(concat_ws(E'\n', o.detail, v_also)) > 1900 then return new; end if;
  update app.todo t set priority = least(t.priority, new.priority), due = least(t.due, new.due), detail = concat_ws(E'\n', t.detail, v_also), merged = t.merged || jsonb_build_array(j - 'id' - 'merged') where t.id = o.id;
  return null;
end $$;

-- A person who ticks a To do off did all of it. A job that closes one knows only about its own part, so the To dos that had joined it open
-- again (as one, when there are more); the job of each closes it if it is done too.
create function app.todo_unmerge() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  -- one that was open before the business took these rules still has its own row
  update app.todo t set done_at = null, detail = m.v ->> 'detail' from jsonb_array_elements(new.merged) m (v) where t.id = (m.v ->> 'id')::uuid;
  insert into app.todo select (jsonb_populate_record(null::app.todo, m.v || jsonb_build_object('id', gen_random_uuid(), 'merged', '[]'::jsonb))).*
    from jsonb_array_elements(new.merged) with ordinality m (v, n) where not m.v ? 'id' order by m.n on conflict do nothing;
  return null;
end $$;
create trigger todo_unmerge after update of done_at on app.todo for each row
  when (old.done_at is null and new.done_at is not null and new.merged <> '[]'::jsonb and nullif(current_setting('app.staff_id', true), '') is null) execute function app.todo_unmerge();
drop trigger if exists todo_admin_role on app.todo;
drop function if exists app.todo_admin_role();
create trigger todo_rules before insert on app.todo for each row execute function app.todo_rules();

-- the To dos that are open when a business takes the rules: their role, whom they are about, and one for each person (the oldest stays)
create function app.todo_rules_apply() returns integer
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare t app.todo; o app.todo; n integer := 0;
begin
  update app.todo x set role = coalesce(x.role, case when x.source like 'agent_handback:%' and k.src is distinct from 'agent_spend' then split_part(x.source, ':', 2) else k.role end),
         url = coalesce(x.url, k.url), who = case when k.one_person and x.url is not null then app.alert_who(x.url) end
    from (select y.id, r.* from app.todo y left join lateral app.todo_rule_of(to_jsonb(y)) r on true where y.done_at is null) k where k.id = x.id;
  for t in select * from app.todo where done_at is null and who is not null and (snoozed_until is null or snoozed_until <= now()) order by created_at, id loop
    select x.* into o from app.todo x where x.done_at is null and x.who && t.who and (x.snoozed_until is null or x.snoozed_until <= now()) and (x.created_at, x.id) < (t.created_at, t.id)
       and x.role is not distinct from t.role and x.assignee_staff_id is not distinct from t.assignee_staff_id order by x.created_at, x.id limit 1;
    continue when o.id is null or length(concat_ws(E'\n', o.detail, app.todo_also(t.title, t.detail))) > 1900;
    update app.todo x set detail = concat_ws(E'\n', x.detail, app.todo_also(t.title, t.detail)), priority = least(x.priority, t.priority), due = least(x.due, t.due), merged = x.merged || jsonb_build_array(to_jsonb(t) - 'merged') where x.id = o.id;
    update app.todo x set done_at = now(), merged = '[]', detail = left(concat_ws(E'\n', 'Merged: one To do for each person.', x.detail), 1900) where x.id = t.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------------------------------------------ staff requests
create function app.todo_tell(p_to uuid[], p_code text, p_title text, p_body text, p_url text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  insert into app.alert (staff_id, code, tier, title, body, url, grp)
  select s.id, p_code, 'normal', left(p_title, 140), left(p_body, 400), coalesce(p_url, '/'), 'requests' from app.staff s where s.id = any (p_to) and s.active and s.email not like '%@agents.invalid';
  if found then perform app.live_bump(array['alerts']); end if;
exception when others then raise warning 'staff request alert: %', sqlerrm; -- the request itself is never lost for its alert
end $$;
create function app.todo_ask_tell() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare v uuid[]; v_me uuid := nullif(current_setting('app.staff_id', true), '')::uuid;
begin
  if tg_op = 'INSERT' then
    select array_agg(s.id) into v from app.staff s where s.active and s.role = new.role and s.id <> new.asked_by and s.email not like '%@agents.invalid';
    if v is null then select array_agg(s.id) into v from app.staff s where s.active and s.role = 'admin' and s.id <> new.asked_by; end if;
    perform app.todo_tell(v, 'staff_request', new.title, new.detail, new.url);
  -- closed by somebody else, who did not send their own answer in the same step
  elsif v_me is distinct from new.asked_by and not exists (select 1 from app.alert a where a.staff_id = new.asked_by and a.url = new.url and a.created_at = now()) then
    perform app.todo_tell(array[new.asked_by], 'staff_request_decided', 'Your request was closed: ' || new.title, null, new.url);
  end if;
  return null;
end $$;
create trigger todo_ask_tell after insert on app.todo for each row when (new.asked_by is not null and new.done_at is null) execute function app.todo_ask_tell();
-- at the end of the step, so that an answer written after the To do was closed counts
create constraint trigger todo_ask_told after update of done_at on app.todo deferrable initially deferred for each row when (new.asked_by is not null and old.done_at is null and new.done_at is not null) execute function app.todo_ask_tell();

-- The answer to a request that has its own table (status, asked_by, decided_by). The business puts the trigger on it:
--   create trigger refund_ask_told after update of status on app.refund_ask for each row execute function app.ask_answered('refund', '/staff/approvals', 'reason');
-- Arguments: what was asked for, the page, and optionally the column that holds the reason of the person who decided.
create function app.ask_answered() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if old.status = 'waiting' and new.status in ('approved', 'declined') and new.asked_by is distinct from new.decided_by and new.asked_by is not null then
    perform app.todo_tell(array[new.asked_by], 'staff_request_decided',
      format('Your %s request%s was %s', tg_argv[0], coalesce(' of $' || to_char((to_jsonb(new) ->> 'amount_cents')::numeric / 100, 'FM999999990.00'), ''), new.status), to_jsonb(new) ->> tg_argv[2], tg_argv[1]);
  end if;
  return null;
end $$;

-- ------------------------------------------------------------------------------------------------ work an agent handed back
-- a new note on the To do that is open already: the newest first. Daily checks are one To do, whatever their date.
create function app._agent_handback_again(p_item app.agent_item, p_src text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  update app.todo t set title = left(p_item.number || ' needs a person: ' || p_item.title, 200),
         detail = case when strpos(coalesce(t.detail, ''), coalesce(p_item.outcome, '')) > 0 then t.detail else left(concat_ws(E'\n', p_item.outcome, t.detail), 1900) end,
         priority = least(t.priority, case when p_item.priority <= 2 then 1 else 2 end)
   where t.done_at is null and regexp_replace(t.source, '\d{4}-\d\d-\d\d$', '') = regexp_replace(p_src, '\d{4}-\d\d-\d\d$', '') and (t.source = p_src or p_item.source = 'routine' and p_src not like '%:agent\_spend:%');
  return found;
end $$;
create function app._agent_handbacks_tick(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare t app.todo; i app.agent_item; v_role text; v_key text; v_seen text; v_waits text[]; v_shut boolean; n integer := 0;
begin
  for t in select * from app.todo where done_at is null and source like 'agent\_handback:%' order by source loop
    v_role := split_part(t.source, ':', 2);
    v_key := substr(t.source, length('agent_handback:' || v_role || ':') + 1);
    v_shut := false;
    if v_key like 'agent\_spend:%' then
      v_shut := v_key ~ '\d{4}-\d\d-\d\d$' and right(v_key, 10)::date < date_trunc('month', p_now at time zone 'UTC')::date;
    else
      select * into i from app.agent_item x where x.role = v_role and x.source <> 'todo' and x.finished_at is not null
         and left(split_part(coalesce(x.source_ref, x.number), '@', 1), 200 - length('agent_handback:' || v_role || ':')) = v_key order by x.finished_at desc limit 1;
      continue when i.id is null;
      if i.source = 'inbox' and v_role is distinct from v_seen then
        select coalesce(array_agg(split_part(w.ref, '@', 1)), '{}') into v_waits from app._agent_work(v_role) w where w.source = 'inbox';
        v_seen := v_role;
      end if;
      -- nobody waits any more: a person answered. Not when the agent wrote to them itself ("the team is looking at it") before it handed
      -- the work back: then the wait ended without an answer, and a person closes it. The list of waits looks back 14 days, so an older one stays until somebody closes it
      if i.source = 'inbox' then v_shut := i.finished_at < p_now - interval '10 minutes' and i.created_at > p_now - interval '13 days' and not v_key = any (v_waits)
              and not exists (select 1 from app.agent_call c where c.item_id = i.id and c.state = 'done');
      elsif i.source = 'routine' then v_shut := exists (select 1 from app.agent_item x where x.role = v_role and x.source = 'routine' and x.status = 'done' and x.finished_at > i.finished_at
              and regexp_replace(split_part(x.source_ref, '@', 1), '\d{4}-\d\d-\d\d$', '') = regexp_replace(v_key, '\d{4}-\d\d-\d\d$', ''));
      end if;
      if not v_shut and i.status = 'handed_back' and i.outcome like 'Agents are paused:%' and exists (select 1 from app.agent_role r where r.role = v_role and r.enabled)
         and exists (select 1 from app.agent_item x where x.status = 'done' and x.finished_at > i.finished_at) then
        update app.agent_item set status = 'queued', attempts = 0, claimed_at = null, finished_at = null, outcome = null where id = i.id;
        v_shut := true;
      end if;
    end if;
    if v_shut then update app.todo set done_at = p_now where id = t.id; n := n + 1; end if;
  end loop;
  if n > 0 then perform app.live_bump(array['todos']); end if;
  return n;
end $$;
select pg_temp.patch_fn('app._agent_handback(app.agent_item)'::regprocedure, $o$if exists (select 1 from app.todo where source = v_src and done_at is null) then return; end if;$o$, $n$if app._agent_handback_again(p_item, v_src) then return; end if;$n$);
do $$ begin
  -- the kit's own text left the note of the agent out
  if position('insert into app.todo (title, priority, source) values (' in (select prosrc from pg_proc where oid = 'app._agent_handback(app.agent_item)'::regprocedure)) > 0 then
    perform pg_temp.patch_fn('app._agent_handback(app.agent_item)'::regprocedure, 'insert into app.todo (title, priority, source) values (', 'insert into app.todo (detail, title, priority, source) values (left(p_item.outcome, 1900), ');
  end if;
end $$;
-- the watch runs every minute; the look at handed-back work every ten, and a fault in it never stops the watch
select pg_temp.patch_fn('app.reply_watch(timestamp with time zone)'::regprocedure, E'declare r record; n integer := 0;\nbegin\n', $n$declare r record; n integer := 0;
begin
  if extract(minute from p_now)::integer % 10 = 0 then
    begin perform app._agent_handbacks_tick(p_now); exception when others then raise warning 'handed-back work: %', sqlerrm; end;
  end if;
$n$);

-- ------------------------------------------------------------------------------------------------ a fault that comes back
-- The report already filed about this fault. One marked fixed opens again when the fault is seen after that, once what the signal looks
-- back on is all newer than the fix (emails a day, Google's pages 3 days, the rest 2 hours); one an Admin decided not to fix stays as decided. Null: there is none yet.
create function app.heal_report_back(p_incident uuid, p_now timestamptz default now()) returns uuid
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_id uuid; v_status text; v_at timestamptz; v_source text;
begin
  if to_regclass('app.bug_report') is null then return null; end if;
  select b.id, b.status, b.status_changed_at, i.source into v_id, v_status, v_at, v_source from app.heal_incident i join app.heal_incident h on h.fingerprint = i.fingerprint join app.bug_report b on b.id = h.bug_report_id
   where i.id = p_incident order by b.created_at desc limit 1;
  if v_status = 'fixed' and v_at < p_now - (case v_source when 'gsc' then interval '3 days' when 'queue' then interval '1 day' else interval '2 hours' end) then
    update app.bug_report set status = 'triaged', status_changed_at = p_now, status_changed_by = null, updated_at = p_now,
           admin_notes = right(concat_ws(E'\n', admin_notes, 'Opened again on ' || to_char(p_now at time zone 'America/Toronto', 'FMMonth FMDD') || ': the fault came back' || coalesce(' after ' || fixed_in, '') || '.'), 8000)
     where id = v_id;
    perform app.heal_audit('heal_report_reopened', 'bug_report:' || v_id, jsonb_build_object('incident', p_incident));
  end if;
  return v_id;
end $$;
select pg_temp.patch_fn('app.heal_escalate(uuid, text, timestamp with time zone)'::regprocedure, $o$  if v_rep is not null and to_regclass('app.bug_report') is not null$o$, $n$  v_bug := app.heal_report_back(i.id, p_now);
  if v_bug is null and v_rep is not null and to_regclass('app.bug_report') is not null$n$);
select pg_temp.patch_fn('app.job_heal(timestamp with time zone)'::regprocedure, $o$state = sig.state, updated_at = p_now where id = i.id;
      continue;$o$, $n$state = sig.state, updated_at = p_now where id = i.id;
      if i.bug_report_id is not null then perform app.heal_report_back(i.id, p_now); end if;
      continue;$n$);

do $$ declare f text; begin
  foreach f in array array['app.todo_rule_of(jsonb)', 'app.todo_also(text, text)', 'app.todo_unmerge()', 'app.todo_rules()', 'app.todo_rules_apply()', 'app.todo_tell(uuid[], text, text, text, text)', 'app.todo_ask_tell()', 'app.ask_answered()',
                           'app._agent_handback_again(app.agent_item, text)', 'app._agent_handbacks_tick(timestamptz)', 'app.heal_report_back(uuid, timestamptz)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- the kinds of this business
insert into app.todo_rule (src, role, admin_only, one_person, ask, url) values
  ('lead', null, null, true, false, null),
  ('reply_unanswered', 'support', null, false, false, '/staff/unanswered'),
  ('refund_approval', 'admin', 'Only an Admin approves money that goes back.', false, false, null),
  ('invite_stop', 'admin', 'Only an Admin turns the shop invitations on again.', false, false, null),
  ('lister_step', null, 'The step itself is an Admin step.', false, false, null),
  ('agent_ask', null, 'An agent needs an answer from an Admin.', false, false, null);
select app.todo_rules_apply();
create trigger refund_ask_told after update of status on app.refund_ask for each row execute function app.ask_answered('refund', '/staff/approvals');

update app.schema_marker set version = 195, applied_at = now();
