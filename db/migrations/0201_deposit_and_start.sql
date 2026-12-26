-- 0201 The deposit and the start of a rental (REQ-112; reference platform REQ-0726, 1084, 1274, 1361, 1367, 1382, 1384, 1390).
-- A refused deposit hold is tried again every three hours, and near an hourly start every half hour. The renter can place it
-- with the same card or another one. A hold is renewed before the bank lets it go, and a changed deposit replaces it. A hold
-- is not let go while somebody wrote about damage, a claim is open or money is owed. Staff, the lister and the renter see
-- Good to go or Not yet before a pickup. A rental that is not ready near its start, a person who waits at the meeting place
-- and a pickup or return check nobody did are followed up by themselves. A refused ID asks for the exact fix. Days that are
-- taken come with the nearest free days and similar items.
-- The damage words, the watch and the renewed hold come from the kit (start-watch and hold-renew, 0.80.0).
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzz_deposit_start.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ from the kit: start-watch.sql.tmpl (0.80.0)
-- The start of a rental, a stay or a job (kit 0.80.0, REQ-112; reference platform REQ-1084, 1274, 1275, 1381, 1384).
-- After alerts.sql.tmpl. No placeholders.
--   app.damage_words(text, more)  the words about damage in a message, or null. A deposit waits while a customer or staff
--                                 message since the start has some, until a person says it is not damage to charge.
--   app.says_here(text)           "I'm here", "nobody is here", "waiting outside": the customer stands at the door.
--   app.watch_sync(kind, rows)    what is wrong right now, as the brand's own query sees it. Each thing opens one To do and
--                                 an alert that comes back until somebody closes the To do; the To do closes by itself
--                                 when the thing is no longer in the list.

-- A quoted email, "no damage", "damage waiver" and "damage deposit" are not about damage. p_more: the brand's own words, a
-- regular expression ('stain(s|ed)?|torn').
create function app.damage_words(p_text text, p_more text default null) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
  with c as (
    select regexp_replace(regexp_replace(regexp_replace(regexp_replace(translate(left(coalesce(p_text, ''), 20000), '’‘', ''''''),
             '(\n|^)\s*(-{3,} ?(Original|Forwarded) ?[Mm]essage|_{10,}\s*\n|From: [^\n]*\n(Sent|Date): )[\s\S]*', ''),
             '(^|\n)\s*On [^\n]*[0-9][^\n]*wrote:', '', 'g'),
             '(^|\n)>[^\n]*', '', 'g'),
             '\m(no|not any|without( any)?|zero|any) (new |visible |other )?(damages?|scratch(es)?|dents?|cracks?|marks?|accidents?)(,? ?(or |nor |and )?(any |new )?(damages?|scratch(es)?|dents?|cracks?|marks?|accidents?))*\M|\m(not|isn''t|wasn''t|aren''t|never|didn''t|nothing( is| was)?|did not|don''t) (damaged?|broken?|break|cracked|crack|scratched|scratch|dented|torn|ripped|bent)(,? (or |nor |and )?(damaged?|broken?|break|cracked|crack|scratched|scratch|dented|torn|ripped|bent))*\M|\m(accidental )?damage (waiver|protection|coverage|cover|policy|deposit|hold)\M|\mdamages? deposit\M|\mby accident\M|\mscratch that\M|\mtorn between\M', ' ', 'gi') as t),
  m as (select t, regexp_instr(t, '\m(damag(e|es|ed|ing)|scratch(es|ed)?|dent(s|ed)?|scrap(ed|es)|crash(ed)? (it|into)|accidents?|crack(s|ed)?|shattered|smash(ed)?|broke|broken|snapped|bent|ripped|torn|chipped|leaking|burn(t|ed)|repair(s|ed|ing)?|stopped working|(it|item|unit|machine|tool|camera|battery|motor|engine|screen|button|switch) (does|did|do)(n''t| not) (work|turn on|start)' || coalesce('|' || nullif(p_more, ''), '') || ')\M', 1, 1, 0, 'i') as at from c)
  select case when at > 0 then btrim(case when at > 71 then '...' else '' end || regexp_replace(substr(t, greatest(at - 70, 1), 200), '\s+', ' ', 'g')
                                     || case when length(t) > greatest(at - 70, 1) + 199 then '...' else '' end) end from m $$;

-- Said at the door, so the words end the thought: "I'm here", not "I'm here to help".
create function app.says_here(p_text text) returns boolean
language sql immutable set search_path = pg_catalog, pg_temp as $$
  with t as (select translate(left(coalesce(p_text, ''), 5000), '’‘', '''''') as x)
  select x ~* ('\m(i''?m|i am|we''?re|we are)( already| just)? ((here|outside|downstairs)|at the (location|office|address|place|door|gate|entrance|building))( now| already| waiting)?\s*([.,!?\n]|$|(and|but|where|can|please|is|are)\M)'
            || '|\m(i|we)(''?ve| have|''?ve just| have just| just)? arrived\M|\mjust arrived\M'
            || '|\m(no ?one|nobody|noone)( is|''?s)? (here|there|around|answering|at the (location|office|address|place|door|gate|entrance|building))\M'
            || '|\m(waiting|standing) (here|outside)\M(?! (of|for the) )|\mwaiting for (you|someone|anyone) (here|outside|at the (door|gate|entrance))') from t $$;

create table app.watch_open (
  kind       text not null,
  key        text not null check (char_length(key) between 1 and 200),
  todo_id    uuid references app.todo (id) on delete set null,
  opened_at  timestamptz not null default now(),
  alerted_at timestamptz,
  alerts     integer not null default 0,
  alert_ids  uuid[] not null default '{}',
  primary key (kind, key)
);
create index watch_open_todo on app.watch_open (todo_id);
alter table app.watch_open enable row level security;
revoke all on app.watch_open from public, anon, authenticated, service_role;
grant select on app.watch_open to service_role;

