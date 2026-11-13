-- Staff: hub single sign-on bookkeeping, the door's allow-list for the Ajar roles (admin, support, trust_safety, finance,
-- marketing) and the read models behind the hub contract (/internal/v1, orders kind rental).
alter table app.staff add column functions text[] not null default '{}', add column mv integer not null default 1, add column last_active_at timestamptz;
create table app.idempotency (key text primary key, answer jsonb not null, at timestamptz not null default now());
alter table app.idempotency enable row level security;
revoke all on app.idempotency from public, anon, authenticated;
alter table app.rent_request_message add column author uuid references app.staff (id) on delete set null;

create function app.api_health(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('db_schema', (select version from app.schema_marker)) $$;
create function app.api_jti(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  select jsonb_build_object('fresh', app.sso_jti_remember(p ->> 'jti', (p ->> 'expires')::timestamptz)) $$;
-- A verified hub assertion signs a person in: the row follows the hub (role, name), and an ended person stays out.
create function app.api_staff_signin(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare s app.staff;
begin
  insert into app.staff as t (id, email, name, role, owner, functions, mv, last_sign_in_at, last_active_at)
  values (app.uuid_of(p, 'sub'), lower(p ->> 'email'), p ->> 'name', p ->> 'role', coalesce((p ->> 'owner')::boolean, false), coalesce(array(select jsonb_array_elements_text(p -> 'functions')), '{}'), coalesce((p ->> 'mv')::integer, 1), now(), now())
  on conflict (id) do update set email = excluded.email, name = excluded.name, role = excluded.role, owner = excluded.owner, functions = excluded.functions, mv = excluded.mv, last_sign_in_at = now(), last_active_at = now()
  returning * into s;
  if not s.active then raise exception 'You do not have access.' using errcode = '42501'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (s.id::text, 'sign_in', 'sso', jsonb_build_object('sid', p ->> 'sid', 'role', s.role));
  return jsonb_build_object('id', s.id, 'role', s.role, 'name', s.name);
end $$;
create function app.api_staff_gate(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  with t as (update app.staff set last_active_at = now() where id = app.uuid_of(p, 'staff_id') and (last_active_at is null or last_active_at < now() - interval '1 minute') returning 1)
  select jsonb_build_object(
    'revoked', exists (select 1 from app.revoked_sessions where sid = p ->> 'sid' or sid = 'staff:' || (p ->> 'staff_id')),
    'active', coalesce((select active from app.staff where id = app.uuid_of(p, 'staff_id')), false),
    'role', (select role from app.staff where id = app.uuid_of(p, 'staff_id')), 'name', (select name from app.staff where id = app.uuid_of(p, 'staff_id')),
    'owner', coalesce((select owner from app.staff where id = app.uuid_of(p, 'staff_id')), false), 'touched', (select count(*) from t)) $$;

-- ------------------------------------------------------------------ door: reads
create function app.me() returns uuid language sql stable as $$ select nullif(current_setting('app.staff_id', true), '')::uuid $$;
create function app.role_in(variadic p text[]) returns boolean language sql stable as $$ select current_setting('app.staff_role', true) = any (p) $$;
create function app.need_role(variadic p text[]) returns void language plpgsql stable as $$
begin if not (current_setting('app.staff_role', true) = any (p)) then raise exception 'Your role cannot do this.' using errcode = '42501'; end if; end $$;

create function app.d_overview(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object(
    'requests_new', (select count(*) from app.rent_request where status in ('new', 'needs_info')),
    'requests_accepted', (select count(*) from app.rent_request where status = 'accepted'),
    'listings_review', (select count(*) from app.listing where status = 'review'),
    'listers_pending', (select count(*) from app.account where lister_status = 'pending'),
    'leads_new', (select count(*) from app.lead where status = 'new'),
    'todos_open', (select count(*) from app.todo where done_at is null and (snoozed_until is null or snoozed_until < now())),
    'alerts_unread', (select count(*) from app.alert where staff_id = app.me() and read_at is null),
    'listings_live', (select count(*) from app.listing where status = 'published'),
    'accounts_7d', (select count(*) from app.account where created_at > now() - interval '7 days'),
    'visitors_24h', (select count(distinct visitor) from app.visitor_signal where at > now() - interval '1 day'),
    'owner_steps_open', (select count(*) from app.owner_step where done_at is null)) $$;

create function app.request_staff_json(q app.rent_request) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('id', q.id, 'number', q.number, 'status', q.status, 'start_date', q.start_date, 'end_date', q.end_date, 'days', q.days, 'subtotal_cents', q.subtotal_cents, 'currency', q.currency,
    'payment_mode', q.payment_mode, 'created_at', q.created_at, 'answered_at', q.answered_at, 'answered_by', q.answered_by, 'assignee_staff_id', q.assignee_staff_id,
    'title', l.title, 'slug', l.slug, 'renter', jsonb_build_object('id', r.id, 'name', r.name, 'email', r.email, 'phone', r.phone), 'lister', jsonb_build_object('id', o.id, 'name', o.name, 'email', o.email, 'phone', o.phone))
  from app.listing l, app.account r, app.account o where l.id = q.listing_id and r.id = q.renter_id and o.id = q.lister_id $$;
create function app.d_requests(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(app.request_staff_json(q) order by q.created_at desc), '[]'::jsonb) from (
    select * from app.rent_request where (nullif(p ->> 'status', '') is null and status in ('new', 'needs_info', 'accepted', 'confirmed') or status = p ->> 'status') order by created_at desc limit 200) q $$;
create function app.d_request(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select app.request_staff_json(q) || jsonb_build_object('messages', (select coalesce(jsonb_agg(jsonb_build_object('from', from_role, 'body', body, 'at', at, 'staff_only', staff_only) order by at), '[]'::jsonb) from app.rent_request_message where request_id = q.id))
  from app.rent_request q where q.id = app.uuid_of(p, 'id') $$;
create function app.d_listings(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(app.listing_card(l) || jsonb_build_object('review_reason', l.review_reason, 'description', l.description, 'rules', l.rules, 'updated_at', l.updated_at, 'lister', a.name, 'lister_id', a.id, 'lister_status', a.lister_status,
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('key', storage_key, 'alt', alt) order by sort, created_at), '[]'::jsonb) from app.listing_photo where listing_id = l.id and status = 'ready')) order by l.updated_at desc), '[]'::jsonb)
  from (select * from app.listing where status = coalesce(nullif(p ->> 'status', ''), 'review') order by updated_at desc limit 200) l join app.account a on a.id = l.account_id $$;
create function app.d_listers(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'email', email, 'phone', phone, 'lister_type', lister_type, 'lister_status', lister_status, 'answers', lister_answers, 'verified', email_verified_at is not null, 'created_at', created_at,
    'listings', (select count(*) from app.listing l where l.account_id = a.id and l.status <> 'archived')) order by updated_at desc), '[]'::jsonb)
  from (select * from app.account where lister_status = coalesce(nullif(p ->> 'status', ''), 'pending') order by updated_at desc limit 200) a $$;
create function app.d_leads(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'created_at', created_at, 'status', status, 'source', source, 'form', form, 'name', name, 'email', email, 'phone', phone, 'message', message, 'owner_id', owner_id,
    'owner', (select name from app.staff s where s.id = l.owner_id), 'next_step', next_step, 'last_contact_at', last_contact_at) order by created_at desc), '[]'::jsonb)
  from (select * from app.lead where (nullif(p ->> 'status', '') is null and status in ('new', 'contacted', 'qualified', 'quoted')) or status = p ->> 'status' order by created_at desc limit 200) l $$;
