-- 0289 Four rental gaps (REQ-150): a change that either side proposes and the other agrees to, a quote our team makes in one guided step,
-- a step put right with a reason and without a message, and Rent requests for Marketing (sales).
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzzz_rental_gaps.sql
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

-- ---- tables
-- a change to a booked rental that waits for a yes: who asks, who answers, what it would become, and until when
create table app.rental_proposal (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references app.rent_request (id) on delete cascade,
  by_role     text not null check (by_role in ('renter', 'lister', 'staff')),
  by_staff    uuid references app.staff (id) on delete set null,
  to_role     text not null check (to_role in ('renter', 'lister')),
  start_date  date not null,
  end_date    date not null,
  price_cents integer check (price_cents > 0),
  note        text check (length(note) <= 1000),
  before      jsonb not null,
  after       jsonb not null,
  status      text not null default 'open' check (status in ('open', 'accepted', 'declined', 'withdrawn', 'expired', 'ended')),
  expires_at  timestamptz not null,
  reminded_at timestamptz,
  answered_at timestamptz,
  told_at     timestamptz,           -- ended because the rental changed: when the side that asked heard it
  created_at  timestamptz not null default clock_timestamp(),
  check (by_role <> to_role), check (end_date >= start_date)
);
create unique index rental_proposal_one_open on app.rental_proposal (request_id) where status = 'open';
create index rental_proposal_request on app.rental_proposal (request_id, created_at desc);
create index rental_proposal_staff on app.rental_proposal (by_staff);
create index rental_proposal_due on app.rental_proposal (expires_at) where status = 'open';
create index rental_proposal_untold on app.rental_proposal (answered_at) where status = 'ended' and told_at is null;
alter table app.rental_proposal enable row level security;
revoke all on app.rental_proposal from public, anon, authenticated, service_role;
-- locks-ok: a new column without a rewrite, and a check on a small table
-- when a return of an earlier time was written down: the days to report damage count from then
alter table app.rent_request add column returned_noted_at timestamptz;
alter table app.staff_draft drop constraint staff_draft_kind_check, add constraint staff_draft_kind_check check (kind in ('book_now', 'quote'));

-- ---- settings
insert into app.setting (key, value, label, grp, is_public) values
  ('change_answer_hours', '24', 'Changes to a booked rental: hours the other side has to answer', 'rentals', false),
  ('change_remind_hours', '0', 'Changes to a booked rental: hours before the time runs out that the other side is reminded (0: never)', 'rentals', false);
update app.setting set value = value || '{"renter_change_asked": 12, "lister_change_asked": 12}'::jsonb where key = 'mail_late_hours';
insert into app.push_code (code, topic, urgent, why) values
  ('renter_change_asked', 'offers', false, null), ('lister_change_asked', 'requests', false, null), ('renter_change_ended', 'offers', false, null), ('lister_change_ended', 'requests', false, null);