-- p_rows, an array of: key (this one thing), code (its rule in app.alert_rule), title, detail, url, role (who does the To do),
-- priority (1), every (minutes between two alerts, none: said once), max (alerts in all, 12), quiet (true: no alert now, the
-- To do stands). Answers {opened: [keys], alerted: [keys], closed: n}. A To do a person closed means somebody took it: it is
-- not opened again and nothing more is said while the thing lasts.
create function app.watch_sync(p_kind text, p_rows jsonb, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare
  x jsonb; w app.watch_open; r app.alert_rule; v_todo uuid; v_n integer; v_closed integer := 0;
  v_opened jsonb := '[]'; v_alerted jsonb := '[]'; v_url text; c record;
begin
  perform pg_advisory_xact_lock(hashtext('watch:' || p_kind));
  -- gone: the To do closes by itself
  for w in delete from app.watch_open o where o.kind = p_kind
             and not exists (select 1 from jsonb_array_elements(coalesce(p_rows, '[]')) e where e ->> 'key' = o.key) returning * loop
    update app.todo set done_at = p_now where id = w.todo_id and done_at is null;
    get diagnostics v_n = row_count; v_closed := v_closed + v_n;
    update app.alert set read_at = p_now where id = any (w.alert_ids) and read_at is null;
  end loop;
  for x in select e from jsonb_array_elements(coalesce(p_rows, '[]')) e loop
    v_url := case when x ->> 'url' ~ '^/[^/\\]' then left(x ->> 'url', 300) else '/staff' end;
    select * into w from app.watch_open where kind = p_kind and key = x ->> 'key';
    if not found then
      insert into app.todo (title, priority, source, due) values (left(x ->> 'title', 300), coalesce((x ->> 'priority')::integer, 1), 'watch:' || p_kind || ':' || (x ->> 'key'), null) returning id into v_todo;
      -- a business whose To dos have an owner role, a link and words gets them filled
      for c in select attname from pg_attribute where attrelid = 'app.todo'::regclass and not attisdropped and attname in ('role', 'url', 'detail', 'kind') loop
        execute format('update app.todo set %I = coalesce($2, %1$I) where id = $1', c.attname) using v_todo,
          case c.attname when 'role' then x ->> 'role' when 'url' then v_url when 'detail' then left(x ->> 'detail', 1000) else p_kind end;
      end loop;
      insert into app.watch_open (key, kind, todo_id, opened_at) values (x ->> 'key', p_kind, v_todo, p_now) returning * into w;
      v_opened := v_opened || to_jsonb(w.key);
    elsif w.todo_id is null or exists (select 1 from app.todo t where t.id = w.todo_id and t.done_at is not null) then
      continue;   -- somebody took it
    else
      update app.todo set title = left(x ->> 'title', 300) where id = w.todo_id and title is distinct from left(x ->> 'title', 300);
      if x ->> 'detail' is not null and exists (select 1 from pg_attribute where attrelid = 'app.todo'::regclass and attname = 'detail' and not attisdropped) then
        execute 'update app.todo set detail = $2 where id = $1 and detail is distinct from $2' using w.todo_id, left(x ->> 'detail', 1000);
      end if;
    end if;
    continue when coalesce((x ->> 'quiet')::boolean, false) or w.alerts >= coalesce((x ->> 'max')::integer, 12)
      or exists (select 1 from app.todo t where t.id = w.todo_id and t.snoozed_until > p_now)
      or (w.alerted_at is not null and (x ->> 'every' is null or w.alerted_at > p_now - make_interval(mins => (x ->> 'every')::integer)));
    select * into r from app.alert_rule where rule = x ->> 'code' and enabled;
    continue when r.rule is null;
    -- the one before is read, so a person sees one line and not twelve
    update app.alert set read_at = p_now where id = any (w.alert_ids) and read_at is null;
    with a as (
      insert into app.alert (staff_id, code, tier, title, body, url, grp)
        select s.id, r.rule, r.tier, left(x ->> 'title', 200), left(x ->> 'detail', 400), v_url, r.grp
          from app.staff s where s.active and s.email not like '%agents.invalid' and (s.role = any (r.who) or (s.owner and 'admin' = any (r.who))) returning id)
    update app.watch_open set alerted_at = p_now, alerts = alerts + 1, alert_ids = coalesce((select array_agg(id) from a), '{}') where kind = p_kind and key = w.key;
    perform app.live_bump(array['alerts', 'todos', r.topic]);
    v_alerted := v_alerted || to_jsonb(w.key);
  end loop;
  return jsonb_build_object('opened', v_opened, 'alerted', v_alerted, 'closed', v_closed);
end $$;

revoke all on function app.damage_words(text, text), app.says_here(text), app.watch_sync(text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function app.damage_words(text, text), app.says_here(text), app.watch_sync(text, jsonb, timestamptz) to service_role;

-- ================================================================ from the kit: hold-renew.sql.tmpl (0.80.0)
-- A deposit hold taken again before the bank lets it go (kit 0.80.0, REQ-112; reference platform REQ-0726). After payments.sql.tmpl.
-- The site places the new hold first (kit payments renewHold), then calls this: the ledger lets the old one go and records the new one
-- in one step, so a rental is never without a hold and never has two in the books. Only then is the old one cancelled at the
-- processor. p_old: the old hold's processor id. p: as app.payment_record.
create function app.hold_renewed(p_old text, p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_old app.payment; v_id uuid; v_new app.payment;
begin
  select * into v_old from app.payment where intent_id = p_old and kind = 'hold' for update;
  if not found then raise exception 'There is no hold with that processor id.' using errcode = 'P0002'; end if;
  if v_old.reference <> p ->> 'reference' or p ->> 'kind' <> 'hold' or p #>> '{intent,id}' = p_old then raise exception 'The new hold must be for the same reference.' using errcode = '22023'; end if;
  if v_old.status = 'released' then   -- the same answer when asked twice
    select * into v_new from app.payment where intent_id = p #>> '{intent,id}' and status = 'authorized';
    if found then return v_new.id; end if;
  end if;
  if v_old.status <> 'authorized' then raise exception 'This hold is not in place any more.' using errcode = '22023'; end if;
  update app.payment set status = 'released', capture_before = null, updated_at = now(), note = left(concat_ws(' ', note, 'Replaced by a new hold.'), 300) where id = v_old.id;
  v_id := app.payment_record(p);
  if (select status from app.payment where id = v_id) <> 'authorized' then raise exception 'The new hold is not in place.' using errcode = '22023'; end if;
  return v_id;
end $$;
revoke all on function app.hold_renewed(text, jsonb) from public, anon, authenticated;
grant execute on function app.hold_renewed(text, jsonb) to service_role;

-- ================================================================ settings and alerts
insert into app.setting (key, value, label, grp, is_public) values
  ('deposit_hold_tries', '5', 'Deposit holds: times a refused hold is tried by itself. Two of them are kept for the last hour before an hourly start (every 30 minutes); the others are 3 hours apart. After that the renter and our team finish it', 'payments', false),
  ('deposit_words', '"stain(s|ed)?|missing (part|piece|cable|charger|key|accessor(y|ies))s?|(part|piece|cable|charger|key)s? (is|are|went) (missing|lost|gone)|lost the (key|charger|cable|part)s?|not working"', 'Deposits: words that keep a hold until a person reads the message, next to the usual damage words. Put | between them', 'rentals', false),
  ('id_fixes', '[{"code":"blurry","label":"Blurry or too dark","say":"The photo of your ID is blurry or too dark to read. Lay it flat in good light and take the photo again. We kept your selfie."},
    {"code":"cut_off","label":"A corner is cut off","say":"Part of your ID is outside the photo. Take it again with all four corners in the picture. We kept your selfie."},
    {"code":"selfie_unclear","label":"The selfie is not clear","say":"We cannot see your face or your ID well in the selfie. Take a new selfie in good light. We kept the photo of your ID."},
    {"code":"selfie_no_id","label":"The selfie does not show the ID","say":"The selfie must show you holding the same ID. Take a new selfie with the ID next to your face. We kept the photo of your ID."},
    {"code":"expired","label":"The ID has expired","say":"This ID has expired. Send one that is valid until your rental ends."},
    {"code":"name","label":"The name is not the renter''s","say":"The name on this ID is not the name on your account. Send your own ID, or write to us if your name has changed."},
    {"code":"not_id","label":"Not a photo ID","say":"This is not a government photo ID. Send your driver''s licence, passport or photo card."}]',
    'ID checks: the exact fix a renter is asked for, by reason', 'approval', false)
on conflict (key) do nothing;
insert into app.alert_rule (rule, label, grp, who, tier, topic, enabled, fixed, hint) values
  ('rental_not_ready', 'A rental starts soon and is not ready', 'requests', '{admin,support,trust_safety}', 'urgent', 'requests', true, false, 'The terms, the payment, the ID or the deposit is still open less than a day before the pickup.'),
  ('rental_waiting', 'Somebody waits at a pickup or a return', 'requests', '{admin,support,trust_safety}', 'urgent', 'requests', true, false, 'A renter or a lister wrote that they are there, or called twice, and nobody has answered.'),
  ('rental_records_missing', 'A pickup or return check is missing', 'requests', '{admin,trust_safety}', 'normal', 'requests', true, false, 'The lister was asked twice and has not done it. Without the check a damage claim is hard to decide.'),
  ('deposit_words_read', 'A deposit waits for a person to read a message', 'money', '{admin,finance}', 'normal', 'payments', true, false, 'Somebody wrote about damage, or cash was not confirmed. Read it, then keep the hold for a claim or let it go.')
on conflict (rule) do nothing;

-- A number a person typed in the settings, always inside its limits: a wrong one never stops the deposits.
create function app.setting_num(p_key text, p_default numeric, p_lo numeric, p_hi numeric) returns numeric
language sql stable security definer set search_path = app, pg_temp as $$
  select least(greatest(coalesce((select case when s.value #>> '{}' ~ '^\s*-?[0-9]{1,9}(\.[0-9]{1,6})?\s*$' then (s.value #>> '{}')::numeric end from app.setting s where s.key = p_key), p_default), p_lo), p_hi) $$;
create or replace function app.deposit_hold_cents(p_cents integer, p_funding text) returns integer
language sql stable security definer set search_path = app, pg_temp as $$
  select case when lower(coalesce(p_funding, 'credit')) in ('debit', 'prepaid') then round(p_cents * app.setting_num('deposit_debit_percent', 200, 100, 500) / 100.0)::integer else p_cents end $$;

-- The words join a regular expression that every deposit is read with, so a typing mistake is refused when it is saved.
create function app.deposit_words_ok(p_words text) returns boolean language plpgsql immutable set search_path = app, pg_temp as $$
begin
  return coalesce(p_words, '') = '' or (length(p_words) <= 1000 and not ('' ~* ('^(' || p_words || ')$')) and app.damage_words('nothing to see', p_words) is null);
exception when invalid_regular_expression then return false;
end $$;
create function app.deposit_words_check() returns trigger language plpgsql set search_path = app, pg_temp as $$
begin
  if not app.deposit_words_ok(new.value #>> '{}') then raise exception 'Those damage words cannot be read. Put | between the words, with none at the start or the end, and close every bracket.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger setting_deposit_words before insert or update of value on app.setting for each row when (new.key = 'deposit_words') execute function app.deposit_words_check();

-- ================================================================ the deposit hold
alter table app.rent_request
  add column deposit_tries integer not null default 0 check (deposit_tries >= 0),
  add column deposit_told_at timestamptz,
  add column deposit_card_at timestamptz,
  add column deposit_agreed_cents integer check (deposit_agreed_cents >= 0),
  add column deposit_renew_tried_at timestamptz,
  add column deposit_renew_tries integer not null default 0 check (deposit_renew_tries >= 0),
  add column deposit_was_doubled boolean;
comment on column app.rent_request.deposit_agreed_cents is 'The deposit the renter agreed to, kept when staff lower it.';
comment on column app.rent_request.deposit_was_doubled is 'While a changed deposit waits for its new hold: whether the hold in place is the doubled one of a debit card.';
create index chat_conversation_email on app.chat_conversation (lower(email));
alter table app.payment_request drop constraint payment_request_plan_check;
alter table app.payment_request add constraint payment_request_plan_check check (plan = any (array['full', 'monthly', 'pickup', 'invoice', 'deposit']));

-- when the item is handed over: the hour of an hourly rental, else the morning of the first day
create function app.rental_starts(q app.rent_request) returns timestamptz
language sql stable set search_path = app, pg_temp as $$ select coalesce(q.start_at, (q.start_date + time '09:00') at time zone 'America/Toronto') $$;
-- from when the job places the hold
create function app.hold_opens(q app.rent_request) returns timestamptz
language sql stable security definer set search_path = app, pg_temp as $$
  select case when q.start_at is not null then q.start_at - interval '12 hours'
    else (q.start_date + make_interval(hours => app.setting_num('deposit_hold_hour', 7, 0, 23)::integer)) at time zone 'America/Toronto' end $$;
-- the deposit before it was doubled for a debit card
create function app.deposit_base(q app.rent_request) returns integer
language sql stable security definer set search_path = app, pg_temp as $$
  select case when q.deposit_doubled then round(q.deposit_cents * 100.0 / app.setting_num('deposit_debit_percent', 200, 100, 500))::integer else q.deposit_cents end $$;

-- The holds that are due, one rule for the job and for the renter's own button. With a rental the renter asks, so the wait
-- between two tries and the number of tries do not count. try goes into the key at the card processor: a run that stopped
-- half way asks with the same key and holds nothing twice.
create function app.hold_due(p_request uuid default null) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'party_id', q.renter_id, 'amount_cents', app.deposit_hold_cents(app.deposit_base(q), c.card_funding), 'currency', lower(q.currency),
      'try', greatest(coalesce(extract(epoch from q.deposit_tried_at)::bigint, 0), coalesce(extract(epoch from q.deposit_card_at)::bigint, 0)), 'customer_id', c.customer_id, 'method_id', c.method_id)), '[]'::jsonb)
  from app.rent_request q
  join app.payment_customer c on c.party_id = q.renter_id
  left join app.payment y on y.id = q.deposit_payment_id
  cross join lateral (select app.hold_opens(q) as opens, q.start_at is not null and q.start_at <= now() + interval '1 hour' as near, app.setting_num('deposit_hold_tries', 5, 1, 20)::integer as tries,
    y.id is not null and y.status in ('canceled', 'failed', 'released') as lapsed) w
  where q.status in ('confirmed', 'active') and q.deposit_cents > 0 and q.deposit_released_at is null and c.method_id is not null and (p_request is null or q.id = p_request)
    and (y.id is null or w.lapsed)
    and not exists (select from app.payment h where h.reference = q.number and h.kind = 'hold' and h.status = 'authorized')
    and (p_request is not null or (
      case when w.lapsed then y.updated_at >= '2026-12-24' and coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto') > now()
        -- one that was paid late gets it while the item is out
        when q.start_at is null then q.start_date >= '2026-12-24' and app.toronto_today() between q.start_date and q.end_date and now() >= w.opens
        else now() >= w.opens and q.start_at > now() - interval '1 hour' end
      -- one that was made and could not be read or written down waits a quarter of an hour
      and ((q.deposit_error is null and (q.deposit_tried_at is null or w.lapsed or q.deposit_card_at > q.deposit_tried_at or q.deposit_tried_at <= now() - interval '15 minutes'))
        or (w.near and q.deposit_tries < w.tries and q.deposit_tried_at <= now() - interval '30 minutes')
        or (not w.near and q.deposit_tries < greatest(w.tries - 2, 1) and q.deposit_tried_at <= now() - interval '3 hours')))) $$;

-- Where the deposit of a rental is, for its renter and for staff. state: later (its time has not come), soon (the job places
-- it in minutes), needed (somebody has to act), done.
create function app.hold_state(p_request uuid) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('amount_cents', case when y.status in ('authorized', 'succeeded') then y.amount_cents else app.deposit_hold_cents(app.deposit_base(q), c.card_funding) end, 'refused', q.deposit_error is not null and coalesce(y.status, '') not in ('authorized', 'succeeded'),
    'has_card', c.method_id is not null, 'card_last4', c.card_last4, 'by_hand', q.payment_mode is not distinct from 'manual' and c.method_id is null, 'tries', q.deposit_tries,
    'state', case when y.status in ('authorized', 'succeeded') or q.deposit_released_at is not null then 'done'
      when q.deposit_error is not null then 'needed'
      when now() < app.hold_opens(q) then 'later'
      when c.method_id is null or now() > greatest(app.hold_opens(q), q.paid_at, q.deposit_card_at) + interval '1 hour' then 'needed' else 'soon' end)
  from app.rent_request q left join app.payment_customer c on c.party_id = q.renter_id left join app.payment y on y.id = q.deposit_payment_id
  where q.id = p_request and q.status in ('confirmed', 'active') and q.deposit_cents > 0 $$;

-- A hold that is in place joins its rental in the same step as the payment, so a run that stops half way loses nothing.
create function app.deposit_placed() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.rent_request q set deposit_payment_id = new.id, deposit_tried_at = now(), deposit_error = null, deposit_tries = 0, deposit_told_at = null, deposit_renew_tried_at = null, deposit_renew_tries = 0, deposit_was_doubled = null, deposit_released_at = null,
      deposit_doubled = case when new.amount_cents > q.deposit_cents then true when new.amount_cents < q.deposit_cents then false else q.deposit_doubled end, deposit_cents = new.amount_cents::integer
    where q.number = new.reference and q.deposit_payment_id is distinct from new.id and q.deposit_cents > 0;
  update app.todo t set done_at = now() from app.rent_request q where q.number = new.reference and t.subject in ('deposit:' || q.id, 'rehold:' || q.id) and t.done_at is null;
  return null;
end $$;
create trigger payment_deposit_placed after insert or update of status on app.payment for each row when (new.kind = 'hold' and new.status = 'authorized') execute function app.deposit_placed();

-- The answer to a hold that was asked for. A processor that did not answer is not a refusal (outage). A refusal is never written
-- over a hold that is in place. The renter hears of the first refusal only.
create or replace function app.api_deposit_result(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; a app.account; l app.listing; v_first boolean;
begin
  if coalesce((p ->> 'released')::boolean, false) then
    update app.rent_request set deposit_released_at = now() where id = app.uuid_of(p, 'id') and deposit_released_at is null returning * into v;
    if v.id is null then return jsonb_build_object('ok', true); end if;
    select * into a from app.account where id = v.renter_id; select * into l from app.listing where id = v.listing_id;
    return jsonb_build_object('notice', jsonb_build_object('code', 'renter_deposit_released', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'number', v.number, 'id', v.id, 'deposit_cents', v.deposit_cents, 'currency', v.currency)));
  end if;
  select * into v from app.rent_request where id = app.uuid_of(p, 'id') for update;
  if v.id is null then return jsonb_build_object('ok', false); end if;
  if app.uuid_of(p, 'payment_id') is not null then
    return jsonb_build_object('ok', v.deposit_payment_id is not distinct from app.uuid_of(p, 'payment_id'));
  end if;
  if exists (select from app.payment y where y.reference = v.number and y.kind = 'hold' and y.status = 'authorized') then return jsonb_build_object('ok', true); end if;
  if coalesce((p ->> 'outage')::boolean, false) then
    -- fresh: the hold was made and could not be read, so it was let go. The next try needs a new key
    if coalesce((p ->> 'fresh')::boolean, false) then update app.rent_request set deposit_tried_at = now() where id = v.id; end if;
    return jsonb_build_object('ok', false, 'outage', true);
  end if;
  v_first := v.deposit_told_at is null;
  update app.rent_request set deposit_tried_at = now(), deposit_error = coalesce(nullif(left(p ->> 'error', 300), ''), 'declined'), deposit_tries = deposit_tries + 1, deposit_told_at = coalesce(deposit_told_at, now()) where id = v.id returning * into v;
  insert into app.todo (title, priority, source, kind, role, url, subject, detail) values ('The deposit hold for ' || v.number || ' did not go through', 1, 'payment', 'deposit_failed', 'trust_safety', '/staff/requests/' || v.id, 'deposit:' || v.id,
      'It is tried again by itself, and the renter can use another card on their rental page. Message the renter if it is still open close to the pickup.')
    on conflict (subject) where done_at is null do nothing;
  perform app.live_bump(array['money', 'requests']);
  -- the renter who pressed the button reads the answer on the page
  if not v_first or coalesce((p ->> 'by_renter')::boolean, false) then return jsonb_build_object('ok', false); end if;
  select * into a from app.account where id = v.renter_id; select * into l from app.listing where id = v.listing_id;
  return jsonb_build_object('ok', false, 'notice', jsonb_build_object('code', 'renter_deposit_declined', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'number', v.number, 'id', v.id, 'deposit_cents', v.deposit_cents, 'currency', v.currency)));
end $$;

-- The renter places the hold: with the card on file (same), or with another card, which is saved first on the card page.
create function app.api_hold_begin(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; r app.account; h jsonb; v_id uuid;
begin
  select * into v from app.rent_request where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') for update;
  if v.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  h := app.hold_state(v.id);
  if h is null or h ->> 'state' in ('done', 'soon') then return jsonb_build_object('nothing', true); end if;
  if not app.rate_check('hold:' || v.id, 8, '1 hour') then raise exception 'That is a lot of tries. Wait an hour, or write to us and we help you.' using errcode = 'P0001'; end if;
  if p ->> 'how' = 'same' then
    if h ->> 'state' = 'later' then return jsonb_build_object('nothing', true); end if;
    if not (h ->> 'has_card')::boolean then raise exception 'We have no card of yours. Use another card.' using errcode = 'P0001'; end if;
    return coalesce(app.hold_due(v.id) -> 0, jsonb_build_object('nothing', true));
  end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  update app.payment_request set status = 'canceled' where reference = v.number and plan = 'deposit' and status = 'open';
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at, plan)
    values (p ->> 'token_sha256', v.number, v.renter_id, 'setup', 0, 'Card for the deposit', now() + interval '2 hours', 'deposit') returning id into v_id;
  select * into r from app.account where id = v.renter_id;
  return jsonb_build_object('payreq_id', v_id, 'reference', v.number, 'party', jsonb_build_object('id', r.id, 'email', r.email, 'name', r.name), 'customer_id', (select customer_id from app.payment_customer where party_id = r.id));
end $$;
-- another card was saved for the deposit: the hold is asked at once, and the count starts again
create function app.deposit_card_saved() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.rent_request set deposit_card_at = now(), deposit_tries = 0, deposit_error = null where number = new.reference and status in ('confirmed', 'active');
  return null;
end $$;
create trigger payment_request_deposit_card after update of status on app.payment_request for each row when (new.plan = 'deposit' and new.status = 'paid' and old.status is distinct from 'paid') execute function app.deposit_card_saved();
create function app.api_hold_card_saved(p jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select case when app.hold_state(q.id) ->> 'state' in ('soon', 'needed') then app.hold_due(q.id) -> 0 end
    from app.payment_request f join app.rent_request q on q.number = f.reference where f.token_sha256 = p ->> 'token_sha256' and f.plan = 'deposit' and f.status = 'paid'), jsonb_build_object('nothing', true)) $$;

-- Holds to take again: before the bank lets one go, or because the deposit was changed. The new hold comes first. One the bank
-- let go while the rental is booked or out is over: hold_due asks for a new one like the first.
create function app.api_holds_renew(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  -- let go at the card processor too, in case it still stands there
  insert into app.hold_drop (ref) select y.intent_id from app.rent_request q join app.payment y on y.id = q.deposit_payment_id
    where y.kind = 'hold' and y.status = 'authorized' and y.capture_before < now() and y.intent_id is not null and q.status in ('confirmed', 'active') and q.deposit_released_at is null on conflict do nothing;
  update app.payment y set status = 'canceled', updated_at = now() from app.rent_request q
    where y.kind = 'hold' and y.status = 'authorized' and y.capture_before < now() and q.deposit_payment_id = y.id and q.status in ('confirmed', 'active') and q.deposit_released_at is null;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'party_id', q.renter_id, 'intent_id', y.intent_id, 'currency', lower(q.currency), 'customer_id', c.customer_id, 'method_id', c.method_id, 'changed', w.changed,
      'amount_cents', w.cents, 'key', 'renew:' || y.id || ':' || coalesce(extract(epoch from q.deposit_renew_tried_at)::bigint, 0) || ':' || w.cents)), '[]'::jsonb)
  from app.rent_request q join app.payment y on y.id = q.deposit_payment_id join app.payment_customer c on c.party_id = q.renter_id
  cross join lateral (select q.status in ('confirmed', 'active') and q.deposit_cents <> y.amount_cents as changed) x
  cross join lateral (select x.changed, case when x.changed then app.deposit_hold_cents(q.deposit_cents, c.card_funding) else y.amount_cents::integer end as cents) w
  where y.kind = 'hold' and y.status = 'authorized' and y.intent_id is not null and q.deposit_released_at is null and q.status in ('confirmed', 'active', 'returned', 'closed') and c.method_id is not null
    and q.end_date > app.toronto_today() - 60 and (w.changed or y.capture_before between now() - interval '1 day' and now() + interval '1 day')
    and q.deposit_renew_tries < app.setting_num('deposit_hold_tries', 5, 1, 20) and (q.deposit_renew_tried_at is null or q.deposit_renew_tried_at <= now() - interval '6 hours'));