create function app.d_lead(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select to_jsonb(l) - 'dedupe' - 'visitor' || jsonb_build_object('notes', (select coalesce(jsonb_agg(jsonb_build_object('at', n.at, 'body', n.body, 'author', (select name from app.staff s where s.id = n.author)) order by n.at desc), '[]'::jsonb) from app.lead_note n where n.lead_id = l.id),
    'staff', (select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from app.staff where active))
  from app.lead l where l.id = app.uuid_of(p, 'id') $$;
create function app.d_todos(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'kind', kind, 'priority', priority, 'due', due, 'url', url, 'role', role, 'created_at', created_at, 'snoozed_until', snoozed_until, 'assignee', (select name from app.staff s where s.id = t.assignee_staff_id)) order by priority, created_at desc), '[]'::jsonb)
  from (select * from app.todo where done_at is null order by priority, created_at desc limit 300) t $$;
create function app.d_alerts(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'code', code, 'tier', tier, 'title', title, 'body', body, 'url', url, 'created_at', created_at, 'read_at', read_at) order by created_at desc), '[]'::jsonb)
  from (select * from app.alert where staff_id = app.me() order by created_at desc limit 100) a $$;
create function app.d_activity(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'kind', kind, 'summary', summary, 'url', url, 'actor', (select name from app.staff s where s.id = a.actor_staff_id)) order by at desc), '[]'::jsonb)
  from (select * from app.activity order by at desc limit 200) a $$;
create function app.d_visitors(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(to_jsonb(v) order by v.last_at desc), '[]'::jsonb) from (
    select left(visitor, 8) as visitor, count(*) as events, count(*) filter (where kind = 'page_view') as pages, max(at) as last_at, (array_agg(path order by at desc))[1] as last_path,
           (array_agg(referrer order by at) filter (where referrer is not null))[1] as came_from, array_agg(distinct kind) as kinds
    from app.visitor_signal where at > now() - interval '1 day' group by visitor order by max(at) desc limit 200) v $$;
create function app.d_accounts(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'email', email, 'phone', phone, 'lister_status', lister_status, 'verified', email_verified_at is not null, 'suspended', suspended_at is not null, 'created_at', created_at) order by created_at desc), '[]'::jsonb)
  from (select * from app.account where nullif(btrim(coalesce(p ->> 'q', '')), '') is null or name ilike '%' || (p ->> 'q') || '%' or email ilike '%' || (p ->> 'q') || '%' or phone = p ->> 'q' order by created_at desc limit 200) a $$;
create function app.d_account(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select app.account_json(a) || jsonb_build_object('created_at', a.created_at, 'suspended_reason', a.suspended_reason,
    'listings', (select coalesce(jsonb_agg(app.listing_card(l) order by l.updated_at desc), '[]'::jsonb) from app.listing l where l.account_id = a.id),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'status', q.status, 'as', case when q.renter_id = a.id then 'renter' else 'lister' end, 'created_at', q.created_at) order by q.created_at desc), '[]'::jsonb) from app.rent_request q where a.id in (q.renter_id, q.lister_id)))
  from app.account a where a.id = app.uuid_of(p, 'id') $$;