-- ---- the change itself: our team saves one at once, and the same function makes the one both sides agreed to
alter function app.d_request_change(jsonb) rename to request_change_do;
select pg_temp.patch_fn('app.request_change_do(jsonb)'::regprocedure, $a$  perform app.need_role('admin', 'support', 'trust_safety');
$a$, '');
-- the limit on a lower price is for our team. A lister may ask less for their own item
select pg_temp.patch_fn('app.request_change_do(jsonb)'::regprocedure, $a$and current_setting('app.staff_role', true) is distinct from 'admin' then$a$, $b$and current_setting('app.staff_role', true) is distinct from 'admin' and p ->> 'by' is null then$b$);
select pg_temp.patch_fn('app.request_change_do(jsonb)'::regprocedure, $a$left('Changed: ' ||$a$, $b$left(case when p ->> 'by' is null then 'Changed: ' else 'Changed, as both sides agreed: ' end ||$b$);
select pg_temp.patch_fn('app.request_change_do(jsonb)'::regprocedure, $a$values (app.me()::text, 'rental.changed'$a$, $b$values (coalesce(app.me()::text, 'agreed'), 'rental.changed'$b$);
create function app.d_request_change(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
begin perform app.need_role('admin', 'support', 'trust_safety'); return app.request_change_do(p - 'by'); end $$;
-- a refund of such a change has no person who asked for it
select pg_temp.patch_fn('app.d_request_more(jsonb)'::regprocedure, $a$'Cancellation rules'$a$, $b$case when a.change then 'A change both sides agreed to' else 'Cancellation rules' end$b$);
select pg_temp.patch_fn('app.d_approvals(jsonb)'::regprocedure, $a$'Cancellation rules'$a$, $b$case when a.change then 'A change both sides agreed to' else 'Cancellation rules' end$b$);
select pg_temp.patch_fn('app.d_approvals(jsonb)'::regprocedure, $a$'asked_by', s.name,$a$, $b$'asked_by', coalesce(s.name, 'A change both sides agreed to'),$b$);
select pg_temp.patch_fn('app.internal_approvals()'::regprocedure, $a$'Cancellation rules'$a$, $b$case when r.change then 'A change both sides agreed to' else 'Cancellation rules' end$b$);

/* what a change would do, and nothing of it kept: the real change is made and taken back */
create function app.change_try(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare v jsonb;
begin
  begin
    perform app.request_change_do(p || '{"tell": false}');
    select jsonb_build_object('before', c.before, 'after', c.after, 'delta_cents', c.delta_cents, 'paid', c.settles) into v from app.rental_change c where c.request_id = app.uuid_of(p, 'id') order by c.created_at desc limit 1;
    raise exception using errcode = 'AJ001', message = 'taken back';
  exception when sqlstate 'AJ001' then null;
  end;
  return v;
end $$;

-- ---- a change that waits for a yes
/* the email about it, in the eyes of one side: the renter reads the total, the lister what they keep */
create function app.proposal_note(r app.rental_proposal, p_to text, p_code text, p_more jsonb default '{}'::jsonb) returns jsonb language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select app.rental_note(case p_code when 'change_asked' then case p_to when 'renter' then 'renter_change_asked' else 'lister_change_asked' end else case p_to when 'renter' then 'renter_change_ended' else 'lister_change_ended' end end, q, case p_to when 'renter' then q.renter_id else q.lister_id end, jsonb_build_object('by', r.by_role, 'old_start', r.before ->> 'start', 'old_end', r.before ->> 'end', 'start_date', r.start_date, 'end_date', r.end_date,
      'old_cents', (r.before ->> case p_to when 'renter' then 'total' else 'earnings' end)::integer, 'new_cents', (r.after ->> case p_to when 'renter' then 'total' else 'earnings' end)::integer, 'note', r.note, 'expires_at', r.expires_at) || p_more)
    from app.rent_request q where q.id = r.request_id $$;
/* who hears that it ended without a yes. What our team asked goes back to our team as a to do */
create function app.proposal_over(r app.rental_proposal) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare v jsonb := '[]'; q app.rent_request; v_more jsonb := jsonb_build_object('how', r.status);
begin
  select * into q from app.rent_request where id = r.request_id;
  -- the rental changed another way: the side that asked hears it
  if r.status not in ('declined', 'ended') then v := v || app.proposal_note(r, r.to_role, 'change_ended', v_more || jsonb_build_object('mine', false)); end if;
  if r.by_role <> 'staff' and r.status <> 'withdrawn' then v := v || app.proposal_note(r, r.by_role, 'change_ended', v_more || jsonb_build_object('mine', true));
  elsif r.by_role = 'staff' and r.status <> 'withdrawn' then
    insert into app.todo (title, priority, source, kind, role, url, subject) values (case r.status when 'declined' then 'The ' || r.to_role || ' said no to the change on ' || q.number when 'ended' then q.number || ' changed before the ' || r.to_role || ' answered our ask' else 'Nobody answered the change on ' || q.number end || ': agree on what happens next', 2, 'request', 'change_unanswered', 'support', '/staff/requests/' || q.id, 'change_no:' || r.id)
      on conflict (subject) where done_at is null do nothing;
  end if;
  perform app.live_bump(array['requests']);
  return v;
end $$;
create function app.rental_propose(p_request uuid, p_by text, p_actor uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request; r app.rental_proposal; v jsonb; v_start date; v_end date; v_to text; v_price text := nullif(btrim(coalesce(p ->> 'price', '')), ''); v_note text := nullif(btrim(left(coalesce(p ->> 'note', ''), 1000)), ''); v_last timestamptz;
begin
  select * into q from app.rent_request where id = p_request for update;
  if q.id is null or (p_by = 'renter' and q.renter_id is distinct from p_actor) or (p_by = 'lister' and q.lister_id is distinct from p_actor) then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if q.status not in ('confirmed', 'active') then raise exception 'A change is agreed once the rental is booked and until it is back.' using errcode = 'P0001'; end if;
  v_to := case p_by when 'renter' then 'lister' when 'lister' then 'renter' else p ->> 'to' end;
  if coalesce(v_to, '') not in ('renter', 'lister') then raise exception 'Choose who has to say yes.' using errcode = 'P0001'; end if;
  if p_by = 'staff' then perform app.staff_words_check(v_note);
  else
    perform app.block_refuse(p_actor, case p_by when 'renter' then q.lister_id else q.renter_id end, 'This rental is closed to new messages. Contact support if you need help with it.');
    v_note := nullif(app.mask_contact(v_note), '');
  end if;
  if exists (select from app.rental_proposal x where x.request_id = q.id and x.status = 'open') then raise exception 'A change already waits for an answer on this rental. Answer it or take it back first.' using errcode = 'P0001'; end if;
  v_start := coalesce(nullif(p ->> 'start', '')::date, q.start_date); v_end := coalesce(nullif(p ->> 'end', '')::date, q.end_date);
  if p_by = 'renter' then
    if v_price is not null then raise exception 'You can ask for other days. Ask for another price in the messages.' using errcode = 'P0001'; end if;
    if v_start = q.start_date and v_end > q.end_date and q.start_at is null and q.payment_plan <> 'pickup' and app.setting_bool('extensions_on') then raise exception 'For more days at the end, use Keep it longer on this page.' using errcode = 'P0001'; end if;
  end if;
  v := app.change_try(jsonb_strip_nulls(jsonb_build_object('id', q.id, 'start', v_start, 'end', v_end, 'price', v_price, 'by', case when p_by <> 'staff' then p_by end)));
  -- it never waits past the morning of the pickup, or past the last day once the item is out; two hours at least
  v_last := case q.status when 'confirmed' then (least(q.start_date, v_start) + time '09:00') at time zone 'America/Toronto' else (least(q.end_date, v_end) + 1)::timestamp at time zone 'America/Toronto' end;
  insert into app.rental_proposal (request_id, by_role, by_staff, to_role, start_date, end_date, price_cents, note, before, after, expires_at)
    values (q.id, p_by, case when p_by = 'staff' then p_actor end, v_to, v_start, v_end, app.cents_of(v_price), v_note, v -> 'before', v -> 'after', least(now() + make_interval(hours => greatest(coalesce(app.setting_int('change_answer_hours'), 24), 1)), greatest(v_last, now() + interval '2 hours'))) returning * into r;
  perform app.act('request', 'A change was proposed on ' || q.number, '/staff/requests/' || q.id, 'proposed', 'rent_request', q.id::text);
  perform app.live_bump(array['requests']);
  return jsonb_build_object('id', r.id, 'expires_at', r.expires_at, 'notices', jsonb_build_array(app.proposal_note(r, v_to, 'change_asked')));
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Check the days.' using errcode = 'P0001';
end $$;
/* the side that was asked says yes or no; the side that asked takes it back */
create function app.proposal_answer(p_id uuid, p_who text, p_account uuid, p_accept boolean) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare r app.rental_proposal; q app.rent_request; v jsonb; v_role text;
begin
  select * into q from app.rent_request where id = (select request_id from app.rental_proposal where id = p_id) for update;  -- the rental first, as everywhere
  select * into r from app.rental_proposal where id = p_id for update;
  v_role := case when p_who = 'staff' then 'staff' when p_account = q.renter_id then 'renter' when p_account = q.lister_id then 'lister' end;
  if r.id is null or v_role is null or (v_role = 'staff' and r.by_role <> 'staff') or (v_role <> 'staff' and v_role not in (r.by_role, r.to_role)) then raise exception 'That change was not found.' using errcode = 'P0001'; end if;
  if r.status <> 'open' then raise exception 'That change is already answered, or the rental changed since.' using errcode = 'P0001'; end if;
  if v_role = r.by_role then
    update app.rental_proposal set status = 'withdrawn', answered_at = now() where id = r.id returning * into r;
    return jsonb_build_object('status', r.status, 'notices', app.proposal_over(r));
  end if;
  if r.expires_at < now() then raise exception 'The time to answer has passed. The rental stays as it was.' using errcode = 'P0001'; end if;
  if not p_accept then
    update app.rental_proposal set status = 'declined', answered_at = now() where id = r.id returning * into r;
    return jsonb_build_object('status', r.status, 'notices', app.proposal_over(r));
  end if;
  perform app.block_refuse(p_account, case v_role when 'renter' then q.lister_id else q.renter_id end, 'This rental is closed to new messages. Contact support if you need help with it.');
  update app.rental_proposal set status = 'accepted', answered_at = now() where id = r.id returning * into r;
  v := app.request_change_do(jsonb_strip_nulls(jsonb_build_object('id', q.id, 'start', r.start_date, 'end', r.end_date, 'price', (r.price_cents / 100.0)::numeric(12, 2)::text, 'by', r.by_role, 'tell', true)));
  if (v ->> 'total_cents')::integer is distinct from (r.after ->> 'total')::integer then raise exception 'The price moved since this was asked. Ask for the change again to see the new one.' using errcode = 'P0001'; end if;
  return v || jsonb_build_object('status', r.status, 'notices', (select jsonb_agg(jsonb_set(e, '{data,agreed}', 'true')) from jsonb_array_elements(v -> 'notices') e));
end $$;
/* the rental moved or ended another way: what waited for a yes no longer fits */
create function app.rental_proposal_over() returns trigger language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
begin
  if new.status not in ('confirmed', 'active') or new.start_date <> old.start_date or new.end_date <> old.end_date or new.total_cents is distinct from old.total_cents then
    update app.rental_proposal set status = 'ended', answered_at = now(), told_at = case when current_setting('app.quiet_step', true) = 'on' then now() end where request_id = new.id and status = 'open'; end if;
  return null;
end $$;
create trigger rent_request_proposal after update of status, start_date, end_date, total_cents on app.rent_request for each row
  when (old.status is distinct from new.status or old.start_date is distinct from new.start_date or old.end_date is distinct from new.end_date or old.total_cents is distinct from new.total_cents) execute function app.rental_proposal_over();
/* each minute: the ones whose time ran out, told to both sides, and the one reminder (off until an Admin sets its hours) */
create function app.proposals_due(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare v jsonb := '[]'; r app.rental_proposal; v_h integer := coalesce(app.setting_int('change_remind_hours'), 0);
begin
  for r in update app.rental_proposal x set status = 'expired', answered_at = p_now where x.status = 'open' and x.expires_at < p_now returning * loop v := v || app.proposal_over(r); end loop;
  for r in update app.rental_proposal x set told_at = p_now where x.status = 'ended' and x.told_at is null returning * loop v := v || app.proposal_over(r); end loop;
  if v_h > 0 and extract(hour from p_now at time zone 'America/Toronto') between 8 and 20 then
    for r in update app.rental_proposal x set reminded_at = p_now where x.status = 'open' and x.reminded_at is null and x.created_at < p_now - interval '1 hour' and x.expires_at <= p_now + make_interval(hours => v_h) returning * loop
      v := v || app.proposal_note(r, r.to_role, 'change_asked', '{"again": true}');
    end loop;
  end if;
  return v;
end $$;
select pg_temp.patch_fn('app.api_tick_rentals(jsonb)'::regprocedure, '  if jsonb_array_length(v_notices) > 0 then perform app.live_bump', $b$  v_notices := v_notices || app.proposals_due();
  if jsonb_array_length(v_notices) > 0 then perform app.live_bump$b$);
/* one line of the list, in the eyes of one side; our team sees both amounts */
create function app.proposal_json(r app.rental_proposal, p_role text) returns jsonb language sql stable set search_path = 'app', 'pg_temp' as $$
  select jsonb_build_object('id', r.id, 'by', r.by_role, 'to', r.to_role, 'start_date', r.start_date, 'end_date', r.end_date, 'old_start', r.before ->> 'start', 'old_end', r.before ->> 'end', 'note', r.note, 'status', case when r.status = 'open' and r.expires_at < now() then 'expired' else r.status end,
      'expires_at', r.expires_at, 'created_at', r.created_at, 'can_answer', r.status = 'open' and r.expires_at >= now() and r.to_role = p_role, 'can_withdraw', r.status = 'open' and r.by_role = p_role)
    || case when p_role <> 'lister' then jsonb_build_object('old_total_cents', (r.before ->> 'total')::integer, 'total_cents', (r.after ->> 'total')::integer) else '{}' end
    || case when p_role <> 'renter' then jsonb_build_object('old_keep_cents', (r.before ->> 'earnings')::integer, 'keep_cents', (r.after ->> 'earnings')::integer) else '{}' end $$;
create function app.proposals_json(p_request uuid, p_role text) returns jsonb language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select coalesce(jsonb_agg(app.proposal_json(x, p_role) order by x.created_at desc), '[]'::jsonb) from (select * from app.rental_proposal where request_id = p_request order by created_at desc limit 5) x $$;
create function app.api_change_view(p jsonb) returns jsonb language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select jsonb_build_object('role', w.role, 'currency', q.currency, 'start_date', q.start_date, 'end_date', q.end_date, 'out', q.status = 'active', 'hourly', q.start_at is not null, 'answer_hours', coalesce(app.setting_int('change_answer_hours'), 24),
      'can_ask', q.status in ('confirmed', 'active') and not (w.role = 'renter' and q.start_at is not null) and not app.members_blocked(q.renter_id, q.lister_id) and not exists (select from app.rental_proposal x where x.request_id = q.id and x.status = 'open'), 'list', app.proposals_json(q.id, w.role))
    from app.rent_request q cross join lateral (select case app.uuid_of(p, 'account_id') when q.renter_id then 'renter' when q.lister_id then 'lister' end as role) w where q.id = app.uuid_of(p, 'id') and w.role is not null $$;
/* the price of other days, before anything is asked */
create function app.api_change_price(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request; v jsonb; v_role text;
begin
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') and app.uuid_of(p, 'account_id') in (renter_id, lister_id) and status in ('confirmed', 'active');
  if q.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  v_role := case when q.renter_id = app.uuid_of(p, 'account_id') then 'renter' else 'lister' end;
  v := app.change_try(jsonb_strip_nulls(jsonb_build_object('id', q.id, 'start', p ->> 'start', 'end', p ->> 'end', 'price', case when v_role = 'lister' then p ->> 'price' end, 'by', v_role)));
  return jsonb_build_object('currency', q.currency, 'start_date', v #>> '{after,start}', 'end_date', v #>> '{after,end}')
    || case v_role when 'renter' then jsonb_build_object('old_cents', v #> '{before,total}', 'new_cents', v #> '{after,total}') else jsonb_build_object('old_cents', v #> '{before,earnings}', 'new_cents', v #> '{after,earnings}') end;
end $$;
create function app.api_change_propose(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare v_role text := (select case app.uuid_of(p, 'account_id') when renter_id then 'renter' when lister_id then 'lister' end from app.rent_request where id = app.uuid_of(p, 'id'));
begin
  if v_role is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if (select count(*) from app.rental_proposal where request_id = app.uuid_of(p, 'id') and by_role = v_role and created_at > now() - interval '24 hours') >= 5 then raise exception 'You asked for five changes today. Write a message, or contact our team.' using errcode = 'P0001'; end if;
  return app.rental_propose(app.uuid_of(p, 'id'), v_role, app.uuid_of(p, 'account_id'), p);
end $$;
create function app.api_change_answer(p jsonb) returns jsonb language sql security definer set search_path = 'app', 'pg_temp' as $$
  select app.proposal_answer(app.uuid_of(p, 'proposal_id'), 'member', app.uuid_of(p, 'account_id'), coalesce((p ->> 'accept')::boolean, false)) $$;
-- an Admin who helps in a member's account never says yes for them
select pg_temp.patch_fn('app.act_as_guard(text,jsonb)'::regprocedure, $a$'request_offer_answer',$a$, $b$'request_offer_answer', 'change_answer', 'change_propose',$b$);

-- ---- Rent requests for Marketing (sales): what is not booked yet, and what they sold themselves
/* an address typed on a form proves nothing: anybody can type it. A lead belongs to a member when it was sent while they were signed in,
   or when a person of Support or an Admin linked its conversation to them, and it is older than the rental */
alter table app.lead add column signed_in uuid references app.account (id) on delete set null;
create index lead_signed_in on app.lead (signed_in) where signed_in is not null;
select pg_temp.patch_fn('app.lead_create(jsonb)'::regprocedure, '  if v_new then
', $b$  if v_new then
    update app.lead set signed_in = (select a.id from app.account a where a.id = app.uuid_of(p, 'signed_in') and a.suspended_at is null and a.deleted_at is null) where id = v and p ? 'signed_in';
$b$);
select pg_temp.patch_fn('app.lead_open(jsonb)'::regprocedure, 'v_new := true;', 'v_new := true; update app.lead set signed_in = a.id where id = v and a.id is not null;');
create function app.sales_may(q app.rent_request) returns boolean language sql stable security definer set search_path = 'app', 'pg_temp' as $$
  select current_setting('app.staff_role', true) is distinct from 'marketing' or q.status in ('new', 'needs_info', 'offered', 'accepted') or coalesce(app.me() = q.booked_by, false) or coalesce(app.me() = q.assignee_staff_id, false)
    or exists (select from app.lead l where l.owner_id = app.me() and l.created_at <= q.created_at and l.status not in ('merged', 'spam') and (l.signed_in = q.renter_id
      or exists (select from app.inbox_state i join app.staff s on s.id = i.linked_by where i.conv = 'lead:' || l.id and i.link_to = q.renter_id::text and (s.owner or s.role in ('admin', 'support'))))) $$;
create function app.sales_request(p jsonb) returns app.rent_request language plpgsql stable security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request;
begin
  perform app.need_role('admin', 'support', 'trust_safety', 'marketing');
  select * into q from app.rent_request where id = app.uuid_of(p, 'id');
  if q.id is null or not app.sales_may(q) then raise exception 'That rental was not found, or a colleague looks after it.' using errcode = 'P0001'; end if;
  return q;
end $$;
select pg_temp.patch_fn('app.d_requests(jsonb)'::regprocedure, 'from app.rent_request r where (case', $b$from app.rent_request r where (current_setting('app.staff_role', true) is distinct from 'marketing' or app.sales_may(r)) and (case$b$);
-- what the two sides write to each other is not for sales: they read what our team wrote
select pg_temp.patch_fn('app.d_request(jsonb)'::regprocedure, 'from app.rent_request_message where request_id = q.id)', $b$from app.rent_request_message where request_id = q.id and (from_role = 'staff' or current_setting('app.staff_role', true) is distinct from 'marketing'))$b$);
select pg_temp.patch_fn('app.d_request(jsonb)'::regprocedure, $a$where q.id = app.uuid_of(p, 'id')$a$, $b$where q.id = app.uuid_of(p, 'id') and app.sales_may(q)$b$);
select pg_temp.patch_fn('app.d_request_more(jsonb)'::regprocedure, $a$from app.rent_request q where q.id = app.uuid_of(p, 'id')$a$, $b$from app.rent_request q where q.id = app.uuid_of(p, 'id') and app.sales_may(q)$b$);
select pg_temp.patch_fn('app.d_request_more(jsonb)'::regprocedure, $a$'answers', q.checkout_answers,$a$, $b$'proposals', app.proposals_json(q.id, 'staff'), 'picked_up_at', q.picked_up_at, 'returned_at', q.returned_at, 'answers', q.checkout_answers,$b$);
select pg_temp.patch_fn('app.d_order_note(jsonb)'::regprocedure, 'begin
', $b$begin
  if current_setting('app.staff_role', true) = 'marketing' then perform app.sales_request(p); end if;
$b$);
select pg_temp.patch_fn('app.d_call_target(jsonb)'::regprocedure, $a$else q.renter_id end where q.id = app.uuid_of(p, 'id')$a$, $b$else q.renter_id end where q.id = app.uuid_of(p, 'id') and app.sales_may(q)$b$);
select pg_temp.patch_fn('app.d_book_now(jsonb)'::regprocedure, $a$need_role('admin', 'support')$a$, $b$need_role('admin', 'support', 'marketing')$b$);

/* our team asks one side for a yes; the other side agreed already, by phone for example */
create function app.d_request_propose(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request := app.sales_request(p); begin return app.rental_propose(q.id, 'staff', app.me(), p); end $$;
create function app.d_request_propose_end(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request := app.sales_request(p); begin return app.proposal_answer((select id from app.rental_proposal where request_id = q.id and status = 'open'), 'staff', null, false); end $$;
/* extra days for a renter who calls: the same rules as on their own page, and they pay by the same email */
create function app.d_request_extend(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request := app.sales_request(p); v jsonb;
begin
  v := app.api_extension_ask(jsonb_build_object('id', q.id, 'account_id', q.renter_id, 'end', p ->> 'end', 'cards', false));
  insert into app.rent_request_message (request_id, from_role, body, staff_only, author) values (q.id, 'staff', 'Asked for extra days for the renter, until ' || to_char((v #>> '{extension,new_end}')::date, 'FMMonth FMDD') || '.', true, app.me());
  return v;
end $$;
/* the renter gets one email with every open amount and where to pay it, at most once a day from a person */
create function app.d_request_collect(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request; v_rows jsonb; v_cents bigint;
begin
  perform app.need_role('admin', 'support', 'trust_safety', 'finance', 'marketing');
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') for update;
  if q.id is null or not app.sales_may(q) then raise exception 'That rental was not found, or a colleague looks after it.' using errcode = 'P0001'; end if;
  select jsonb_agg(w), sum((w ->> 'cents')::bigint) into v_rows, v_cents from jsonb_array_elements(app.owed_rows(q.renter_id, q.id)) w where w ->> 'kind' <> 'cash' and not (w ->> 'sent')::boolean;
  if v_rows is null then raise exception 'There is nothing to ask for: it is paid, or the renter says an e-Transfer is on its way.' using errcode = 'P0001'; end if;
  if exists (select from app.rental_chase where request_id = q.id and what = 'balance' and n > 0 and last_at > now() - interval '20 hours') or not app.notice_first('request_collect', q.id || ':' || app.toronto_today()) then raise exception 'The renter was already asked today. Call them, or ask again tomorrow.' using errcode = 'P0001'; end if;
  update app.rental_chase set last_at = now() where request_id = q.id and what = 'balance';  -- the reminder that goes by itself waits its days again
  insert into app.rent_request_message (request_id, from_role, body, staff_only, author) values (q.id, 'staff', 'Asked the renter by email to pay $' || app.dollars(v_cents) || '.', true, app.me());
  return jsonb_build_object('cents', v_cents, 'currency', q.currency, 'notices', jsonb_build_array(app.rental_note('renter_balance_reminder', q, q.renter_id, jsonb_build_object('owed', v_rows, 'owed_cents', v_cents))));
end $$;

-- ---- a quote in one guided step: what the renter would get, what is missing, and a draft that may be half done
/* the offer as it would be, and nothing of it kept; or the words that say why it cannot go */
create function app.quote_try(q app.rent_request, p_start date, p_end date, p_price integer) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare v jsonb; v_expires timestamptz;
begin
  begin
    v_expires := (app.rental_offer(q.id, q.lister_id, p_start, p_end, p_price, null) ->> 'expires_at')::timestamptz;
    select jsonb_build_object('start_date', x.start_date, 'end_date', x.end_date, 'days', coalesce(x.billable_days, x.days), 'rental_cents', x.subtotal_cents - x.addons_cents, 'addons_cents', x.addons_cents, 'delivery_cents', x.handoff_cents, 'fee_cents', x.renter_fee_cents, 'tax_cents', x.tax_cents, 'tip_cents', x.tip_cents, 'discount_cents', x.discount_cents,
      'total_cents', x.total_cents, 'deposit_cents', x.deposit_cents, 'keep_cents', x.lister_earnings_cents, 'currency', x.currency, 'expires_at', v_expires) into v from app.rent_request x where x.id = q.id;
    raise exception using errcode = 'AJ001', message = 'taken back';
  exception when sqlstate 'AJ001' then null; when sqlstate 'P0001' then return jsonb_build_object('problem', sqlerrm);
  end;
  return v;
end $$;
create function app.quote_guard(q app.rent_request, p_start date, p_end date, p_price integer) returns text language plpgsql stable security definer set search_path = 'app', 'pg_temp' as $$
declare l app.listing; v_list integer;
begin
  if p_price is null or current_setting('app.staff_role', true) = 'admin' then return null; end if;
  select * into l from app.listing where id = q.listing_id;
  v_list := (app.quote(l, p_start, p_end, q.units) ->> 'subtotal_cents')::integer;
  if (v_list - p_price)::bigint * 100 <= v_list::bigint * coalesce(app.setting_int('price_drop_max_pct'), 30) then return null; end if;
  return format('That is $%s below $%s, the price of the listing for these days. More than %s percent off needs an Admin. Check the amount or ask one.', app.dollars(v_list - p_price), app.dollars(v_list), coalesce(app.setting_int('price_drop_max_pct'), 30));
end $$;
create function app.d_request_quote(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request := app.sales_request(p); d app.staff_draft; w jsonb; l app.listing; t jsonb; v_start date; v_end date; v_price integer; v_why text; v_bad boolean := false;
begin
  if q.status not in ('new', 'needs_info', 'offered') then raise exception 'This request is past the offer. Change the days or the price on its page.' using errcode = 'P0001'; end if;
  select * into d from app.staff_draft where staff_id = app.me() and kind = 'quote' and closed_at is null and data ->> 'request_id' = q.id::text order by updated_at desc limit 1;
  w := coalesce(d.data, '{}') || jsonb_strip_nulls(p);
  select * into l from app.listing where id = q.listing_id;
  begin
    v_start := coalesce(nullif(w ->> 'start', '')::date, q.start_date); v_end := coalesce(nullif(w ->> 'end', '')::date, q.end_date); v_price := app.cents_of(w ->> 'price');
  exception when others then v_bad := true; end;
  t := case when v_bad then jsonb_build_object('problem', 'Check the days and the price.') else app.quote_try(q, v_start, v_end, v_price) end;
  if not v_bad and v_end >= v_start then v_why := app.quote_guard(q, v_start, v_end, v_price); end if;
  if v_why is not null and not t ? 'problem' then t := jsonb_build_object('problem', v_why); end if;
  return jsonb_build_object('number', q.number, 'title', l.title, 'hourly', q.start_at is not null, 'again', q.status = 'offered', 'asked', jsonb_build_object('start_date', q.start_date, 'end_date', q.end_date, 'rental_cents', q.subtotal_cents - q.addons_cents, 'total_cents', q.total_cents, 'currency', q.currency),
    'form', jsonb_build_object('start', coalesce(w ->> 'start', v_start::text), 'end', coalesce(w ->> 'end', v_end::text), 'price', w ->> 'price', 'note', w ->> 'note', 'agreed', w ->> 'agreed'), 'draft_id', d.id, 'saved_at', d.updated_at, 'quote', t,
    'lines', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key', x.key, 'label', x.label, 'done', x.done, 'hint', case when not x.done then x.hint end, 'optional', x.optional, 'who', case when not x.done then x.who end)) order by x.o) from (values
      (1, 'days', 'The days and the price work', not t ? 'problem', t ->> 'problem', false, null),
      (2, 'agreed', 'The lister agreed', length(btrim(coalesce(w ->> 'agreed', ''))) >= 5, 'Write who agreed, and how, before you send it.', false, 'the lister'),
      (3, 'email', 'The renter gets our emails', app.email_stopped((select email from app.account where id = q.renter_id)) is null, 'No email reaches them. Call them: the offer is on their rental page.', true, 'the renter'),
      (4, 'place', case q.handoff when 'pickup' then 'Pickup address' else 'Address to bring it to' end, nullif(btrim(case q.handoff when 'pickup' then l.pickup_address else q.handoff_address end), '') is not null, case q.handoff when 'pickup' then 'The lister adds it to the listing.' else 'Ask for it in the messages.' end, true, case q.handoff when 'pickup' then 'the lister' else 'the renter' end),
      (5, 'id', 'ID checked', app.id_ok_until(q.renter_id, coalesce(v_end, q.end_date)) or not app.setting_bool('id_check_on'), 'They add it under My ID before they pay.', true, 'the renter'),
      (6, 'calendar', 'The lister''s other calendar is read', not app.calendar_unread(l), 'It cannot be read now. Ask the lister if the days are really available.', true, 'the lister')) x (o, key, label, done, hint, optional, who)));
end $$;
create function app.d_request_offer(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request := app.sales_request(p); v jsonb; v_agreed text := btrim(left(coalesce(p ->> 'agreed', ''), 300)); v_note text := nullif(btrim(left(coalesce(p ->> 'note', ''), 2000)), ''); v_price integer := app.cents_of(p ->> 'price'); v_why text; v_start date; v_end date; v_msg bigint;
begin
  if length(v_agreed) < 5 then raise exception 'Write who agreed for the lister, and how.' using errcode = 'P0001'; end if;
  perform app.staff_words_check(v_note);
  v_start := coalesce(nullif(p ->> 'start', '')::date, q.start_date); v_end := coalesce(nullif(p ->> 'end', '')::date, q.end_date);
  if v_end >= v_start then v_why := app.quote_guard(q, v_start, v_end, v_price); end if;
  if v_why is not null then raise exception '%', v_why using errcode = 'P0001'; end if;
  v_msg := coalesce((select max(id) from app.rent_request_message), 0);
  v := app.rental_offer(q.id, q.lister_id, v_start, v_end, v_price, v_note);
  update app.rent_request_message set from_role = 'staff', author = app.me() where request_id = q.id and id > v_msg and from_role = 'lister';
  update app.rent_request set answered_by = 'staff', assignee_staff_id = coalesce(assignee_staff_id, app.me()) where id = q.id;
  insert into app.rent_request_message (request_id, from_role, body, staff_only, author) values (q.id, 'staff', 'Quote sent: $' || app.dollars((v ->> 'total_cents')::bigint) || ' in all. Agreed for the lister: ' || v_agreed, true, app.me());
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'rental.quoted', q.id::text, jsonb_build_object('number', q.number, 'total_cents', v -> 'total_cents', 'agreed', v_agreed));
  update app.staff_draft set closed_at = now() where staff_id = app.me() and kind = 'quote' and closed_at is null and data ->> 'request_id' = q.id::text;
  return jsonb_build_object('total_cents', v -> 'total_cents', 'currency', q.currency, 'notices', jsonb_build_array(
    jsonb_build_object('code', 'rent_offer_ready', 'to', jsonb_build_array(v ->> 'renter_email'), 'data', v),
    app.rental_note('lister_price_changed', (select x from app.rent_request x where x.id = q.id), q.lister_id, jsonb_build_object('offer', true, 'old_start', q.start_date, 'old_end', q.end_date, 'old_earnings_cents', q.lister_earnings_cents, 'lister_earnings_cents', (select lister_earnings_cents from app.rent_request where id = q.id)))));
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Check the days.' using errcode = 'P0001';
end $$;

-- ---- a step put right: an earlier time, a step skipped or taken back, always with a reason, and nobody is told
/* the phone alert of a booked rental stays quiet while a step is taken back */
select pg_temp.patch_fn('app.push_on_request()'::regprocedure, 'begin
', $b$begin
  if current_setting('app.quiet_step', true) = 'on' then return new; end if;
$b$);
-- an item that was back days ago and is written down today: the days to open a claim count from today
select pg_temp.patch_fn('app.claim_window(app.rent_request,boolean)'::regprocedure, $a$q.status = 'returned' and q.returned_at >$a$, $b$q.status = 'returned' and coalesce(q.returned_noted_at, q.returned_at) >$b$);
select pg_temp.patch_fn('app.claim_window(app.rent_request,boolean)'::regprocedure, $a$q.status in ('returned', 'closed') and q.returned_at >$a$, $b$q.status in ('returned', 'closed') and coalesce(q.returned_noted_at, q.returned_at) >$b$);
-- and so do the days a deposit is kept where charges arrive late
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, 'coalesce(q.returned_at, q.closed_at) <', 'coalesce(q.returned_noted_at, q.returned_at, q.closed_at) <');
select pg_temp.patch_fn('app.api_tick_rentals(jsonb)'::regprocedure, 'q.returned_at < now() - make_interval', 'coalesce(q.returned_noted_at, q.returned_at) < now() - make_interval');
select pg_temp.patch_fn('app.api_claim_view(jsonb)'::regprocedure, 'q.returned_at <= now() - make_interval', 'coalesce(q.returned_noted_at, q.returned_at) <= now() - make_interval');
create function app.d_request_step(p jsonb) returns jsonb language plpgsql security definer set search_path = 'app', 'pg_temp' as $$
declare q app.rent_request; n app.rent_request; v_step text := p ->> 'step'; v_why text := btrim(left(coalesce(p ->> 'reason', ''), 500)); v_at timestamptz; v_said text;
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') for update;
  if q.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if length(v_why) < 5 then raise exception 'Write why you put this right. It stays with the rental.' using errcode = 'P0001'; end if;
  if q.status not in ('confirmed', 'active', 'returned') then raise exception '%', case when q.status = 'closed' then 'This rental is finished and its money is settled, so its steps stay as they are.' else 'The steps of a rental start once it is booked.' end using errcode = 'P0001'; end if;
  v_at := coalesce(nullif(p ->> 'at', '')::timestamptz, now());
  if v_step in ('picked_up', 'returned') and v_at > now() + interval '1 minute' then raise exception 'Choose a time that has passed.' using errcode = 'P0001'; end if;
  if v_step in ('picked_up', 'returned') and v_at < q.created_at then raise exception 'That is before the renter asked for it. Check the day.' using errcode = 'P0001'; end if;
  if v_step in ('picked_up', 'returned') and q.start_date > app.toronto_today() + 1 then raise exception 'This rental starts on %. It cannot be picked up before.', to_char(q.start_date, 'FMMonth FMDD') using errcode = 'P0001'; end if;
  if (v_step = 'picked_up' or v_step = 'returned' and q.picked_up_at is null) and (v_at at time zone 'America/Toronto')::date < q.start_date - 1 then raise exception 'That is more than a day before the rental starts, on %. Check the day, or change the days of the rental first.', to_char(q.start_date, 'FMMonth FMDD') using errcode = 'P0001'; end if;
  if v_step in ('undo_picked_up', 'undo_returned') and exists (select from app.claim c where c.request_id = q.id and c.status in ('open', 'approved', 'charged')) then raise exception 'There is a claim on this rental. Settle it first, then take the step back.' using errcode = 'P0001'; end if;
  n := q;
  case v_step
    when 'picked_up' then
      if q.status = 'returned' and v_at > q.returned_at then raise exception 'The pickup cannot be after the return.' using errcode = 'P0001'; end if;
      n.picked_up_at := v_at; if q.status = 'confirmed' then n.status := 'active'; end if; v_said := 'Picked up';
    when 'returned' then
      n.picked_up_at := coalesce(q.picked_up_at, least(app.rental_starts(q), v_at));
      if v_at < n.picked_up_at then raise exception 'The return cannot be before the pickup. Put the pickup right first.' using errcode = 'P0001'; end if;
      n.returned_at := v_at; n.status := 'returned'; n.returned_noted_at := coalesce(q.returned_noted_at, case when q.status = 'returned' then q.returned_at end, now()); v_said := 'Returned';
    when 'undo_picked_up' then
      if q.status <> 'active' then raise exception 'Only an item that is out can go back to not picked up.' using errcode = 'P0001'; end if;
      n.picked_up_at := null; n.status := 'confirmed'; v_said := 'Not picked up after all';
    when 'undo_returned' then
      if q.status <> 'returned' then raise exception 'Only an item that is back can go back to still out.' using errcode = 'P0001'; end if;
      if q.payout_id is not null then raise exception 'The lister was already paid for this rental. Ask an Admin.' using errcode = 'P0001'; end if;
      n.returned_at := null; n.returned_noted_at := null; n.status := 'active'; v_said := 'Still out after all';
    else raise exception 'Choose the step to put right.' using errcode = 'P0001';
  end case;
  perform set_config('app.quiet_step', 'on', true);
  -- an item that is out past its time: our team knows, so the first late reminder does not leave this minute. The final one keeps its hours
  update app.rent_request set status = n.status, picked_up_at = n.picked_up_at, returned_at = n.returned_at, returned_noted_at = n.returned_noted_at,
      late_first_at = case when n.status = 'active' and app.rental_due(q) < now() then coalesce(late_first_at, now()) else late_first_at end where id = q.id;
  perform set_config('app.quiet_step', '', true);
  insert into app.rent_request_message (request_id, from_role, body, staff_only, author) values (q.id, 'staff', left('Step put right: ' || v_said || case when v_step in ('picked_up', 'returned') then ', ' || to_char(v_at at time zone 'America/Toronto', 'FMMonth FMDD, FMHH12:MI ') || case when extract(hour from v_at at time zone 'America/Toronto') < 12 then 'a.m.' else 'p.m.' end else '.' end || ' Nobody was emailed. Why: ' || v_why, 2000), true, app.me());
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'rental.step', q.id::text, jsonb_build_object('number', q.number, 'step', v_step, 'reason', v_why,
    'before', jsonb_build_object('status', q.status, 'picked_up_at', q.picked_up_at, 'returned_at', q.returned_at), 'after', jsonb_build_object('status', n.status, 'picked_up_at', n.picked_up_at, 'returned_at', n.returned_at)));
  perform app.live_bump(array['requests']);
  return jsonb_build_object('ok', true, 'status', n.status);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Choose the day and the time.' using errcode = 'P0001';
end $$;
-- a step marked the usual way again has no earlier note
select pg_temp.patch_fn('app.rental_mark(uuid,text,uuid,text)'::regprocedure, $a$set status = 'returned', returned_at = now()$a$, $b$set status = 'returned', returned_at = now(), returned_noted_at = null$b$);

-- ---- rights
insert into app.api_allow (name) values ('change_view'), ('change_price'), ('change_propose'), ('change_answer');
insert into app.door_allow (call, name) values ('staff_read', 'request_quote'), ('ops_do', 'request_offer'), ('ops_do', 'request_propose'), ('ops_do', 'request_propose_end'), ('ops_do', 'request_extend'), ('ops_do', 'request_collect'), ('ops_do', 'request_step');
insert into app.door_role (name, roles) values ('request_quote', '{support,trust_safety,marketing}'), ('request_offer', '{support,trust_safety,marketing}'), ('request_propose', '{support,trust_safety,marketing}'), ('request_propose_end', '{support,trust_safety,marketing}'), ('request_extend', '{support,trust_safety,marketing}'),
  ('request_collect', '{support,trust_safety,finance,marketing}'), ('request_step', '{support,trust_safety}'),
  -- with Marketing added
  ('requests', '{support,trust_safety,finance,marketing}'), ('request', '{support,trust_safety,finance,marketing}'), ('request_more', '{support,trust_safety,finance,marketing}') on conflict (name) do update set roles = excluded.roles;
insert into app.door_area (name, area) select x, 'rentals' from unnest(array['request_quote', 'request_offer', 'request_propose', 'request_propose_end', 'request_extend', 'request_collect', 'request_step']) x;
do $$
declare f regprocedure;
begin
  foreach f in array array['app.d_request_change(jsonb)', 'app.request_change_do(jsonb)', 'app.change_try(jsonb)', 'app.proposal_note(app.rental_proposal, text, text, jsonb)', 'app.proposal_over(app.rental_proposal)', 'app.rental_propose(uuid, text, uuid, jsonb)', 'app.proposal_answer(uuid, text, uuid, boolean)', 'app.rental_proposal_over()', 'app.proposals_due(timestamptz)',
    'app.proposal_json(app.rental_proposal, text)', 'app.proposals_json(uuid, text)', 'app.api_change_view(jsonb)', 'app.api_change_price(jsonb)', 'app.api_change_propose(jsonb)', 'app.api_change_answer(jsonb)', 'app.sales_may(app.rent_request)', 'app.sales_request(jsonb)',
    'app.d_request_propose(jsonb)', 'app.d_request_propose_end(jsonb)', 'app.d_request_extend(jsonb)', 'app.d_request_collect(jsonb)', 'app.quote_try(app.rent_request, date, date, integer)', 'app.quote_guard(app.rent_request, date, date, integer)', 'app.d_request_quote(jsonb)', 'app.d_request_offer(jsonb)', 'app.d_request_step(jsonb)']::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
update app.schema_marker set version = 289, applied_at = now();