end $$;
create function app.api_hold_renewed(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; y app.payment; v_changed boolean := coalesce((p ->> 'changed')::boolean, false);
begin
  select * into v from app.rent_request where id = app.uuid_of(p, 'id') for update;
  select * into y from app.payment where id = v.deposit_payment_id;
  -- the trigger on the payment already joined the new hold
  if v.id is null or coalesce((p ->> 'ok')::boolean, false) then return jsonb_build_object('ok', true); end if;
  if coalesce((p ->> 'outage')::boolean, false) then
    if coalesce((p ->> 'fresh')::boolean, false) then update app.rent_request set deposit_renew_tried_at = now() where id = v.id; end if;
    return jsonb_build_object('ok', false, 'outage', true);
  end if;
  if y.status is distinct from 'authorized' then return jsonb_build_object('ok', false); end if;
  -- the deposit was changed again while the card was asked: that amount is asked next
  if v_changed and app.deposit_hold_cents(v.deposit_cents, (select card_funding from app.payment_customer where party_id = v.renter_id)) is distinct from (p ->> 'amount_cents')::integer then return jsonb_build_object('ok', false); end if;
  -- a changed deposit goes back to the hold in place, and that one keeps all its tries
  update app.rent_request set deposit_renew_tried_at = now(), deposit_renew_tries = case when v_changed then 0 else deposit_renew_tries + 1 end,
      deposit_cents = case when v_changed then y.amount_cents::integer else deposit_cents end, deposit_doubled = case when v_changed then coalesce(deposit_was_doubled, deposit_doubled) else deposit_doubled end,
      deposit_was_doubled = case when v_changed then null else deposit_was_doubled end where id = v.id;
  -- said once: a To do that Finance closed does not come back with the next try
  if not v_changed and v.deposit_renew_tries > 0 then return jsonb_build_object('ok', false); end if;
  insert into app.todo (title, priority, source, kind, role, url, subject, detail)
    values (case when v_changed then 'The changed deposit on ' || v.number || ' could not be held' else 'The deposit hold on ' || v.number || ' could not be renewed' end, 1, 'payment', 'deposit_failed', 'finance', '/staff/requests/' || v.id, 'rehold:' || v.id,
      case when v_changed then 'The card refused the new hold. The old one is still there, and the deposit is back at its amount. Agree with the renter what happens next.'
        else 'The card refused a new hold. The old one ends ' || coalesce(to_char(y.capture_before at time zone 'America/Toronto', 'FMMonth FMDD'), 'soon') || '. It is tried again every 6 hours until then.' end)
    on conflict (subject) where done_at is null do nothing;
  perform app.live_bump(array['money', 'requests']);
  return jsonb_build_object('ok', false);
end $$;
-- Finance or an Admin lowers the deposit of a booked rental: never above what the renter agreed to
create function app.d_deposit_change(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; v_cents integer; v_agreed integer; v_why text := nullif(btrim(p ->> 'reason'), '');
begin
  perform app.need_role('admin', 'finance');
  select * into v from app.rent_request where id = app.uuid_of(p, 'id') for update;
  if v.id is null or v.status not in ('confirmed', 'active') or v.deposit_released_at is not null then raise exception 'The deposit can be changed only while the rental is booked or out.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'amount', '') !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' or (p ->> 'amount')::numeric <= 0 then raise exception 'Enter the new deposit.' using errcode = 'P0001'; end if;
  v_cents := round((p ->> 'amount')::numeric * 100)::integer; v_agreed := coalesce(v.deposit_agreed_cents, app.deposit_base(v));
  if v_cents > v_agreed then raise exception 'The renter agreed to a deposit of %. A higher one needs a new rental.', to_char(v_agreed / 100.0, 'FM999,990.00') using errcode = 'P0001'; end if;
  if v_cents = app.deposit_base(v) then raise exception 'That is the deposit already.' using errcode = 'P0001'; end if;
  if length(coalesce(v_why, '')) < 5 then raise exception 'Write why the deposit changes.' using errcode = 'P0001'; end if;
  update app.rent_request set deposit_agreed_cents = v_agreed, deposit_cents = v_cents, deposit_doubled = false, deposit_was_doubled = coalesce(v.deposit_was_doubled, v.deposit_doubled),
      -- asked at once, with a key the card processor has not seen
      deposit_renew_tried_at = now() - interval '6 hours', deposit_renew_tries = 0 where id = v.id;
  perform app.act('request', left('Deposit of ' || v.number || ' changed to ' || to_char(v_cents / 100.0, 'FM999,990.00') || ': ' || v_why, 300), '/staff/requests/' || v.id, 'changed', 'rent_request', v.id::text);
  perform app.live_bump(array['money', 'requests']);
  return jsonb_build_object('id', v.id);
end $$;

-- a hold the card processor did not let go when it was asked (no answer): asked again until it does
create table app.hold_drop (
  ref text primary key check (length(ref) between 3 and 200),
  at  timestamptz not null default now()
);
alter table app.hold_drop enable row level security;
revoke all on app.hold_drop from public, anon, authenticated;
-- ref with done: it is gone; ref alone: ask again later. Answers what is still to let go; a hold lapses by itself within a month.
create function app.api_hold_drops(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce((p ->> 'done')::boolean, false) then delete from app.hold_drop where ref = p ->> 'ref';
  elsif p ->> 'ref' is not null then insert into app.hold_drop (ref) values (p ->> 'ref') on conflict do nothing; end if;
  delete from app.hold_drop where at < now() - interval '31 days';
  return (select coalesce(jsonb_agg(d.ref order by d.at), '[]'::jsonb) from app.hold_drop d);
end $$;

-- ================================================================ what a deposit waits for
create table app.deposit_word_check (
  request_id uuid not null references app.rent_request (id) on delete cascade,
  source     text not null check (length(source) between 3 and 80),
  note       text not null check (length(note) between 5 and 500),
  checked_by uuid references app.staff (id) on delete set null,
  at         timestamptz not null default now(),
  primary key (request_id, source)
);
create index deposit_word_check_by on app.deposit_word_check (checked_by);
alter table app.deposit_word_check enable row level security;
revoke all on app.deposit_word_check from public, anon, authenticated;

create function app.is_robot(p_staff uuid) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$ select exists (select from app.staff s where s.id = p_staff and s.email like '%agents.invalid') $$;

-- Everything the two sides and our team said about a rental outside its own thread: the chat (by email) and the texts (by
-- phone). sure: it was said in this rental's thread or names its number. What a lister says counts only when it names the rental or it is the lister's one rental that is out: a lister has many.
create function app.rental_talk(p_request uuid, p_from timestamptz, p_to timestamptz) returns table (source text, at timestamptz, side text, ours boolean, body text, sure boolean)
language sql stable security definer set search_path = app, pg_temp as $$
  with q as (select * from app.rent_request where id = p_request),
  who as (
    select 'renter' as side, a.email, a.phone, true as whole, q.number from q join app.account a on a.id = q.renter_id
    union all select 'lister', a.email, a.phone, (select count(*) = 1 from app.rent_request o where o.lister_id = q.lister_id and (o.id = q.id or (o.status in ('confirmed', 'active', 'returned') and o.start_date <= app.toronto_today() + 1))), q.number
      from q join app.account a on a.id = q.lister_id)
  select 'thread:' || m.id, m.at, case m.from_role when 'staff' then 'renter' else m.from_role end, m.from_role = 'staff', m.body, true
    from app.rent_request_message m where m.request_id = p_request and m.at between p_from and p_to and (m.from_role in ('renter', 'lister') or (m.from_role = 'staff' and not app.is_robot(m.author)))
  union all select 'chat:' || m.id, m.at, w.side, m.sender = 'staff', m.body, position(w.number in m.body) > 0
    from who w join app.chat_conversation c on lower(c.email) = w.email join app.chat_message m on m.conversation_id = c.id
    where m.at between p_from and p_to and (m.sender = 'visitor' or (m.sender = 'staff' and not app.is_robot(m.staff_id))) and (w.whole or position(w.number in m.body) > 0)
  union all select 'text:' || m.id, m.at, w.side, m.direction = 'out', m.body, position(w.number in m.body) > 0
    from who w join app.phone_thread t on t.phone = w.phone join app.phone_message m on m.thread_id = t.id
    where m.at between p_from and p_to and (m.direction = 'in' or (m.sent_by is not null and not app.is_robot(m.sent_by))) and (w.whole or position(w.number in m.body) > 0) $$;

-- Everything that keeps a hold where it is, most important first. A row with a source can be cleared by a person who read
-- it ("Not damage to charge"); the others are sorted out where they are. What was said before a claim was decided is settled.
create function app.deposit_blockers(p_request uuid) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  with q as (select r.*, least(r.picked_up_at, app.rental_starts(r)) as since, (r.end_date + 60)::timestamp at time zone 'America/Toronto' as until,
      (select max(c.decided_at) from app.claim c where c.request_id = r.id and c.status in ('charged', 'declined', 'withdrawn')) as settled,
      (select case when app.deposit_words_ok(s.value #>> '{}') then nullif(s.value #>> '{}', '') end from app.setting s where s.key = 'deposit_words') as more
    from app.rent_request r where r.id = p_request),
  b as (
    select 1 as o, 'claim' as kind, 'A claim on this rental is still open' as label, left(c.description, 200) as text, c.created_at as at, null::text as source from q join app.claim c on c.request_id = q.id where c.status in ('open', 'approved')
    union all select 2, 'owed', case when count(*) = 1 then 'A monthly payment is not paid' else count(*) || ' monthly payments are not paid' end, null, min(i.due_on)::timestamp at time zone 'America/Toronto', null
      from q join app.instalment i on i.rent_request_id = q.id where i.status in ('due', 'failed') and i.due_on <= app.toronto_today() having count(*) > 0
    union all select 3, 'cash', 'The lister has not confirmed the cash of the pickup', null, q.picked_up_at, 'cash' from q where q.payment_plan = 'pickup' and q.cash_received_at is null and q.picked_up_at is not null and q.status <> 'cancelled'
    union all select 4, 'check', 'The ' || h.by_role || '''s return check says something is wrong', left(x.what, 200), h.completed_at, 'check:' || h.id
      from q join app.handover h on h.request_id = q.id and h.stage = 'return' and h.completed_at is not null
      cross join lateral (select string_agg((i.v ->> 'label') || coalesce(': ' || nullif(btrim(h.results -> (i.n - 1)::text ->> 'note'), ''), ''), '; ' order by i.n) as what from jsonb_array_elements(h.items) with ordinality i(v, n)
        where h.results -> (i.n - 1)::text ->> 'ok' = 'false'
          -- it was already so at the pickup
          and coalesce((select k.results -> (i.n - 1)::text ->> 'ok' from app.handover k where k.request_id = q.id and k.stage = 'pickup' and k.completed_at is not null order by (k.by_role = h.by_role) desc limit 1), 'true') <> 'false') x
      where x.what is not null and (q.settled is null or h.completed_at > q.settled)
    union all select 5, 'message', case when t.ours then 'We wrote about damage' when t.side = 'lister' then 'The lister wrote about damage' else 'The renter wrote about damage' end, w.words, t.at, t.source
      from q cross join lateral app.rental_talk(q.id, greatest(q.since, q.settled), q.until) t cross join lateral (select app.damage_words(t.body, q.more) as words) w where q.picked_up_at is not null and w.words is not null)
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('kind', b.kind, 'label', b.label, 'text', b.text, 'at', b.at, 'source', b.source)) order by b.o, b.at), '[]'::jsonb)
  from b where b.source is null or not exists (select from app.deposit_word_check c where c.request_id = p_request and c.source = b.source) $$;
create function app.blocker_words(p jsonb) returns text language sql immutable set search_path = app, pg_temp as $$
  select string_agg(distinct lower(left(e ->> 'label', 1)) || substr(e ->> 'label', 2), ', ') from jsonb_array_elements(p) e $$;

-- "Not damage to charge": a person read it, with the reason
create function app.d_deposit_clear(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; v_why text := nullif(btrim(p ->> 'reason'), '');
begin
  perform app.need_role('admin', 'finance', 'trust_safety');
  select * into v from app.rent_request where id = app.uuid_of(p, 'id');
  if not exists (select from jsonb_array_elements(app.deposit_blockers(v.id)) e where e ->> 'source' = p ->> 'source') then raise exception 'That was already read, or it is gone.' using errcode = 'P0001'; end if;
  if length(coalesce(v_why, '')) < 5 then raise exception 'Write why this is not damage to charge.' using errcode = 'P0001'; end if;
  insert into app.deposit_word_check (request_id, source, note, checked_by) values (v.id, p ->> 'source', left(v_why, 500), app.me()) on conflict do nothing;
  perform app.act('request', left('Not damage to charge on ' || v.number || ': ' || v_why, 300), '/staff/requests/' || v.id, 'checked', 'rent_request', v.id::text);
  perform app.live_bump(array['money', 'requests']);
  return jsonb_build_object('id', v.id);
end $$;
select pg_temp.patch_fn('app.d_deposit_release(jsonb)'::regprocedure, 'declare v app.rent_request; y app.payment;', $n$declare v app.rent_request; y app.payment; b jsonb; v_why text := nullif(btrim(p ->> 'reason'), '');$n$);
select pg_temp.patch_fn('app.d_deposit_release(jsonb)'::regprocedure, $o$  return jsonb_build_object('id', v.id, 'intent_id'$o$, $n$  b := app.deposit_blockers(v.id);
  if b <> '[]'::jsonb then
    if not (app.role_in('admin') and length(coalesce(v_why, '')) >= 10) then
      raise exception 'This deposit waits: %. Sort that out first.%', app.blocker_words(b), case when app.role_in('admin') then ' Or write why it goes back anyway, in 10 letters or more.' else ' An Admin can release it with a written reason.' end using errcode = 'P0001';
    end if;
    perform app.act('request', left('An Admin released the deposit of ' || v.number || ' although ' || app.blocker_words(b) || ': ' || v_why, 500), '/staff/requests/' || v.id, 'released', 'rent_request', v.id::text);
  end if;
  return jsonb_build_object('id', v.id, 'intent_id'$n$);
select pg_temp.patch_fn('app.d_deposits(jsonb)'::regprocedure, $o$::integer as open_claims$o$, $n$::integer as open_claims,
      case when y.status = 'authorized' then app.deposit_blockers(q.id) else '[]'::jsonb end as waits, q.deposit_tries$n$);
-- ready is what Today counts: nothing it waits for
select pg_temp.patch_fn('app.d_deposits(jsonb)'::regprocedure, $o$and y.status = 'authorized') as ready$o$, $n$and y.status = 'authorized' and app.deposit_blockers(q.id) = '[]'::jsonb) as ready$n$);
select pg_temp.patch_fn('app.d_deposits(jsonb)'::regprocedure, $o$(y.status = 'authorized' or q.deposit_error is not null)$o$, $n$(y.status = 'authorized' or (q.deposit_error is not null and q.status in ('confirmed', 'active')))$n$);
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, substr(d, position('    -- deposit holds to place now' in d), position('    -- deposit holds to give back' in d) - position('    -- deposit holds to place now' in d)),
  E'    -- deposit holds to place now\n    ''holds'', app.hold_due(null),\n') from (select pg_get_functiondef('app.api_tick_money(jsonb)'::regprocedure) as d) f;
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$        and not exists (select 1 from app.claim c where c.request_id = q.id and c.status in ('open', 'approved'))
$o$, '');
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$make_interval(days => coalesce(app.setting_int('deposit_hold_days'), 30)))));$o$, $n$make_interval(days => app.setting_num('deposit_hold_days', 30, 0, 90)::integer))
        -- nobody wrote about damage, no claim is open and nothing is owed
        and app.deposit_blockers(q.id) = '[]'::jsonb));$n$);

-- ================================================================ good to go, or not yet
create function app.id_ok_until(p_account uuid, p_until date) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select not app.setting_bool('id_check_on') or exists (select from app.id_check c where c.account_id = p_account and c.status = 'approved' and c.valid_until >= greatest(p_until, app.toronto_today())) $$;

-- The lines of GoodToGo (kit ready), for staff and for the renter, who read the same facts with their own links. open: the same
-- thing in words when it is not done. wait: nothing to do now, it is done by itself.
create function app.rental_ready(q app.rent_request, p_side text default 'staff') returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  with f as (select q.payment_mode is not distinct from 'manual' as by_hand, app.hold_state(q.id) as hold, p_side = 'staff' as staff, app.setting_bool('rental_terms_required') as terms,
      (select c.status from app.id_check c where c.account_id = q.renter_id and c.status <> 'draft' order by c.created_at desc limit 1) as id_status, app.id_ok_until(q.renter_id, q.end_date) as id_done, app.id_ok(q.renter_id) as id_now,
      (select l from app.listing l where l.id = q.listing_id) as l,
      (select count(*) from app.instalment i where i.rent_request_id = q.id and i.status in ('due', 'failed') and i.due_on <= app.toronto_today()) as owed),
  lines as (
    select 1 as o, 'sign' as key, 'Rental terms signed' as label, q.signed_at is not null as done, 'the rental terms are not signed' as open, case when q.status <> 'accepted' then case when f.staff then 'It was booked without them.' else 'Write to us and we help you sign them.' end when f.staff then 'The renter signs on the pay page.' else 'You sign and pay on one page.' end as hint,
        case when not f.staff and q.status = 'accepted' then '#pay' end as href, 'Sign and pay' as act, case when f.staff then 'the renter' end as who, f.by_hand as optional, false as wait from f where f.terms
    union all select 2, 'pay', 'Paid', q.status <> 'accepted' and f.owed = 0, case when q.status = 'accepted' then 'the rental is not paid' else 'a monthly payment is not paid' end,
        case when q.status = 'accepted' then case when f.staff then 'The renter pays on their rental page.' else 'You sign and pay on one page.' end else 'A monthly payment was refused or is due today.' end, case when not f.staff and q.status = 'accepted' then '#pay' end, 'Sign and pay', case when f.staff then 'the renter' end, false, false from f
    union all select 3, 'id', 'ID checked, valid until the end', f.id_done, case when f.id_status = 'pending' then 'the ID waits for our check' when f.id_now then 'the ID runs out before the rental ends' when f.id_status = 'rejected' then 'the ID was turned down' else 'the ID is not added' end,
        case when f.id_status = 'pending' then 'It waits for our check.' when f.id_now then 'It runs out before the rental ends. A new one is needed.' when f.id_status = 'rejected' then case when f.staff then 'We asked for the exact fix.' else 'One thing is left to fix.' end else 'It is added under My ID.' end,
        case when f.staff then case when f.id_status = 'pending' then '/staff/id-checks' end when f.id_status is distinct from 'pending' then '/account/id' end, case when f.staff then 'Check the ID' else 'Open My ID' end,
        case when f.id_status = 'pending' then case when f.staff then null else 'our team' end when f.staff then 'the renter' end, f.by_hand, false from f where app.setting_bool('id_check_on')
    union all select 4, 'deposit', 'Deposit held', f.hold ->> 'state' = 'done', 'the deposit is not held',
        case f.hold ->> 'state' when 'later' then case when q.start_at is null then 'It is placed by itself on the morning of the pickup.' else 'It is placed by itself 12 hours before the start.' end when 'soon' then 'It is being placed now.'
          else case when (f.hold ->> 'refused')::boolean then case when f.staff then 'The card refused it. The renter can use another card on their rental page.' else 'Your card refused it. Try again or use another card.' end when (f.hold ->> 'has_card')::boolean then 'It is not placed yet.' else 'There is no card on file.' end end,
        case when not f.staff and f.hold ->> 'state' = 'needed' then '#deposit' end, 'Place the deposit', case when f.staff and f.hold ->> 'state' = 'needed' then 'the renter' end, (f.hold ->> 'by_hand')::boolean, coalesce(f.hold ->> 'state' in ('later', 'soon'), false) from f where f.hold is not null
    union all select 5, 'place', case q.handoff when 'pickup' then 'Pickup address' else 'Address to bring it to' end, nullif(btrim(case q.handoff when 'pickup' then (f.l).pickup_address else q.handoff_address end), '') is not null, 'the address is missing',
        case when q.handoff = 'pickup' then 'The lister adds it to the listing.' else 'Agree on it in the messages.' end, null, null, case when f.staff then case when q.handoff = 'pickup' then 'the lister' else 'the renter' end end, true, false from f where f.staff
    union all select 6, 'cash', 'Cash at the pickup', q.cash_received_at is not null, 'the cash is not confirmed', 'The renter pays the lister in cash at the pickup.', null, null, null, true, false from f where q.payment_plan = 'pickup')
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key', key, 'label', label, 'done', coalesce(done, false), 'open', open, 'hint', hint, 'href', href, 'act', case when href is not null then act end, 'who', who, 'optional', optional, 'wait', wait)) order by o), '[]'::jsonb) from lines $$;
-- what is still missing, in words ('' when it is good to go). What is done by itself later is not missing.
create function app.rental_missing(q app.rent_request) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(string_agg(e ->> 'open', ', ' order by n), '') from jsonb_array_elements(app.rental_ready(q)) with ordinality x(e, n)
  where not (e ->> 'done')::boolean and not (e ->> 'optional')::boolean and not (e ->> 'wait')::boolean $$;
-- The same for the two sides. A lister reads whether the renter is ready and who it waits for, never which detail is open:
-- the ID, the card and the payment are the renter's own.
create function app.api_rental_ready(p jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select case when q.renter_id = app.uuid_of(p, 'account_id') then jsonb_build_object('role', 'renter', 'lines', app.rental_ready(q, 'renter'), 'hold', app.hold_state(q.id))
    else (select jsonb_build_object('role', 'lister', 'lines', jsonb_build_array(jsonb_build_object('key', 'renter', 'label', 'The renter is ready', 'done', r.team = 0 and r.renter = 0 and r.later = 0, 'optional', false,
          'hint', case when r.renter > 0 then 'The renter still has a step to finish. We remind them.' when r.team > 0 then 'Our team is finishing a check.' else 'The deposit is placed by itself before the pickup.' end,
          'who', case when r.renter > 0 then 'the renter' when r.team > 0 then 'our team' end),
        jsonb_build_object('key', 'place', 'label', 'Pickup address', 'done', q.handoff <> 'pickup' or nullif(btrim(l.pickup_address), '') is not null, 'optional', true, 'hint', 'Add it to your listing, so the renter can find you.', 'href', '/account/listings/' || l.id, 'act', 'Open the listing'))
        || case when q.payment_plan = 'pickup' then jsonb_build_array(jsonb_build_object('key', 'cash', 'label', 'Cash from the renter', 'done', q.cash_received_at is not null, 'optional', true, 'hint', 'Count it at the pickup, then confirm it on this rental.')) else '[]'::jsonb end)
      from (select count(*) filter (where e ->> 'who' = 'our team') as team, count(*) filter (where not (e ->> 'wait')::boolean and e ->> 'who' is distinct from 'our team') as renter, count(*) filter (where (e ->> 'wait')::boolean) as later
            from jsonb_array_elements(app.rental_ready(q, 'renter')) e where not (e ->> 'done')::boolean and not (e ->> 'optional')::boolean) r) end
  from app.rent_request q join app.listing l on l.id = q.listing_id
  where q.id = app.uuid_of(p, 'id') and q.status in ('accepted', 'confirmed', 'active') and app.uuid_of(p, 'account_id') in (q.renter_id, q.lister_id) $$;
select pg_temp.patch_fn('app.d_request_more(jsonb)'::regprocedure, $o$    'answers', q.checkout_answers,$o$, $n$    'ready', case when q.status in ('accepted', 'confirmed') then app.rental_ready(q) end, 'hold', app.hold_state(q.id), 'deposit_agreed_cents', coalesce(q.deposit_agreed_cents, app.deposit_base(q)),
    'hold_waits', case when exists (select from app.payment y where y.id = q.deposit_payment_id and y.status = 'authorized') then app.deposit_blockers(q.id) end,
    'answers', q.checkout_answers,$n$);
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$  if not app.id_ok(v.renter_id) then$o$, $n$  if app.id_ok(v.renter_id) and not app.id_ok_until(v.renter_id, v.end_date) and not exists (select 1 from app.id_check where account_id = v.renter_id and status = 'pending') then
    raise exception 'Your ID runs out before this rental ends. Add one that is valid until % under My ID.', to_char(v.end_date, 'FMMonth FMDD, YYYY') using errcode = 'P0001';
  end if;
  if not app.id_ok_until(v.renter_id, v.end_date) then$n$);
select pg_temp.patch_fn('app.api_cart_begin(jsonb)'::regprocedure, $o$  if coalesce(v_n, 0) = 0 then$o$, $n$  if exists (select from app.rent_request q where q.id = any (v_ids) and not app.id_ok_until(a.id, q.end_date)) then raise exception 'Your ID runs out before one of these rentals ends. Add one that is valid until then under My ID.' using errcode = 'P0001'; end if;
  if coalesce(v_n, 0) = 0 then$n$);

-- ================================================================ the ID check asks for the exact fix
alter table app.id_check
  add column code text check (code ~ '^[a-z_]{2,20}$'),
  add column reminded_at timestamptz,
  add column reminders integer not null default 0;
-- the rental an ID is needed for next, for the links in the emails
create function app.id_rental(p_account uuid) returns uuid
language sql stable security definer set search_path = app, pg_temp as $$
  select q.id from app.rent_request q where q.renter_id = p_account and q.status in ('accepted', 'confirmed', 'active') and q.end_date >= app.toronto_today() order by q.start_date, q.id limit 1 $$;
select pg_temp.patch_fn('app.d_id_decide(jsonb)'::regprocedure, $o$v_ok boolean := p ->> 'action' = 'approve'; v_until date;$o$, $n$v_ok boolean := p ->> 'action' = 'approve'; v_until date; v_code text := nullif(p ->> 'code', ''); v_say text; v_why text := nullif(btrim(p ->> 'reason'), '');$n$);
select pg_temp.patch_fn('app.d_id_decide(jsonb)'::regprocedure, $o$  if not v_ok and length(btrim(coalesce(p ->> 'reason', ''))) < 3 then$o$, $n$  if not v_ok and v_code is not null and v_code <> 'other' then
    select e ->> 'say' into v_say from jsonb_array_elements(app.setting('id_fixes')) e where e ->> 'code' = v_code;
    if v_say is null then raise exception 'Pick what is wrong with the ID.' using errcode = 'P0001'; end if;
    v_why := concat_ws(' ', v_say, v_why);
  end if;
  if not v_ok and length(coalesce(v_why, '')) < 3 then$n$);
select pg_temp.patch_fn('app.d_id_decide(jsonb)'::regprocedure, $o$else left(btrim(p ->> 'reason'), 300) end,$o$, $n$else left(v_why, 300) end, code = case when v_ok then null else coalesce(v_code, 'other') end,$n$);
select pg_temp.patch_fn('app.d_id_decide(jsonb)'::regprocedure, $o$'reason', left(btrim(coalesce(p ->> 'reason', '')), 300),$o$, $n$'reason', case when v_ok then '' else left(v_why, 300) end, 'rental_id', app.id_rental(a.id),$n$);
select pg_temp.patch_fn('app.d_id_checks(jsonb)'::regprocedure, $o$  select jsonb_build_object('retention_days',$o$, $n$  select jsonb_build_object('fixes', (select coalesce(jsonb_agg(jsonb_build_object('code', e ->> 'code', 'label', e ->> 'label')), '[]'::jsonb) from jsonb_array_elements(app.setting('id_fixes')) e), 'retention_days',$n$);
select pg_temp.patch_fn('app.d_id_checks(jsonb)'::regprocedure, $o$'reason', c.reason,$o$, $n$'reason', c.reason,
      'needed_until', (select min(q.end_date) from app.rent_request q where q.renter_id = c.account_id and q.status in ('accepted', 'confirmed', 'active') and q.end_date >= app.toronto_today()),$n$);
-- the photo that was good stays: only the other one is asked for again
create function app.id_keeps(p_code text) returns text language sql immutable set search_path = app, pg_temp as $$
  select case when p_code in ('blurry', 'cut_off') then 'selfie' when p_code in ('selfie_unclear', 'selfie_no_id') then 'front' end $$;
select pg_temp.patch_fn('app.api_id_add(jsonb)'::regprocedure, $o$c app.id_check; v_old text;$o$, $n$c app.id_check; o app.id_check; v_old text;$n$);
select pg_temp.patch_fn('app.api_id_add(jsonb)'::regprocedure, $o$  if c.id is null then insert into app.id_check (account_id) values (v_me) returning * into c; end if;$o$, $n$  if c.id is null then
    select * into o from app.id_check where account_id = v_me order by created_at desc limit 1 for update;
    insert into app.id_check (account_id) values (v_me) returning * into c;
    if o.status = 'rejected' and o.purged_at is null and app.id_keeps(o.code) = 'selfie' and o.selfie_key is not null then
      update app.id_check set selfie_key = null, selfie_type = null where id = o.id;
      update app.id_check set selfie_key = o.selfie_key, selfie_type = o.selfie_type, doc_kind = o.doc_kind, expires_on = o.expires_on where id = c.id returning * into c;
    elsif o.status = 'rejected' and o.purged_at is null and app.id_keeps(o.code) = 'front' and o.front_key is not null then
      update app.id_check set front_key = null, front_type = null where id = o.id;
      update app.id_check set front_key = o.front_key, front_type = o.front_type, doc_kind = o.doc_kind, expires_on = o.expires_on where id = c.id returning * into c;
    end if;
  end if;$n$);
select pg_temp.patch_fn('app.api_id_submit(jsonb)'::regprocedure, $o$c app.id_check; v_exp date;$o$, $n$c app.id_check; v_exp date; v_end date;$n$);
select pg_temp.patch_fn('app.api_id_submit(jsonb)'::regprocedure, $o$  update app.id_check set status = 'pending'$o$, $n$  -- the first rental that needs it: a later one asks for a newer ID when it is paid
  select min(end_date) into v_end from app.rent_request where renter_id = v_me and status in ('accepted', 'confirmed', 'active') and end_date >= app.toronto_today();
  if v_exp < v_end then raise exception 'This ID runs out on %, before your rental ends on %. Use one that is valid until then.', to_char(v_exp, 'FMMonth FMDD, YYYY'), to_char(v_end, 'FMMonth FMDD, YYYY') using errcode = 'P0001'; end if;
  update app.id_check set status = 'pending'$n$);
-- short: the approved ID runs out before a rental ends, so a new one is asked for while the old one still counts
select pg_temp.patch_fn('app.id_state(uuid)'::regprocedure, $o$  select jsonb_build_object('on',$o$, $n$  select jsonb_build_object('short', (select jsonb_build_object('rental_ends', max(q.end_date), 'id', app.id_rental(p_account)) from app.rent_request q where q.renter_id = p_account and q.status in ('accepted', 'confirmed', 'active') and app.id_ok(p_account) and not app.id_ok_until(p_account, q.end_date) having count(*) > 0),
    'rental_id', app.id_rental(p_account), 'on',$n$);
select pg_temp.patch_fn('app.id_state(uuid)'::regprocedure, $o$'reason', c.reason,$o$, $n$'reason', c.reason, 'code', c.code, 'keeps', case when c.status = 'rejected' and c.purged_at is null then app.id_keeps(c.code) end, 'expires_on', c.expires_on,$n$);

-- ================================================================ days that are taken: the nearest free ones and similar items
create function app.free_near(l app.listing, p_start date, p_end date, p_units integer default 1) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v jsonb := '[]'::jsonb; v_first date := greatest(app.toronto_today(), l.available_from); s date; e date; d integer;
begin
  if p_end - p_start > 60 then return v; end if;
  for d in select x from generate_series(-21, 60) x where x <> 0 order by abs(x), x desc loop
    s := p_start + d; e := p_end + d;
    continue when s < v_first or app.is_closed(l, s) or app.is_closed(l, e) or app.units_free(l, s, e) < p_units
      -- two that nearly are the same help nobody: each one starts after or ends before the last ones
      or exists (select from jsonb_array_elements(v) x where abs((x ->> 'start')::date - s) < greatest(least(p_end - p_start + 1, 7), 1));
    v := v || jsonb_build_object('start', s, 'end', e);
    exit when jsonb_array_length(v) = 3;
  end loop;
  return v;
end $$;
create function app.free_like(l app.listing, p_start date, p_end date, p_units integer default 1) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v jsonb := '[]'::jsonb; x app.listing;
begin
  for x in select o.* from app.listing o where o.status = 'published' and o.category_id = l.category_id and o.id <> l.id and o.sale_mode is not distinct from l.sale_mode and coalesce(o.min_days, 1) <= p_end - p_start + 1 and coalesce(o.available_from, p_start) <= p_start
      order by (o.place_id = l.place_id) desc nulls last, abs(o.price_day_cents - l.price_day_cents), o.published_at desc limit 40 loop
    continue when app.units_free(x, p_start, p_end) < p_units or app.is_closed(x, p_start) or app.is_closed(x, p_end);
    v := v || jsonb_build_object('slug', x.slug, 'title', x.title, 'price_day_cents', x.price_day_cents, 'currency', app.listing_card(x) ->> 'currency');
    exit when jsonb_array_length(v) = 3;
  end loop;
  return v;
end $$;
select pg_temp.patch_fn('app.api_quote(jsonb)'::regprocedure, $o$  -- the public quote is the renter's side only$o$, $n$  if v_hours is null and app.units_free(l, v_start, v_end) < v_units then
    q := q || jsonb_build_object('near', app.free_near(l, v_start, v_end, v_units), 'like', app.free_like(l, v_start, v_end, v_units));
  end if;
  -- the public quote is the renter's side only$n$);

-- ================================================================ the watch
create table app.rental_chase (
  request_id uuid not null references app.rent_request (id) on delete cascade,
  what       text not null check (length(what) between 2 and 40),
  n          integer not null default 1,
  last_at    timestamptz not null default now(),
  primary key (request_id, what)
);
alter table app.rental_chase enable row level security;
revoke all on app.rental_chase from public, anon, authenticated;

-- one notice to one side of a rental, with the link to that rental
create function app.rental_note(p_code text, q app.rent_request, p_account uuid, p_more jsonb default '{}') returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('code', p_code, 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', q.id, 'number', q.number, 'start_date', q.start_date, 'end_date', q.end_date, 'total_cents', q.total_cents, 'currency', q.currency) || p_more)
  from app.account a, app.listing l where a.id = p_account and l.id = q.listing_id $$;

-- Runs every minute. What is wrong right now goes to app.watch_sync (kit): one To do each, an alert that comes back, closed by
-- itself. Answers the emails to send.
create function app.tick_watch(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_local timestamp := p_now at time zone 'America/Toronto'; v_hour integer := extract(hour from p_now at time zone 'America/Toronto'); v_night boolean; v_day boolean;
  v_notices jsonb := '[]'; v_start jsonb; v_here jsonb; v_rec jsonb; v_dep jsonb; v_hr jsonb; v_rr jsonb; r record; q app.rent_request; k text; v_done jsonb; c record;
begin
  v_night := v_hour < 7 or v_hour >= 22; v_day := v_hour between 9 and 19;
  -- a rental that starts within a day and is not ready: said once, then every 10 minutes from two hours before
  select coalesce(jsonb_agg(jsonb_build_object('key', s.id, 'code', 'rental_not_ready', 'role', case when s.missing ~ 'terms|rental is not paid' then 'support' else 'trust_safety' end, 'url', '/staff/requests/' || s.id,
      'title', 'Rental ' || s.number || ' starts ' || case when s.hourly then to_char(s.at at time zone 'America/Toronto', 'Mon FMDD, FMHH12:MI am') else to_char(s.at at time zone 'America/Toronto', 'Mon FMDD') end || ' and is not ready',
      'detail', 'Still open: ' || s.missing || '.', 'every', case when p_now > s.at - interval '2 hours' then 10 end, 'quiet', v_night and not (s.hourly and p_now > s.at - interval '3 hours'))), '[]'::jsonb) into v_start
  from (select x.id, x.number, x.start_at is not null as hourly, app.rental_starts(x) as at, app.rental_missing(x) as missing from app.rent_request x
        where x.status in ('accepted', 'confirmed') and x.start_date between v_local::date - 2 and v_local::date + 2 and x.start_date >= '2026-12-24'
          and p_now >= app.rental_starts(x) - interval '24 hours' and p_now <= app.rental_starts(x) + interval '6 hours'
          -- the renter who got a yes a moment ago is on the pay page
          and (x.status = 'confirmed' or coalesce(x.answered_at, x.created_at) <= p_now - interval '1 hour')) s
  where s.missing <> '';
  perform app.watch_sync('start', v_start, p_now);
  for r in select e ->> 'key' as id from jsonb_array_elements(v_start) e loop
    select * into q from app.rent_request where id = r.id::uuid;
    continue when v_night;
    -- the renter who did not pay hears it a day before, not only after the usual wait
    if q.status = 'accepted' and q.renter_chased_at is null then
      update app.rent_request set renter_chased_at = p_now where id = q.id;
      v_notices := v_notices || app.rental_note('renter_balance_overdue', q, q.renter_id);
    end if;
    -- the lister hears once that the renter is not ready, never what is open
    if p_now >= app.rental_starts(q) - interval '12 hours' then
      insert into app.rental_chase (request_id, what, last_at) values (q.id, 'start', p_now) on conflict do nothing;
      if found then v_notices := v_notices || app.rental_note('lister_start_waiting', q, q.lister_id); end if;
    end if;
  end loop;

  -- somebody says they are there, or calls twice in an hour, and nobody has answered: every 10 minutes
  -- words that name no rental, and calls, count for the pickup or return closest to when they were said: one person can have several
  select coalesce(jsonb_agg(to_jsonb(h)) filter (where h.sure or h.n = 1), '[]'::jsonb) into v_hr from (
    select x.id, x.number, m.what, s.side, y.said, y.sure, row_number() over (partition by p.who order by y.sure desc, abs(extract(epoch from m.at - y.at)), x.id, m.what) as n, case s.side when 'renter' then x.lister_id else x.renter_id end as other
    from app.rent_request x
    cross join lateral (values ('pickup', app.rental_starts(x), x.status in ('accepted', 'confirmed')), ('return', coalesce(x.end_at, (x.end_date + time '12:00') at time zone 'America/Toronto'), x.status = 'active')) m (what, at, live)
    cross join lateral (select case when x.start_at is null then date_trunc('day', m.at at time zone 'America/Toronto') at time zone 'America/Toronto' + interval '6 hours' else m.at - interval '2 hours' end as a,
        case when x.start_at is null then date_trunc('day', m.at at time zone 'America/Toronto') at time zone 'America/Toronto' + interval '24 hours' else m.at + interval '6 hours' end as b) w
    cross join lateral (values ('renter'), ('lister')) s (side)
    cross join lateral (select case s.side when 'renter' then x.renter_id else x.lister_id end as who) p
    cross join lateral (
      select t.said, t.sure, t.at from (
        select z.at, z.sure, case when z.source like 'text:%' then 'They texted: ' else 'They wrote: ' end || left(z.body, 160) as said from app.rental_talk(x.id, w.a, p_now) z where z.side = s.side and not z.ours and app.says_here(z.body)
        union all select l.started_at, false, 'They called twice and nobody answered.' from app.account a join app.phone_thread h on h.phone = a.phone join app.phone_call l on l.thread_id = h.id
          where a.id = case s.side when 'renter' then x.renter_id else x.lister_id end and l.direction = 'in' and l.missed and l.started_at between w.a and p_now
            and exists (select from app.phone_call l2 where l2.thread_id = l.thread_id and l2.id <> l.id and l2.direction = 'in' and l2.missed and l2.started_at between greatest(l.started_at - interval '1 hour', w.a) and l.started_at)) t
      -- answered: the other side or our team wrote after it, or a call was taken or made
      where not exists (select from app.rental_talk(x.id, t.at, p_now) z where z.at > t.at and (z.ours or z.side <> s.side))
        and not exists (select from app.account a join app.phone_thread h on h.phone = a.phone join app.phone_call l on l.thread_id = h.id
          where a.id = case s.side when 'renter' then x.renter_id else x.lister_id end and l.started_at > t.at and l.started_at <= p_now and (l.direction = 'out' or l.answered_at is not null))
        -- "I'm here too" is an answer, not a second person who waits
        and not exists (select from app.rental_talk(x.id, t.at - interval '2 hours', t.at) z where not z.ours and z.side <> s.side and app.says_here(z.body))
      order by t.at desc limit 1) y
    where m.live and p_now between w.a and w.b and x.start_date <= v_local::date + 1 and x.end_date >= v_local::date - 2 and (m.what = 'return' or x.start_date >= v_local::date - 1)) h;
  select coalesce(jsonb_agg(jsonb_build_object('key', h.id || ':' || h.what || ':' || h.side, 'code', 'rental_waiting', 'role', 'trust_safety', 'url', '/staff/requests/' || h.id, 'title', 'The ' || h.side || ' of ' || h.number || ' waits at the ' || h.what,
      'detail', h.said || ' Call them now.', 'every', 10)), '[]'::jsonb) into v_here from jsonb_to_recordset(v_hr) h(id uuid, number text, what text, side text, said text);
  v_done := app.watch_sync('here', v_here, p_now);
  for k in select jsonb_array_elements_text(v_done -> 'alerted') loop
    for c in select h.* from jsonb_to_recordset(v_hr) h(id uuid, number text, what text, side text, other uuid) where h.id || ':' || h.what || ':' || h.side = k loop
      select * into q from app.rent_request where id = c.id;
      insert into app.rental_chase (request_id, what, last_at) values (c.id, 'here:' || c.what || ':' || c.side, p_now) on conflict do nothing;
      -- the first time by email, in their updates and on the phone; after that on the phone
      if found then v_notices := v_notices || app.rental_note('rental_waiting_for_you', q, c.other, jsonb_build_object('who', c.side, 'what', c.what));
      else perform app.push_notify(c.other, null, 'reminders', 'The ' || c.side || ' is waiting for you', 'They say they are at the ' || c.what || ' of ' || c.number || '. Answer them now.', '/account/requests/' || c.id, 'here-' || c.number, true); end if;
    end loop;
  end loop;

  -- a pickup or return check nobody did: the lister is asked once a day for two days, then our team
  select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) into v_rr from (
    select x.id, x.number, m.what, m.since, x.status in ('returned', 'closed') and (m.what = 'pickup' or x.status = 'closed') as late from app.rent_request x
    cross join lateral (
      select 'pickup' as what, app.rental_starts(x) as since where x.status = 'confirmed' and app.rental_starts(x) < p_now - interval '6 hours'
      union all select 'pickup', x.picked_up_at where x.status = 'active' and x.picked_up_at < p_now - interval '3 hours' and not exists (select from app.handover h where h.request_id = x.id and h.stage = 'pickup' and h.by_role = 'lister' and h.completed_at is not null)
      union all select 'return', x.returned_at where x.status = 'returned' and x.returned_at < p_now - interval '3 hours' and not exists (select from app.handover h where h.request_id = x.id and h.stage = 'return' and h.by_role = 'lister' and h.completed_at is not null)
      -- the rental went on without the check: our To do stays a week, so a person still asks
      union all select o.what, o.since from (values ('pickup', x.picked_up_at), ('return', x.returned_at)) o (what, since)
        where x.status in ('returned', 'closed') and (o.what = 'pickup' or x.status = 'closed') and o.since is not null and coalesce(x.returned_at, x.closed_at) > p_now - interval '7 days' and exists (select from app.watch_open w where w.kind = 'records' and w.key = x.id || ':' || o.what)
          and not exists (select from app.handover h where h.request_id = x.id and h.stage = o.what and h.by_role = 'lister' and h.completed_at is not null)) m
    -- nothing from before these rules went live is asked for
    where m.since >= '2026-12-24 05:00Z' and x.handoff <> 'shipping') h;
  if v_day then
    for r in select * from jsonb_to_recordset(v_rr) y(id uuid, what text, late boolean) where not late loop
      insert into app.rental_chase as g (request_id, what, last_at) values (r.id, r.what, p_now)
        on conflict (request_id, what) do update set n = g.n + 1, last_at = p_now where g.n < 2 and g.last_at <= p_now - interval '20 hours';
      if found then select * into q from app.rent_request where id = r.id; v_notices := v_notices || app.rental_note('lister_check_missing', q, q.lister_id, jsonb_build_object('what', r.what, 'started', q.status <> 'confirmed')); end if;
    end loop;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', r2.id || ':' || r2.what, 'code', 'rental_records_missing', 'role', 'trust_safety', 'url', '/staff/requests/' || r2.id, 'title', 'The ' || r2.what || ' of ' || r2.number || ' is not recorded',
      'detail', 'The lister was asked twice. Ask them if ' || case when r2.late then 'the item was in order at the ' || r2.what || ', and write their answer on the rental before the deposit goes back.' else case r2.what when 'pickup' then 'the item was picked up, and to do the pickup check.' else 'the item came back in order, and to do the return check before the rental closes.' end end, 'every', 1440, 'max', 5, 'priority', 2, 'quiet', not v_day)), '[]'::jsonb) into v_rec
  from jsonb_to_recordset(v_rr) r2(id uuid, number text, what text, late boolean) where exists (select from app.watch_open o where o.kind = 'records' and o.key = r2.id || ':' || r2.what)
    -- a return closes after two days, so our team hears it a day after the first ask
    or (v_day and exists (select from app.rental_chase g where g.request_id = r2.id and g.what = r2.what and g.n >= 2 and g.last_at <= p_now - case r2.what when 'return' then interval '1 hour' else interval '20 hours' end));
  perform app.watch_sync('records', v_rec, p_now);

  -- a deposit that waits only for a person to read something: Finance, once a day. Read each quarter
  -- of an hour: it goes through everything both sides wrote
  if extract(minute from p_now)::integer % 15 = 0 then
  select coalesce(jsonb_agg(jsonb_build_object('key', d.id, 'code', 'deposit_words_read', 'role', 'finance', 'url', '/staff/requests/' || d.id || '#deposit', 'title', 'Read before the deposit of ' || d.number || ' goes back',
      'detail', left('Is it damage to charge? ' || (d.b -> 0 ->> 'label') || coalesce(': ' || (d.b -> 0 ->> 'text'), '') || '.', 400), 'every', 1440, 'max', 5, 'priority', 2, 'quiet', not v_day)), '[]'::jsonb) into v_dep
  from (select x.id, x.number, app.deposit_blockers(x.id) as b from app.rent_request x join app.payment y on y.id = x.deposit_payment_id where x.status = 'closed' and x.deposit_released_at is null and y.status = 'authorized') d
  where d.b <> '[]'::jsonb and not exists (select from jsonb_array_elements(d.b) e where e ->> 'source' is null);
  perform app.watch_sync('deposit', v_dep, p_now);
  end if;

  -- an ID that was turned down and not sent again: a day after the last word, three times at most, while a rental waits for it
  if v_day then
    for c in select i.*, app.id_rental(i.account_id) as rental from (select distinct on (account_id) * from app.id_check where status in ('approved', 'rejected', 'pending') order by account_id, created_at desc) i
        where i.status = 'rejected' and i.reviewed_at >= '2026-12-24 12:00Z' and i.reminders < 3 and coalesce(i.reminded_at, i.reviewed_at) <= p_now - interval '24 hours' and app.id_rental(i.account_id) is not null and not app.id_ok_until(i.account_id, (select q2.end_date from app.rent_request q2 where q2.id = app.id_rental(i.account_id))) loop
      update app.id_check set reminders = reminders + 1, reminded_at = p_now where id = c.id;
      v_notices := v_notices || (select jsonb_build_object('code', 'id_check_rejected', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'reason', c.reason, 'rental_id', c.rental, 'again', true)) from app.account a where a.id = c.account_id);
    end loop;
  end if;
  return jsonb_build_object('notices', v_notices, 'start', jsonb_array_length(v_start), 'here', jsonb_array_length(v_here), 'records', jsonb_array_length(v_rec), 'deposit', coalesce(jsonb_array_length(v_dep), 0));
end $$;
create function app.api_tick_watch(p jsonb) returns jsonb
language sql security definer set search_path = app, pg_temp as $$ select app.tick_watch(coalesce((p ->> 'now')::timestamptz, now())) $$;

insert into app.push_code (code, topic, urgent) values ('lister_start_waiting', 'reminders', false), ('rental_waiting_for_you', 'reminders', true), ('lister_check_missing', 'reminders', false);
-- the person somebody waits for gets one text too
update app.setting set value = value || '["rental_waiting_for_you"]' where key = 'texts_urgent_codes' and jsonb_typeof(value) = 'array' and not value ? 'rental_waiting_for_you';

-- ================================================================ the doors and the grants
insert into app.api_allow (name) values ('hold_begin'), ('hold_card_saved'), ('holds_renew'), ('hold_renewed'), ('hold_drops'), ('rental_ready'), ('tick_watch');
insert into app.door_allow (call, name) values ('staff_do', 'deposit_clear'), ('staff_do', 'deposit_change');
insert into app.door_area (name, area) values ('deposit_clear', 'payments'), ('deposit_change', 'payments');
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('setting_num', 'deposit_words_ok', 'deposit_words_check', 'rental_starts', 'hold_opens', 'deposit_base', 'hold_due', 'hold_state', 'deposit_placed',
      'deposit_card_saved', 'api_hold_begin', 'api_hold_card_saved', 'api_holds_renew', 'api_hold_renewed', 'api_hold_drops', 'd_deposit_change', 'is_robot', 'rental_talk', 'deposit_blockers', 'blocker_words', 'd_deposit_clear', 'id_ok_until', 'rental_ready',
      'rental_missing', 'api_rental_ready', 'id_rental', 'id_keeps', 'free_near', 'free_like', 'rental_note', 'tick_watch', 'api_tick_watch') loop
    execute format('revoke all on function %s from public, anon, authenticated', f); execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
update app.schema_marker set version = 201, applied_at = now();