-- Call scripts with the policy numbers filled from settings ({{key}} tokens).
create function app.d_scripts(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app as $$
declare v text; s record;
begin
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'code', code, 'title', title, 'body', body) order by kind desc, title), '[]'::jsonb)::text into v from app.call_script where brand_id = 'ajar' or brand_id is null;
  for s in select key, value #>> '{}' as val from app.setting where position('{{' || key || '}}' in v) > 0 loop v := replace(v, '{{' || s.key || '}}', s.val); end loop;
  return v::jsonb;
end $$;
create function app.d_settings(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_agg(jsonb_build_object('key', key, 'value', value, 'label', label, 'grp', grp, 'is_public', is_public) order by grp, key) from app.setting $$;
create function app.d_lister_fields(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(to_jsonb(f) order by f.sort, f.key), '[]'::jsonb) from app.lister_field f $$;
create function app.d_categories(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_agg(to_jsonb(c) order by c.sort) from app.category c $$;
create function app.d_owner_steps(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(to_jsonb(o) order by o.sort), '[]'::jsonb) from app.owner_step o $$;
create function app.d_audit(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'actor', coalesce((select name from app.staff s where s.id::text = a.actor), a.actor), 'action', action, 'subject', subject) order by at desc), '[]'::jsonb)
  from (select * from app.audit_log order by at desc limit 300) a $$;
