-- 0229 Nobody waits without an answer, and a job says what it did (platform REQ-112; the reference platform's changes of Dec 25 and 26).
-- docs/changes/0229_no_silent_waits.md
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzz_no_silent_waits.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp) values
  ('chat_hold_hours', '3', 'Hours a person can wait in a chat before the team is alerted again and the person gets one email that says we have the question.', 'support'),
  ('push_night_from', '22', 'From this hour, phone alerts that are not urgent wait for the morning (Toronto time). A member''s own quiet hours go first.', 'notifications'),
  ('push_night_until', '8', 'Until this hour, phone alerts that are not urgent wait. The same hour as the start means no waiting.', 'notifications'),
  ('mail_late_hours', '{"rental_pickup_soon": 12, "rental_return_due": 12, "rental_waiting_for_you": 1, "lister_checkin_today": 6, "renter_late_return_first": 6, "renter_late_return_final": 12, "lister_late_return": 12, "lister_start_waiting": 6, "lister_extension_asked": 12, "account_sign_in_link": 1, "account_password_reset": 1, "game_code": 1, "customer_chat_waiting": 6}',
   'Emails that say something about today: after this many hours they are not sent any more.', 'notifications');

-- 1. A chat that waits for a person never closes by itself. The one exception is a visitor who left no way to reach them and stayed away a week.
select pg_temp.patch_fn('app.job_chat_auto_close(timestamptz)'::regprocedure,
  $o$where c.status in ('ai', 'waiting') and c.last_message_at$o$,
  $n$where (c.status = 'ai' or c.status = 'waiting' and (app._agent_chat_answered(c.id) or c.email is null and c.phone is null and c.last_message_at < p_now - interval '7 days'))
       and c.last_message_at$n$);

-- 2. The To do "waited without a reply" closes with the reply, and a reply never closes a later message.
create or replace function app.reply_out(p jsonb) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_at timestamptz := coalesce((p ->> 'at')::timestamptz, now()); v_alerted boolean;
begin
  update app.reply_event set replied_at = v_at, replied_by = p ->> 'by'
   where channel = p ->> 'channel' and ref = left(p ->> 'ref', 120) and replied_at is null and received_at <= v_at
  returning alerted into v_alerted;
  if v_alerted then
    update app.todo set done_at = now() where source = 'reply_unanswered:' || (p ->> 'channel') || ':' || left(p ->> 'ref', 120) and done_at is null;
  end if;
exception when others then null;
end $$;
update app.todo t set done_at = now() where t.done_at is null and t.source like 'reply\_unanswered:%'
  and exists (select 1 from app.reply_event e where t.source = 'reply_unanswered:' || e.channel || ':' || e.ref and e.replied_at is not null);