create function app.d_staff(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'role', role, 'active', active, 'owner', owner, 'last_active_at', last_active_at) order by name), '[]'::jsonb) from app.staff $$;
create function app.d_prizes(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('prizes', (select jsonb_agg(to_jsonb(z) order by z.id) from app.game_prize z), 'plays_7d', (select count(*) from app.game_play where drawn_at > now() - interval '7 days'), 'claims_7d', (select count(*) from app.game_play where claimed_at > now() - interval '7 days')) $$;

-- ------------------------------------------------------------------ door: writes
create function app.d_request_answer(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin perform app.need_role('admin', 'support', 'trust_safety');
  return app.rent_request_answer(app.uuid_of(p, 'id'), 'staff', app.me(), p ->> 'action', p ->> 'note'); end $$;
create function app.d_request_confirm(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin perform app.need_role('admin', 'support', 'trust_safety'); return app.rent_request_confirm(app.uuid_of(p, 'id')); end $$;
create function app.d_order_note(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin
  if length(btrim(coalesce(p ->> 'text', ''))) = 0 or length(p ->> 'text') > 2000 then raise exception 'Write a note of up to 2,000 characters.' using errcode = 'P0001'; end if;
  insert into app.rent_request_message (request_id, from_role, body, staff_only, author) values (app.uuid_of(p, 'id'), 'staff', btrim(p ->> 'text'), true, app.me());
  return jsonb_build_object('ok', true);
exception when foreign_key_violation or not_null_violation then raise exception 'That request was not found.' using errcode = 'P0001';
end $$;
create function app.d_listing_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin perform app.need_role('admin', 'support', 'trust_safety'); return app.listing_decide(app.uuid_of(p, 'id'), (p ->> 'approve')::boolean, p ->> 'note'); end $$;
create function app.d_lister_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin perform app.need_role('admin', 'support', 'trust_safety'); return app.lister_decide(app.uuid_of(p, 'id'), (p ->> 'approve')::boolean); end $$;
create function app.d_account_suspend(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin perform app.need_role('admin', 'trust_safety'); perform app.account_suspend(app.uuid_of(p, 'id'), p ->> 'reason', coalesce((p ->> 'on')::boolean, true)); return jsonb_build_object('ok', true); end $$;
create function app.d_lead_assign(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
declare v uuid := coalesce(app.uuid_of(p, 'staff_id'), app.me());
begin
  if not exists (select 1 from app.staff where id = v and active) then raise exception 'That person does not hold a role here.' using errcode = 'P0001'; end if;
  update app.lead set owner_id = v, updated_at = now() where id = app.uuid_of(p, 'id');
  if not found then raise exception 'That lead was not found.' using errcode = 'P0001'; end if;
  update app.alert set read_at = now() where code = 'lead_unassigned' and url = '/staff/leads/' || (p ->> 'id') and read_at is null;
  perform app.live_bump(array['leads', 'alerts']);
  return jsonb_build_object('ok', true);
end $$;
create function app.d_lead_status(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin
  if not (p ->> 'status' = any (array['new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'spam'])) then raise exception 'Choose a status from the list.' using errcode = 'P0001'; end if;
  update app.lead set status = p ->> 'status', last_contact_at = case when p ->> 'status' = 'contacted' then now() else last_contact_at end, next_step = coalesce(nullif(left(p ->> 'next_step', 200), ''), next_step), updated_at = now() where id = app.uuid_of(p, 'id');
  if not found then raise exception 'That lead was not found.' using errcode = 'P0001'; end if;
  perform app.live_bump(array['leads']);
  return jsonb_build_object('ok', true);
end $$;
create function app.d_lead_note(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin
  if length(btrim(coalesce(p ->> 'text', ''))) = 0 or length(p ->> 'text') > 2000 then raise exception 'Write a note of up to 2,000 characters.' using errcode = 'P0001'; end if;
  insert into app.lead_note (lead_id, body, author) values (app.uuid_of(p, 'id'), btrim(p ->> 'text'), app.me());
  update app.lead set last_contact_at = now(), updated_at = now() where id = app.uuid_of(p, 'id');
  return jsonb_build_object('ok', true);
exception when foreign_key_violation or not_null_violation then raise exception 'That lead was not found.' using errcode = 'P0001';
end $$;
create function app.d_todo_close(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
declare t app.todo;
begin
  select * into t from app.todo where id = app.uuid_of(p, 'id');
  if t.id is null then raise exception 'That to-do was not found.' using errcode = 'P0001'; end if;
  -- a to-do that closes itself stays open while its condition holds
  if t.kind = 'listing_review' and exists (select 1 from app.listing where 'listing:' || id = t.subject and status = 'review')
     or t.kind = 'lister_review' and exists (select 1 from app.account where 'lister:' || id = t.subject and lister_status = 'pending')
     or t.kind = 'rent_request' and exists (select 1 from app.rent_request where 'request:' || id = t.subject and status in ('new', 'needs_info', 'accepted')) then
    raise exception 'This to-do closes by itself when the work is done.' using errcode = '23P01';
  end if;
  update app.todo set done_at = coalesce(done_at, now()) where id = t.id;
  return jsonb_build_object('ok', true);
end $$;
create function app.d_todo_assign(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin
  if not exists (select 1 from app.staff where id = app.uuid_of(p, 'staff_id') and active) then raise exception 'That person does not hold a role here.' using errcode = 'P0001'; end if;
  update app.todo set assignee_staff_id = app.uuid_of(p, 'staff_id') where id = app.uuid_of(p, 'id');
  if not found then raise exception 'That to-do was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;
create function app.d_todo_snooze(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
declare v timestamptz := (p ->> 'until')::timestamptz;
begin
  if v is null or v > now() + interval '7 days' or v < now() then raise exception 'Snooze for up to 7 days.' using errcode = 'P0001'; end if;
  update app.todo set snoozed_until = v where id = app.uuid_of(p, 'id');
  if not found then raise exception 'That to-do was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Snooze for up to 7 days.' using errcode = 'P0001';
end $$;
create function app.d_alert_read(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  with u as (update app.alert set read_at = now() where staff_id = app.me() and read_at is null and (app.uuid_of(p, 'id') is null or id = app.uuid_of(p, 'id')) returning 1) select jsonb_build_object('n', (select count(*) from u)) $$;
create function app.d_setting_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
declare old jsonb;
begin
  select value into old from app.setting where key = p ->> 'key';
  if old is null then raise exception 'That setting was not found.' using errcode = 'P0001'; end if;
  if jsonb_typeof(old) is distinct from jsonb_typeof(p -> 'value') then raise exception 'That value has the wrong form for this setting.' using errcode = 'P0001'; end if;
  update app.setting set value = p -> 'value', updated_at = now() where key = p ->> 'key';
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'setting_set', p ->> 'key', jsonb_build_object('from', old, 'to', p -> 'value'));
  perform app.live_bump(array['settings', 'listings']);
  return jsonb_build_object('ok', true);
end $$;
create function app.d_lister_field_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin
  if coalesce((p ->> 'remove')::boolean, false) then delete from app.lister_field where key = p ->> 'key' and key <> 'phone'; return jsonb_build_object('ok', true); end if;
  if length(btrim(coalesce(p ->> 'label', ''))) = 0 then raise exception 'Give the field a label.' using errcode = 'P0001'; end if;
  insert into app.lister_field (key, label, help, kind, lister_type, state, sort)
  values (coalesce(nullif(p ->> 'key', ''), left(regexp_replace(lower(btrim(p ->> 'label')), '[^a-z0-9]+', '_', 'g'), 40)), btrim(p ->> 'label'), nullif(btrim(coalesce(p ->> 'help', '')), ''), coalesce(nullif(p ->> 'kind', ''), 'text'),
          coalesce(nullif(p ->> 'lister_type', ''), 'all'), coalesce(nullif(p ->> 'state', ''), 'optional'), coalesce((p ->> 'sort')::integer, 100))
  on conflict (key) do update set label = excluded.label, help = excluded.help, lister_type = excluded.lister_type, state = excluded.state, sort = excluded.sort;
  return jsonb_build_object('ok', true);
exception when check_violation then raise exception 'Use letters for the field name, and choose the type and state from the lists.' using errcode = 'P0001';
end $$;
create function app.d_category_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin
  update app.category set requires_approval = coalesce((p ->> 'requires_approval')::boolean, requires_approval), deposit_cents = coalesce((p ->> 'deposit_cents')::integer, deposit_cents), active = coalesce((p ->> 'active')::boolean, active) where id = p ->> 'id';
  if not found then raise exception 'That category was not found.' using errcode = 'P0001'; end if;
  perform app.live_bump(array['settings', 'listings']);
  return jsonb_build_object('ok', true);
end $$;
create function app.d_owner_step_done(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  with u as (update app.owner_step set done_at = case when coalesce((p ->> 'on')::boolean, true) then now() end where code = p ->> 'code' returning 1) select jsonb_build_object('ok', exists (select 1 from u)) $$;
create function app.d_prize_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app as $$
begin
  update app.game_prize set weight = coalesce((p ->> 'weight')::integer, weight), active = coalesce((p ->> 'active')::boolean, active) where id = p ->> 'id';
  if not found then raise exception 'That prize was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- The door, with the allow-list for this business. A name runs only when it is on the list for that call.
create or replace function app.door(p_staff uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = app, public as $$
declare
  v_role text; v_owner boolean; v_write boolean := p_call like '%\_do'; v_tier text := split_part(p_call, '_', 1); v_name text := replace(coalesce(p_name, ''), '.', '_'); v_ok boolean; v jsonb;
begin
  select role, owner into v_role, v_owner from app.staff where id = p_staff and active;
  if v_role is null then raise exception 'You do not have access.' using errcode = '42501'; end if;
  if p_aal is distinct from 'aal2' then raise exception 'Confirm your second step to continue.' using errcode = '42501'; end if;
  if v_owner then v_role := 'admin'; end if;
  if v_tier = 'admin' and v_role <> 'admin' then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  if v_role not in ('admin', 'support', 'trust_safety', 'finance', 'marketing') then raise exception 'You do not have access.' using errcode = '42501'; end if;
  perform set_config('app.staff_id', p_staff::text, true);
  perform set_config('app.staff_role', v_role, true);
  v_ok := case p_call
    when 'staff_read' then v_name = any (array['whoami', 'overview', 'requests', 'request', 'listings', 'listers', 'leads', 'lead', 'todos', 'alerts', 'activity', 'visitors', 'accounts', 'account', 'scripts'])
    when 'staff_do' then v_name = any (array['alert_read', 'lead_assign', 'lead_status', 'lead_note', 'todo_close', 'todo_assign', 'todo_snooze', 'order_note'])
    when 'ops_read' then false
    when 'ops_do' then v_name = any (array['request_answer', 'request_confirm', 'listing_decide', 'lister_decide', 'account_suspend', 'lead_assign', 'lead_status', 'lead_note', 'todo_close', 'todo_assign', 'todo_snooze', 'order_note'])
    when 'admin_read' then v_name = any (array['settings', 'lister_fields', 'categories', 'owner_steps', 'audit', 'staff', 'prizes'])
    when 'admin_do' then v_name = any (array['setting_set', 'lister_field_set', 'category_set', 'owner_step_done', 'prize_set'])
    else false end;
  if not coalesce(v_ok, false) then raise exception 'That action is not available.' using errcode = '42883'; end if;
  if v_write then insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, p_call, p_name, jsonb_build_object('keys', (select coalesce(jsonb_agg(k), '[]') from jsonb_object_keys(p) k), 'via', coalesce(p ->> '_via', 'portal'), 'target', p ->> 'id')); end if;
  if v_name = 'whoami' then return jsonb_build_object('id', p_staff, 'role', v_role, 'owner', v_owner, 'name', (select name from app.staff where id = p_staff)); end if;
  execute format('select app.%I($1)', 'd_' || v_name) using coalesce(p, '{}'::jsonb) into v;
  return v;
end $$;

-- ------------------------------------------------------------------ the hub contract read models
create function app.todo_row(t app.todo) returns jsonb language sql stable as $$
  select jsonb_build_object('id', t.id::text, 'kind', t.kind, 'title', t.title, 'detail', t.detail, 'priority', case t.priority when 1 then 'high' when 3 then 'low' else 'normal' end, 'due_at', t.due::timestamptz, 'role', t.role,
    'assignee_staff_id', t.assignee_staff_id::text, 'status', case when t.done_at is not null then 'closed' when t.snoozed_until > now() then 'snoozed' else 'open' end, 'url', t.url, 'opened_at', t.created_at, 'closed_at', t.done_at) $$;
create function app.alert_row(a app.alert) returns jsonb language sql stable as $$
  select jsonb_build_object('id', a.id::text, 'severity', a.tier, 'title', a.title, 'detail', a.body, 'role', null, 'url', a.url, 'raised_at', a.created_at, 'cleared_at', a.read_at) $$;
create function app.activity_row(a app.activity) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('id', a.id::text, 'at', a.at, 'actor_staff_id', a.actor_staff_id::text, 'actor_label', coalesce((select name from app.staff s where s.id = a.actor_staff_id), 'Ajar'), 'verb', a.verb, 'object_kind', a.object_kind,
    'object_id', a.object_id, 'summary', app.mask_contact(a.summary), 'url', a.url) $$;
create function app.status_group(p text) returns text language sql immutable as $$
  select case p when 'new' then 'new' when 'needs_info' then 'waiting' when 'accepted' then 'waiting' when 'confirmed' then 'active' else 'cancelled' end $$;
create function app.order_row(q app.rent_request) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object('id', q.id::text, 'kind', 'rental', 'number', q.number, 'status', q.status, 'status_group', app.status_group(q.status), 'placed_at', q.created_at,
    'starts_at', (q.start_date::timestamp at time zone 'America/Toronto'), 'ends_at', ((q.end_date + 1)::timestamp at time zone 'America/Toronto'), 'customer_id', q.renter_id::text,
    'customer_name', (select app.first_name(name) from app.account where id = q.renter_id), 'total_cents', q.subtotal_cents, 'paid_cents', 0,
    'balance_cents', case when q.status in ('accepted', 'confirmed') then q.subtotal_cents else 0 end, 'currency', q.currency, 'assignee_staff_id', q.assignee_staff_id::text, 'url', '/staff/requests/' || q.id) $$;
create function app.lead_row(l app.lead) returns jsonb language sql stable as $$
  select jsonb_build_object('id', l.id::text, 'created_at', l.created_at, 'status', l.status, 'source', l.source, 'name', l.name, 'has_email', l.email is not null, 'has_phone', l.phone is not null, 'assignee_staff_id', l.owner_id::text,
    'last_contact_at', l.last_contact_at, 'next_step', l.next_step, 'value_cents', null, 'currency', null, 'customer_id', l.account_id::text, 'url', '/staff/leads/' || l.id) $$;

create function app.api_int_todos(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(app.todo_row(t) order by t.created_at desc, t.id desc), '[]'::jsonb) from (
    select * from app.todo where (coalesce(p ->> 'status', 'open') <> 'open' or done_at is null) and (p ->> 'role' is null or role = p ->> 'role') and (app.uuid_of(p, 'assignee') is null or assignee_staff_id = app.uuid_of(p, 'assignee'))
      and (p ->> 'cursor_at' is null or (created_at, id) < ((p ->> 'cursor_at')::timestamptz, (p ->> 'cursor_id')::uuid))
    order by created_at desc, id desc limit (p ->> 'limit')::integer + 1) t $$;
create function app.api_int_alerts(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(app.alert_row(a) order by a.created_at desc, a.id desc), '[]'::jsonb) from (
    select * from app.alert where (p ->> 'open' is null or read_at is null) and (p ->> 'cursor_at' is null or (created_at, id) < ((p ->> 'cursor_at')::timestamptz, (p ->> 'cursor_id')::uuid))
    order by created_at desc, id desc limit (p ->> 'limit')::integer + 1) a $$;
create function app.api_int_activity(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(app.activity_row(a) order by a.id desc), '[]'::jsonb) from (
    select * from app.activity where (p ->> 'cursor_id' is null or id < (p ->> 'cursor_id')::bigint) order by id desc limit (p ->> 'limit')::integer + 1) a $$;
create function app.api_int_leads(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(app.lead_row(l) order by l.created_at desc, l.id desc), '[]'::jsonb) from (
    select * from app.lead where (nullif(p ->> 'status', '') is null or status = p ->> 'status') and (app.uuid_of(p, 'assignee') is null or owner_id = app.uuid_of(p, 'assignee'))
      and (nullif(p ->> 'q', '') is null or name ilike '%' || (p ->> 'q') || '%')
      and (nullif(p ->> 'from', '') is null or created_at >= (p ->> 'from')::date) and (nullif(p ->> 'to', '') is null or created_at < (p ->> 'to')::date + 1)
      and (p ->> 'cursor_at' is null or (created_at, id) < ((p ->> 'cursor_at')::timestamptz, (p ->> 'cursor_id')::uuid))
    order by created_at desc, id desc limit (p ->> 'limit')::integer + 1) l $$;
create function app.api_int_lead(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select app.lead_row(l) || jsonb_build_object('email', l.email, 'phone', l.phone, 'notes', (select coalesce(jsonb_agg(jsonb_build_object('at', n.at, 'staff_id', n.author::text, 'text', n.body) order by n.at desc), '[]'::jsonb) from app.lead_note n where n.lead_id = l.id))
  from app.lead l where l.id = app.uuid_of(p, 'id') $$;
create function app.api_int_orders(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(app.order_row(q) order by q.created_at desc, q.id desc), '[]'::jsonb) from (
    select * from app.rent_request where (nullif(p ->> 'status', '') is null or status = p ->> 'status' or app.status_group(status) = p ->> 'status') and (app.uuid_of(p, 'customer_id') is null or renter_id = app.uuid_of(p, 'customer_id') or lister_id = app.uuid_of(p, 'customer_id'))
      and (nullif(p ->> 'q', '') is null or number ilike '%' || (p ->> 'q') || '%')
      and (nullif(p ->> 'from', '') is null or created_at >= (p ->> 'from')::date) and (nullif(p ->> 'to', '') is null or created_at < (p ->> 'to')::date + 1)
      and (p ->> 'cursor_at' is null or (created_at, id) < ((p ->> 'cursor_at')::timestamptz, (p ->> 'cursor_id')::uuid))
    order by created_at desc, id desc limit (p ->> 'limit')::integer + 1) q $$;
create function app.api_int_order(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select app.order_row(q) || jsonb_build_object(
    'lines', jsonb_build_array(jsonb_build_object('label', (select app.mask_contact(title) from app.listing where id = q.listing_id) || ', ' || q.days || ' days', 'qty', q.days, 'amount_cents', q.subtotal_cents)),
    'payments', '[]'::jsonb,
    'timeline', (select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'label', a.summary) order by a.at), '[]'::jsonb) from app.activity a where a.object_kind = 'rent_request' and a.object_id = q.id::text))
  from app.rent_request q where q.id = app.uuid_of(p, 'id') $$;
-- Money: no payments are taken before the payments release, so every figure is zero and outstanding is what accepted requests are worth.
create function app.api_int_money(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  with d as (select g::date as day from generate_series(greatest((p ->> 'from')::date, (p ->> 'to')::date - 399), (p ->> 'to')::date, interval '1 day') g),
       r as (select d.day, count(q.id) as n, coalesce(sum(q.subtotal_cents) filter (where q.status in ('accepted', 'confirmed')), 0)::bigint as outstanding
             from d left join app.rent_request q on (q.created_at at time zone 'America/Toronto')::date = d.day group by d.day)
  select jsonb_build_object(
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', to_char(day, 'YYYY-MM-DD'), 'currency', 'CAD', 'gross_cents', 0, 'refunds_cents', 0, 'fees_cents', 0, 'net_cents', 0, 'payouts_cents', 0, 'outstanding_cents', outstanding, 'orders_count', n, 'average_order_cents', 0, 'by_method', jsonb_build_object('card', 0, 'etransfer', 0, 'cash', 0, 'other', 0)) order by day desc), '[]'::jsonb) from r),
    'summary', (select jsonb_build_object('currency', 'CAD', 'gross_cents', 0, 'refunds_cents', 0, 'fees_cents', 0, 'net_cents', 0, 'payouts_cents', 0, 'outstanding_cents', coalesce(sum(outstanding), 0), 'orders_count', coalesce(sum(n), 0), 'average_order_cents', 0, 'by_method', jsonb_build_object('card', 0, 'etransfer', 0, 'cash', 0, 'other', 0)) from r)) $$;
create function app.customer_kind(a app.account) returns text language sql stable security definer set search_path = app as $$
  select case when a.lister_status <> 'none' then 'lister' else 'renter' end $$;
create function app.api_int_customers_changes(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id::text, 'kind', app.customer_kind(a), 'name', a.name, 'email', a.email, 'email_verified', a.email_verified_at is not null, 'phone', a.phone, 'phone_verified', a.phone_verified_at is not null, 'updated_at', a.updated_at, 'deleted', false) order by a.updated_at, a.id), '[]'::jsonb)
  from (select * from app.account where (p ->> 'cursor_at' is null or (updated_at, id) > ((p ->> 'cursor_at')::timestamptz, (p ->> 'cursor_id')::uuid)) order by updated_at, id limit (p ->> 'limit')::integer + 1) a $$;
-- One customer by id, email or E.164 phone: the shared phone line asks this on every call (one indexed read).
create function app.api_int_customer(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = app as $$
declare a app.account; l app.lead;
begin
  if app.uuid_of(p, 'id') is not null then select * into a from app.account where id = app.uuid_of(p, 'id');
  elsif nullif(p ->> 'email', '') is not null then select * into a from app.account where email = lower(p ->> 'email');
  elsif nullif(p ->> 'phone', '') is not null then select * into a from app.account where phone = p ->> 'phone' order by updated_at desc limit 1;
  end if;
  if a.id is not null then
    return jsonb_build_object('id', a.id::text, 'kind', app.customer_kind(a), 'name', a.name, 'since', a.created_at,
      'orders_count', (select count(*) from app.rent_request q where a.id in (q.renter_id, q.lister_id)), 'lifetime_cents', 0, 'currency', 'CAD',
      'last_order_at', (select max(created_at) from app.rent_request q where a.id in (q.renter_id, q.lister_id)),
      'open_orders', (select count(*) from app.rent_request q where a.id in (q.renter_id, q.lister_id) and q.status in ('new', 'needs_info', 'accepted', 'confirmed')),
      'consent', jsonb_build_object('email', case when a.marketing_email then 'granted' else 'withdrawn' end, 'text', 'none'),
      'flags', to_jsonb(array_remove(array[case when a.suspended_at is not null then 'suspended' end, case when a.lister_status = 'pending' then 'lister_pending' end, case when a.email_verified_at is null then 'email_unverified' end, case when a.lister_status = 'approved' then 'lister' end], null)),
      'url', '/staff/accounts/' || a.id, 'balance_cents', 0,
      'open_items', (select coalesce(jsonb_agg(jsonb_build_object('kind', 'rental', 'number', q.number, 'status', q.status, 'as', case when q.renter_id = a.id then 'renter' else 'lister' end, 'url', '/staff/requests/' || q.id) order by q.created_at desc), '[]'::jsonb)
                     from app.rent_request q where a.id in (q.renter_id, q.lister_id) and q.status in ('new', 'needs_info', 'accepted', 'confirmed')));
  end if;
  if nullif(p ->> 'phone', '') is not null then
    select * into l from app.lead where phone = p ->> 'phone' order by created_at desc limit 1;
    if l.id is not null then
      return jsonb_build_object('id', 'lead:' || l.id, 'kind', 'lead', 'name', l.name, 'since', l.created_at, 'orders_count', 0, 'lifetime_cents', 0, 'currency', 'CAD', 'last_order_at', null, 'open_orders', 0,
        'consent', jsonb_build_object('email', 'none', 'text', 'none'), 'flags', '[]'::jsonb, 'url', '/staff/leads/' || l.id, 'balance_cents', 0,
        'open_items', jsonb_build_array(jsonb_build_object('kind', 'lead', 'number', left(l.id::text, 8), 'status', l.status, 'url', '/staff/leads/' || l.id)));
    end if;
  end if;
  return null;
end $$;
create function app.api_int_staff(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select coalesce(jsonb_agg(jsonb_build_object('staff_id', s.id::text, 'role', s.role, 'functions', to_jsonb(s.functions), 'last_active_at', s.last_active_at,
    'open_todos', (select count(*) from app.todo t where t.assignee_staff_id = s.id and t.done_at is null), 'on_shift', coalesce(s.last_active_at > now() - interval '15 minutes', false)) order by s.created_at desc, s.id desc), '[]'::jsonb)
  from (select * from app.staff where active and (p ->> 'cursor_at' is null or (created_at, id) < ((p ->> 'cursor_at')::timestamptz, (p ->> 'cursor_id')::uuid)) order by created_at desc, id desc limit (p ->> 'limit')::integer + 1) s $$;
create function app.api_int_staff_sync(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
begin
  if app.uuid_of(p, 'staff_id') is null or not (p ->> 'role' = any (array['admin', 'support', 'trust_safety', 'finance', 'marketing'])) then raise exception 'That role is not known here.' using errcode = 'P0001'; end if;
  insert into app.staff as t (id, email, name, role, functions, mv, active) values (app.uuid_of(p, 'staff_id'), lower(p ->> 'email'), p ->> 'name', p ->> 'role', coalesce(array(select jsonb_array_elements_text(p -> 'functions')), '{}'), coalesce((p ->> 'mv')::integer, 1), coalesce(p ->> 'status', 'active') <> 'ended')
  on conflict (id) do update set email = excluded.email, name = excluded.name, role = excluded.role, functions = excluded.functions, mv = excluded.mv, active = excluded.active;
  if coalesce(p ->> 'status', 'active') = 'ended' then
    insert into app.revoked_sessions (sid, reason) values ('staff:' || (p ->> 'staff_id'), 'ended') on conflict (sid) do nothing;
    update app.todo set assignee_staff_id = null where assignee_staff_id = app.uuid_of(p, 'staff_id') and done_at is null;
  else delete from app.revoked_sessions where sid = 'staff:' || (p ->> 'staff_id') and reason = 'ended';
  end if;
  return jsonb_build_object('ok', true);
end $$;
create function app.api_int_revoke(p jsonb) returns jsonb language sql security definer set search_path = app as $$
  with i as (insert into app.revoked_sessions (sid, reason) select x, 'hub' from (values (nullif(p ->> 'sid', '')), ('staff:' || nullif(p ->> 'staff_id', ''))) v(x) where x is not null on conflict (sid) do nothing returning 1)
  select jsonb_build_object('ok', true, 'n', (select count(*) from i)) $$;
create function app.api_int_action(p jsonb) returns jsonb
language plpgsql security definer set search_path = app as $$
declare v jsonb; v_audit bigint; v_key text := p ->> 'key';
begin
  select answer into v from app.idempotency where key = v_key and at > now() - interval '1 day';
  if v is not null then return v; end if;
  v := app.door(app.uuid_of(p, 'staff_id'), 'aal2', 'ops_do', p ->> 'action', coalesce(p -> 'params', '{}'::jsonb) || jsonb_build_object('id', p #>> '{target,id}', '_via', 'hub'));
  select max(id) into v_audit from app.audit_log where actor = p ->> 'staff_id';
  v := jsonb_build_object('ok', true, 'result', v, 'audit_id', v_audit::text);
  insert into app.idempotency (key, answer) values (v_key, v) on conflict (key) do update set answer = excluded.answer, at = now();
  return v;
end $$;
create function app.api_int_changes(p jsonb) returns jsonb language sql stable security definer set search_path = app as $$
  select jsonb_build_object(
    'todos', (select coalesce(jsonb_agg(app.todo_row(t)), '[]'::jsonb) from (select * from app.todo where case when p ->> 'since' is null then done_at is null else greatest(created_at, coalesce(done_at, created_at)) > (p ->> 'since')::timestamptz end order by created_at desc limit 500) t),
    'alerts', (select coalesce(jsonb_agg(app.alert_row(a)), '[]'::jsonb) from (select * from app.alert where case when p ->> 'since' is null then read_at is null else greatest(created_at, coalesce(read_at, created_at)) > (p ->> 'since')::timestamptz end order by created_at desc limit 500) a),
    'activity', (select coalesce(jsonb_agg(app.activity_row(a)), '[]'::jsonb) from (select * from app.activity where p ->> 'since' is null or at > (p ->> 'since')::timestamptz order by at desc limit 200) a),
    'counts', jsonb_build_object('open_todos', (select count(*) from app.todo where done_at is null), 'open_leads', (select count(*) from app.lead where status in ('new', 'contacted', 'qualified', 'quoted')),
      'open_orders', (select count(*) from app.rent_request where status in ('new', 'needs_info', 'accepted', 'confirmed')), 'unanswered', (select count(*) from app.rent_request where status = 'new'),
      'listings_review', (select count(*) from app.listing where status = 'review'), 'listers_pending', (select count(*) from app.account where lister_status = 'pending'))) $$;

-- Owner steps still open (docs/handoff/OWNER_STEPS.md is the full text).
insert into app.owner_step (code, title, how, sort) values
  ('cloudflare_token', 'Cloudflare API token and account id in GitHub secrets', 'GitHub, repository Settings, Secrets and variables, Actions: add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.', 10),
  ('database', 'Database connection in GitHub secrets', 'Add SUPABASE_DB_URL, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the Ajar database.', 20),
  ('hub_keys', 'Hub keys for staff sign-in', 'In the Almash hub, add the business ajar and copy its key id and secret into the Worker secrets.', 30),
  ('email_sender', 'Verify ajar.rent as an email sender', 'Cloudflare Email Service and Amazon SES: add the domain and approve the DNS records.', 40),
  ('turnstile', 'Turnstile widget for ajar.rent', 'Cloudflare dashboard, Turnstile, Add widget, domain ajar.rent; the keys go to Worker secrets.', 50),
  ('search_console', 'Connect Search Console', 'Admin, Settings, Search Console: press Connect and approve with the Google account that owns ajar.rent.', 60),
  ('shared_line', 'Shared phone number in settings', 'Admin, Settings, Phone: paste the shared line number so Call and Text buttons appear.', 70);

-- Privileges: nothing in app is reachable from a browser role; the server's role may call everything.
revoke all on all functions in schema app from public, anon, authenticated;
revoke all on all tables in schema app from public, anon, authenticated;
grant usage on schema app to service_role;
grant execute on all functions in schema app to service_role;
grant all on all tables in schema app to service_role;
grant usage on all sequences in schema app to service_role;
alter default privileges in schema app revoke execute on functions from public;
update app.schema_marker set version = 13, applied_at = now();