-- 3. After some hours the team hears it again, and the person gets one email that says we have the question (in the day, never at night).
alter table app.chat_conversation add column held_at timestamptz;
-- the waits of before today are on the team's list already: nobody gets a note about an old question
-- locks-ok: a small table (a few hundred chats), the file runs in under two seconds
update app.chat_conversation set held_at = now() where status in ('waiting', 'human');
create function app.api_chat_hold_due(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_now timestamptz := coalesce((p ->> 'now')::timestamptz, now()); c app.chat_conversation; v_notices jsonb := '[]'; n integer := 0;
begin
  if extract(hour from v_now at time zone 'America/Toronto') not between 8 and 20 then return jsonb_build_object('notices', v_notices, 'alerted', 0); end if;
  for c in select x.* from app.chat_conversation x join app.reply_event e on e.channel = 'chat' and e.ref = x.id::text and e.replied_at is null
            where x.status in ('waiting', 'human') and e.received_at < v_now - make_interval(hours => coalesce(app.setting_int('chat_hold_hours'), 3))
              and (x.held_at is null or x.held_at < e.received_at) order by e.received_at limit 20 for update of x skip locked loop
    update app.chat_conversation set held_at = v_now where id = c.id;
    insert into app.alert (staff_id, code, tier, title, body, url, grp)
      select s.id, 'chat_waiting', 'urgent', 'A visitor still waits for an answer', 'LC-' || c.number || ' has waited more than ' || coalesce(app.setting_int('chat_hold_hours'), 3) || ' hours', '/staff/chat?c=' || c.id, 'chat'
        from app.staff s where s.active and s.role in ('admin', 'support');
    if c.email is not null then
      v_notices := v_notices || jsonb_build_object('code', 'customer_chat_waiting', 'to', jsonb_build_array(c.email), 'data', jsonb_build_object('first', coalesce(app.first_name(c.name), ''), 'number', 'LC-' || c.number));
    end if;
    n := n + 1;
  end loop;
  if n > 0 then perform app.live_bump(array['alerts']); end if;
  return jsonb_build_object('notices', v_notices, 'alerted', n);
end $$;

insert into app.push_code (code, topic, urgent, why) values ('customer_chat_waiting', null, false, 'said by email: the person left the chat');

-- 4. An email about today is not sent tomorrow: it stops, and says why.
create function app.api_mail_late(p jsonb) returns jsonb
language sql security definer set search_path = app, pg_temp as $$
  with late as (update app.notification_outbox o set status = 'failed', last_error = 'Too late to send: it was about a moment that has passed.'
    from jsonb_each_text(coalesce(app.setting('mail_late_hours'), '{}'::jsonb)) h
    where o.status = 'queued' and o.template = h.key and o.created_at < now() - make_interval(hours => h.value::integer) returning 1)
  select jsonb_build_object('late', (select count(*) from late)) $$;
select pg_temp.patch_fn('app.heal_run_action(text, jsonb, app.heal_incident, timestamptz)'::regprocedure,
  $o$     where status = 'failed' and created_at > p_now - interval '24 hours' and$o$,
  $n$     where status = 'failed' and coalesce(last_error, '') not like 'Too late to send%' and created_at > p_now - interval '24 hours' and$n$);

-- 5. The email provider refuses our account, key or address: the Admins hear it at once, with the provider's own words.
select pg_temp.patch_fn('app.api_tick_health(jsonb)'::regprocedure,
  $o$  insert into now_wrong select 'email_failing',$o$,
  $n$  insert into now_wrong select 'email_refused', 'The email provider refuses our emails: ' || x.last_error from app.notification_outbox x
    where x.status in ('queued', 'failed') and x.attempts > 0 and x.created_at > now() - interval '6 hours' and x.last_error ~* '(not verified|not authori[sz]ed|access ?denied|credential|signature|security token|invalid.?client|paused|suspended|sandbox|account is|quota)' order by x.created_at desc limit 1;
  insert into now_wrong select 'email_failing',$n$);

-- an email nobody could take (sending off, resting or at its cap for the day) is put back every few minutes, so its wait never looked long: it counts from the day it was written
select pg_temp.patch_fn('app.api_tick_health(jsonb)'::regprocedure,
  $o$and (send_after is null or send_after < now() - make_interval(mins => v_wait)) having$o$,
  $n$and (send_after is null or send_after < now() - make_interval(mins => v_wait) or last_error = 'held: no_provider') having$n$);

-- 6. "Only a person writes to this customer": staff set it on the account. The site and the agents then send no reminders, news, texts or
-- phone alerts to them. Sign-in, legal, money, request, message and booking notices still go, and every notice stays on their account page.
-- why no email reaches an address at all, so staff call or text instead of "the person was emailed"
create function app.email_stopped(p_address text) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select reason from app.email_suppression where address = lower(btrim(p_address)) and reason in ('bounce', 'complaint') $$;
alter table app.account add column person_only_at timestamptz, add column person_only_why text check (length(person_only_why) <= 300);
create function app.d_account_person_only(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_on boolean := coalesce((p ->> 'on')::boolean, true); v_id uuid := app.uuid_of(p, 'id');
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  if v_on and length(btrim(coalesce(p ->> 'reason', ''))) < 3 then raise exception 'Say why only a person writes to them.' using errcode = 'P0001'; end if;
  update app.account set person_only_at = case when v_on then coalesce(person_only_at, now()) end, person_only_why = case when v_on then left(btrim(p ->> 'reason'), 300) end where id = v_id;
  if not found then raise exception 'That account was not found.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, case when v_on then 'account.person_only' else 'account.person_only_off' end, v_id::text, jsonb_build_object('reason', p ->> 'reason'));
  return jsonb_build_object('ok', true);
end $$;
insert into app.door_allow (call, name) values ('staff_do', 'account_person_only');
select pg_temp.patch_fn('app.d_account(jsonb)'::regprocedure, $o$'suspended_reason', a.suspended_reason,$o$, $n$'suspended_reason', a.suspended_reason, 'person_only', a.person_only_at is not null, 'person_only_why', a.person_only_why, 'email_stopped', app.email_stopped(a.email),$n$);
select pg_temp.patch_fn('app.d_request(jsonb)'::regprocedure, $o$jsonb_build_object('messages', $o$, $n$jsonb_build_object('email_stopped', jsonb_strip_nulls(jsonb_build_object('renter', (select app.email_stopped(a.email) from app.account a where a.id = q.renter_id), 'lister', (select app.email_stopped(a.email) from app.account a where a.id = q.lister_id))), 'messages', $n$);
select pg_temp.patch_fn('app.notify_plan(uuid, text)'::regprocedure, $o$  select * into f from app.notify_pref$o$,
  $n$  if v_type in ('reminders', 'news', 'reviews', 'listings') and exists (select 1 from app.account where id = p_account and person_only_at is not null) then
    return jsonb_build_object('type', v_type, 'locked', false, 'email', false, 'push', false, 'text', false, 'digest', false, 'hold_until', null);
  end if;
  select * into f from app.notify_pref$n$);
select pg_temp.patch_fn('app.email_may_send(text, text)'::regprocedure, $o$and not (p_category = 'marketing' and app.email_texted_stop(p_address))$o$,
  $n$and not (p_category = 'marketing' and (app.email_texted_stop(p_address) or exists (select 1 from app.account a where a.email = lower(btrim(p_address)) and a.person_only_at is not null)))$n$);
select pg_temp.patch_fn('app._agent_call(app.agent_role, app.agent_item, text, jsonb, boolean)'::regprocedure,
  $o$      v_err := coalesce(v_err, (select 'Only a person writes to them. Hand back.' from app.agent_person_only x$o$,
  $n$      if exists (select 1 from app.account y where y.person_only_at is not null and (a ->> 'to' is null or a ->> 'to' not in ('renter', 'lister') or y.id = (select case a ->> 'to' when 'renter' then z.renter_id else z.lister_id end from app.rent_request z where z.id::text = v_target)) and (y.id::text = v_target or y.email = any (app._agent_people(v_target)) or y.email = v_target
           or y.email = (select lower(z.email) from app.chat_conversation z where 'chat:' || z.id = any (app._agent_people(v_target))))) then
        v_err := coalesce(v_err, 'Only a person writes to this customer. Hand back with what they need.');
      end if;
      v_err := coalesce(v_err, (select 'Only a person writes to them. Hand back.' from app.agent_person_only x$n$);

-- 7. A phone alert that is not urgent waits for the morning, also for a member who never chose quiet hours. A message of the other person
-- in a rental is talk: it goes at once.
select pg_temp.patch_fn('app.push_notify(uuid, uuid, text, text, text, text, text, boolean)'::regprocedure,
  $o$coalesce(case when p_account is not null then (app.notify_plan(p_account, 'push_' || p_topic) ->> 'hold_until')::timestamptz end, now())$o$,
  $n$coalesce(case when p_account is not null then coalesce((app.notify_plan(p_account, 'push_' || p_topic) ->> 'hold_until')::timestamptz, case when not coalesce(p_urgent, false) and p_topic <> 'messages' then app.push_night_until(p_account) end) end, now())$n$);
create function app.push_night_until(p_account uuid) returns timestamptz
language sql stable security definer set search_path = app, pg_temp as $$
  select case when not exists (select 1 from app.notify_setting where account_id = p_account)
    then app.notify_quiet_until(row(p_account, 'instant', true, make_time(coalesce(app.setting_int('push_night_from'), 22), 0, 0), make_time(coalesce(app.setting_int('push_night_until'), 8), 0, 0), null, now())::app.notify_setting) end $$;

-- 8. An ID waits: Trust and Safety and the Admins hear it at once, day and night, and again after an hour.
create function app.id_waiting_alert(c app.id_check, p_again boolean) returns void
language sql security definer set search_path = app, pg_temp as $$
  insert into app.alert (staff_id, code, tier, title, body, url, grp)
    select s.id, 'id_waiting', 'urgent', case when p_again then 'An ID still waits to be checked' else 'An ID waits to be checked' end,
      case when exists (select 1 from app.rent_request q where q.renter_id = c.account_id and q.status = 'accepted') then 'The renter cannot pay for an accepted rental until it is checked.' else 'The person cannot pay for a rental until it is checked.' end, '/staff/id-checks', 'trust'
    from app.staff s where s.active and s.role in ('admin', 'trust_safety') $$;
alter table app.id_check add column chased_at timestamptz;
update app.id_check set chased_at = now() where status = 'pending';
select pg_temp.patch_fn('app.api_id_submit(jsonb)'::regprocedure, $o$submitted_at = now() where id = c.id;$o$,
  $n$submitted_at = now(), chased_at = null where id = c.id;
  perform app.id_waiting_alert(c, false);$n$);
create function app.api_id_chase(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.id_check; n integer := 0;
begin
  for c in update app.id_check set chased_at = now() where status = 'pending' and submitted_at < now() - interval '1 hour' and chased_at is null returning * loop
    perform app.id_waiting_alert(c, true); n := n + 1;
  end loop;
  return jsonb_build_object('chased', n);
end $$;

-- 9. The lister's pickup check starts from the last return of the same item: its photos and answers, to accept or to replace. The notes of
-- that return were about another renter: they stay there.
create function app.handover_last(h app.handover) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('at', o.completed_at, 'photos', coalesce((
      select jsonb_agg(jsonb_build_object('item', i.n - 1, 'key', ph.storage_key, 'content_type', ph.content_type, 'bytes', ph.bytes, 'taken_at', ph.created_at) order by i.n, ph.created_at)
        from jsonb_array_elements(h.items) with ordinality i (v, n) join lateral (select j.n from jsonb_array_elements(o.items) with ordinality j (v, n) where j.v ->> 'label' = i.v ->> 'label' limit 1) j on true
        join app.handover_photo ph on ph.handover_id = o.id and ph.item = j.n - 1), '[]'::jsonb),
    'results', coalesce((select jsonb_object_agg((i.n - 1)::text, jsonb_build_object('ok', (o.results -> (j.n - 1)::text -> 'ok'), 'note', '')) from jsonb_array_elements(h.items) with ordinality i (v, n)
        join lateral (select j.n from jsonb_array_elements(o.items) with ordinality j (v, n) where j.v ->> 'label' = i.v ->> 'label' limit 1) j on true where o.results ? (j.n - 1)::text), '{}'::jsonb))
  from app.handover o join app.rent_request q on q.id = o.request_id join app.rent_request me on me.id = h.request_id
  where h.stage = 'pickup' and h.by_role = 'lister' and h.completed_at is null and o.stage = 'return' and o.by_role = 'lister' and o.completed_at is not null
    and q.listing_id = me.listing_id and q.id <> me.id and o.unit_n is not distinct from h.unit_n
    and exists (select 1 from app.handover_photo x where x.handover_id = o.id)
  order by o.completed_at desc limit 1 $$;
select pg_temp.patch_fn('app.api_handover_get(jsonb)'::regprocedure, $o$jsonb_build_object('mine', app.handover_json(h),$o$, $n$jsonb_build_object('mine', app.handover_json(h), 'last', app.handover_last(h),$n$);
-- a photo that comes from the last return keeps the day it was taken
select pg_temp.patch_fn('app.api_handover_photo_add(jsonb)'::regprocedure,
  $o$insert into app.handover_photo (handover_id, item, storage_key, content_type, bytes) values (h.id, v_item, p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer)$o$,
  $n$insert into app.handover_photo (handover_id, item, storage_key, content_type, bytes, created_at) values (h.id, v_item, p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer, least(coalesce((p ->> 'taken_at')::timestamptz, now()), now()))$n$);

-- 10. The automatic words of a photo are never stored: they follow the title. The stored ones go.
select pg_temp.patch_fn('app.listing_publish(uuid)'::regprocedure, $o$
  -- alt text: the title plus the photo order unless the lister wrote one (YP-03)
  update app.listing_photo p set alt = l.title || ', photo ' || o.n
  from (select id, row_number() over (order by sort, created_at) n from app.listing_photo where listing_id = p_listing) o
  where p.id = o.id and btrim(p.alt) = '';$o$, '');
update app.listing_photo p set alt = '' from app.listing l where l.id = p.listing_id and p.alt ~ ', photo \d+$' and p.alt <> '';

-- 11. A call or a text belongs to the account that confirmed the number, then to the one with the latest rental, not to the last edited one.
select pg_temp.patch_fn('app.api_int_customer(jsonb)'::regprocedure, $o$where phone = p ->> 'phone' order by updated_at desc limit 1;$o$,
  $n$x where phone = p ->> 'phone' order by deleted_at is not null, phone_verified_at desc nulls last,
      (select max(q.created_at) from app.rent_request q where x.id in (q.renter_id, q.lister_id)) desc nulls last, updated_at desc limit 1;$n$);

-- 12. A job keeps what it did, not only that it ran.
alter table app.job_run add column did integer not null default 0, add column last_did_at timestamptz;
create or replace function app.api_job_report(p jsonb) returns jsonb
language sql security definer set search_path = app, pg_temp as $$
  with r as (select x ->> 'name' as name, (x ->> 'ok')::boolean as ok, left(x ->> 'error', 300) as error, coalesce((x ->> 'did')::integer, 0) as did
      from jsonb_array_elements(coalesce(p -> 'jobs', '[]'::jsonb)) x where x ->> 'name' ~ '^[a-z][a-z0-9_]{1,39}$'),
  u as (insert into app.job_run as j (name, last_ok_at, last_fail_at, fails, last_error, did, last_did_at)
    select name, case when ok then now() end, case when not ok then now() end, case when ok then 0 else 1 end, case when not ok then error end, did, case when did > 0 then now() end from r
    on conflict (name) do update set last_ok_at = coalesce(excluded.last_ok_at, j.last_ok_at), last_fail_at = coalesce(excluded.last_fail_at, j.last_fail_at), fails = case when excluded.fails = 0 then 0 else j.fails + 1 end,
      last_error = case when excluded.fails = 0 then null else excluded.last_error end, did = excluded.did, last_did_at = coalesce(excluded.last_did_at, j.last_did_at), updated_at = now() returning 1)
  select jsonb_build_object('n', (select count(*) from u)) $$;
select pg_temp.patch_fn('app.d_site_health(jsonb)'::regprocedure, $o$'last_error', last_error) order by name)$o$, $n$'last_error', last_error, 'did', did, 'last_did_at', last_did_at) order by name)$n$);

insert into app.api_allow (name) values ('chat_hold_due'), ('mail_late'), ('id_chase');
do $$ declare f regprocedure; begin
  foreach f in array array['app.api_chat_hold_due(jsonb)', 'app.api_mail_late(jsonb)', 'app.d_account_person_only(jsonb)', 'app.email_stopped(text)', 'app.push_night_until(uuid)', 'app.id_waiting_alert(app.id_check, boolean)', 'app.api_id_chase(jsonb)', 'app.handover_last(app.handover)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f); execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 12b. "We will give you two free days" is a gift too: the promise check of 0228 knew extra and more days only.
select pg_temp.patch_fn('app._agent_gives(text,text)'::regprocedure, $o$\ygive you (\w+ )?(extra|more|additional) (days?$o$, $n$\y(give|giving|gave|offer|offering) you (\w+ ){0,2}(extra|more|additional|free) (days?$n$);

-- 13. A social caption opens with the words people search for, then says what Ajar does.
select pg_temp.patch_fn('app.social_compose(integer, text, date)'::regprocedure, 'Need it for a weekend, not forever? Rent '' || lower(coalesce(x ->> ''name'', ''almost anything'')) || '' from people near you'' ||', 'Rent '' || lower(coalesce(x ->> ''name'', ''almost anything'')) || '' near you'' ||');
select pg_temp.patch_fn('app.social_compose(integer, text, date)'::regprocedure, $o$'. Verified people, a deposit hold, photos at pickup and return.'$o$, $n$': for a day, a weekend or a week. Verified people, a deposit hold, photos at pickup and return.'$n$);
select pg_temp.patch_fn('app.social_compose(integer, text, date)'::regprocedure, $o$coalesce(x ->> 'name', 'Your city') || ': tools, cameras, party gear and more to rent from your neighbours.$o$, $n$'Rentals in ' || coalesce(x ->> 'name', 'your city') || ': tools, cameras, party gear and more, from people and shops close by.$n$);
select pg_temp.patch_fn('app.social_compose(integer, text, date)'::regprocedure, 'That pressure washer, tent or camera sits unused most of the year.', 'Make money renting out your pressure washer, tent or camera.');
select pg_temp.patch_fn('app.social_compose(integer, text, date)'::regprocedure, 'How renting on Ajar works: find it,', 'How to rent tools, cameras and party gear near you: find it on Ajar,');
select pg_temp.patch_fn('app.social_compose(integer, text, date)'::regprocedure, 'Both sides check the item with photos', 'Rent safely from people near you: both sides check the item with photos');
select pg_temp.patch_fn('app.social_compose(integer, text, date)'::regprocedure, 'Pickup tip: go through the checklist', 'Rental pickup checklist: go through it');
-- The cities of the captions: those with the most to rent. They were ordered by a population nothing fills in, so the plan named Armstrong and Atikokan.
select pg_temp.patch_fn('app.social_compose(integer, text, date)'::regprocedure, $o$jsonb_build_object('id', id, 'name', name) order by population desc nulls last), '[]') into v_places from (select * from app.place where active and tier = 'single' order by population desc nulls last limit 12) z;$o$,
  $n$jsonb_build_object('id', id, 'name', name) order by n desc, gta desc, id = 'toronto' desc, id), '[]') into v_places from (select g.id, g.name, g.gta, (select coalesce(sum(b.stock_n), 0) from app.source_business b where b.place_id = g.id and b.listed) + (select count(*) from app.listing l where l.place_id = g.id and l.status = 'published') as n
        from app.place g where g.active and g.tier in ('single', 'lower') order by n desc, g.gta desc, g.id = 'toronto' desc, g.id limit 12) z;$n$);

update app.schema_marker set version = 229, applied_at = now();
