-- Marketplace parity, part 11: ID checks at checkout with a retention purge (YORENT_PARITY rows 16 and 38; covered by
-- ID upload and read, licence and selfie requirements, unverified requests and the data retention purge, written here
-- because Ajar had none of them yet). A renter uploads an ID (and a selfie) once; Trust and Safety approve it; a
-- rental is paid only by a renter with an approved ID. Images are kept 90 days after review, then deleted for good; the
-- decision stays with a "Removed on" date. Staff see an image only through a View button that opens a link valid for
-- one minute, and every view is logged. Listers never see an ID.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('id_check_on', 'true', 'ID checks: renters need an approved ID before paying a rental', 'approval', true),
  ('id_selfie_required', 'true', 'ID checks: a selfie holding the ID is asked with the ID', 'approval', true),
  ('id_valid_days', '730', 'ID checks: days an approved ID is good for (or until the ID expires, if sooner)', 'approval', false),
  ('id_retention_days', '90', 'ID checks: days ID images are kept after review, then deleted for good', 'privacy', true);

create table app.id_check (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references app.account (id) on delete cascade,
  doc_kind     text check (doc_kind in ('drivers_licence', 'passport', 'id_card')),
  front_key    text check (front_key ~ '^id/[a-z0-9/_.-]+$'),
  selfie_key   text check (selfie_key ~ '^id/[a-z0-9/_.-]+$'),
  front_type   text,
  selfie_type  text,
  status       text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected')),
  submitted_at timestamptz,
  reviewed_by  uuid references app.staff (id) on delete set null,
  reviewed_at  timestamptz,
  reason       text check (length(reason) <= 300),
  expires_on   date,
  valid_until  date,
  purge_after  timestamptz,
  purged_at    timestamptz,
  created_at   timestamptz not null default now()
);
create unique index id_check_open on app.id_check (account_id) where status in ('draft', 'pending');
create index id_check_account on app.id_check (account_id, created_at desc);
create index id_check_staff on app.id_check (reviewed_by);
create index id_check_purge on app.id_check (purge_after) where purged_at is null;

-- a one-minute link to one image, made by the View button and logged
create table app.id_view (
  token_sha256 text primary key check (token_sha256 ~ '^[0-9a-f]{64}$'),
  id_check_id  uuid not null references app.id_check (id) on delete cascade,
  side         text not null check (side in ('front', 'selfie')),
  staff_id     uuid not null references app.staff (id) on delete cascade,
  expires_at   timestamptz not null default now() + interval '1 minute',
  opened_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index id_view_check on app.id_view (id_check_id);
create index id_view_staff on app.id_view (staff_id);

create function app.id_ok(p_account uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select not app.setting_bool('id_check_on') or exists (select 1 from app.id_check where account_id = p_account and status = 'approved' and valid_until >= (now() at time zone 'America/Toronto')::date) $$;

create function app.id_state(p_account uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('id_check_on'), 'ok', app.id_ok(p_account), 'selfie', app.setting_bool('id_selfie_required'), 'retention_days', coalesce(app.setting_int('id_retention_days'), 90),
    'current', (select jsonb_build_object('id', c.id, 'status', c.status, 'doc_kind', c.doc_kind, 'front', c.front_key is not null, 'selfie', c.selfie_key is not null, 'submitted_at', c.submitted_at,
      'reviewed_at', c.reviewed_at, 'reason', c.reason, 'valid_until', c.valid_until, 'removed_on', c.purged_at, 'remove_on', c.purge_after)
      from app.id_check c where c.account_id = p_account order by (c.status in ('draft', 'pending')) desc, c.created_at desc limit 1)) $$;

create function app.api_id_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.id_state(app.uuid_of(p, 'account_id')) $$;

-- the upload route stored the image; this keeps its key on the open check (a replaced image's key comes back to delete)
create function app.api_id_add(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); c app.id_check; v_old text; v_side text := coalesce(p ->> 'side', 'front');
begin
  if v_side not in ('front', 'selfie') then raise exception 'Choose the ID or the selfie.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'key', '') !~ ('^id/' || replace(v_me::text, '-', '') || '/[a-z0-9]+\.(jpg|png|webp)$') then raise exception 'That upload is not available.' using errcode = 'P0001'; end if;
  select * into c from app.id_check where account_id = v_me and status in ('draft', 'pending') for update;
  if c.status = 'pending' then raise exception 'Your ID is being checked. You can add a new one if it is turned down.' using errcode = 'P0001'; end if;
  if c.id is null then insert into app.id_check (account_id) values (v_me) returning * into c; end if;
  if v_side = 'front' then v_old := c.front_key; update app.id_check set front_key = p ->> 'key', front_type = p ->> 'content_type' where id = c.id;
  else v_old := c.selfie_key; update app.id_check set selfie_key = p ->> 'key', selfie_type = p ->> 'content_type' where id = c.id; end if;
  return jsonb_build_object('ok', true, 'old_key', v_old);
end $$;

create function app.api_id_submit(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); c app.id_check; v_exp date;
begin
  select * into c from app.id_check where account_id = v_me and status = 'draft' for update;
  if c.id is null or c.front_key is null then raise exception 'Upload a photo of your ID first.' using errcode = 'P0001'; end if;
  if app.setting_bool('id_selfie_required') and c.selfie_key is null then raise exception 'Add a selfie holding your ID.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'doc_kind', '') not in ('drivers_licence', 'passport', 'id_card') then raise exception 'Choose the kind of ID.' using errcode = 'P0001'; end if;
  v_exp := nullif(p ->> 'expires_on', '')::date;
  if v_exp is not null and v_exp < (now() at time zone 'America/Toronto')::date then raise exception 'That ID has expired. Use one that is still valid.' using errcode = 'P0001'; end if;
  update app.id_check set status = 'pending', doc_kind = p ->> 'doc_kind', expires_on = v_exp, submitted_at = now() where id = c.id;
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Check the ID of ' || (select name from app.account where id = v_me), 1, 'account', 'id_check', 'trust_safety', '/staff/id-checks', 'id:' || c.id)
    on conflict (subject) where done_at is null do nothing;
  return jsonb_build_object('ok', true);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Enter the expiry date as on the ID.' using errcode = 'P0001';
end $$;

-- "only verified orders": a rental is paid only by a renter with an approved ID
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$  if coalesce(v.total_cents, 0) <= 0 then raise$o$,
  $n$  if not app.id_ok(v.renter_id) then
    raise exception '%', case when exists (select 1 from app.id_check where account_id = v.renter_id and status = 'pending') then 'Your ID is being checked. You can pay as soon as it is approved; we email you.'
      else 'Verify your ID before paying: add it under My ID.' end using errcode = 'P0001';
  end if;
  if coalesce(v.total_cents, 0) <= 0 then raise$n$);
select pg_temp.patch_fn('app.api_rental_money(jsonb)'::regprocedure, $o$    'pickup', app.setting_bool('pay_at_pickup_on') and l.pay_at_pickup,$o$,
  $n$    'pickup', app.setting_bool('pay_at_pickup_on') and l.pay_at_pickup,
    'id', case when q.renter_id = app.uuid_of(p, 'account_id') then app.id_state(q.renter_id) end,$n$);
select pg_temp.patch_fn('app.api_cart_begin(jsonb)'::regprocedure, $o$  if not app.setting_bool('cart_on') then raise$o$,
  $n$  if not app.id_ok(app.uuid_of(p, 'account_id')) then raise exception 'Verify your ID before paying: add it under My ID.' using errcode = 'P0001'; end if;
  if not app.setting_bool('cart_on') then raise$n$);

-- staff: the queue and the record of decisions (images are never in this read)
create function app.id_viewable(c app.id_check) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select c.purged_at is null and c.status <> 'draft' and (c.status = 'pending' or exists (select 1 from app.rent_request q where q.renter_id = c.account_id and q.status in ('confirmed', 'active'))
    or exists (select 1 from app.claim k join app.rent_request q on q.id = k.request_id where q.renter_id = c.account_id and k.status in ('open', 'approved'))) $$;

create function app.d_id_checks(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('retention_days', coalesce(app.setting_int('id_retention_days'), 90), 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', a.name, 'email', a.email, 'account_id', a.id,
      'status', c.status, 'doc_kind', c.doc_kind, 'expires_on', c.expires_on, 'submitted_at', c.submitted_at, 'reviewed_at', c.reviewed_at, 'by', (select name from app.staff where id = c.reviewed_by), 'reason', c.reason,
      'valid_until', c.valid_until, 'front', c.front_key is not null, 'selfie', c.selfie_key is not null, 'remove_on', c.purge_after, 'removed_on', c.purged_at,
      'views', (select count(*) from app.id_view v where v.id_check_id = c.id), 'viewable', app.id_viewable(c))
      order by (c.status = 'pending') desc, coalesce(c.submitted_at, c.created_at) desc), '[]'::jsonb)
    from (select * from app.id_check where status <> 'draft' and (coalesce(p ->> 'status', '') = '' or status = p ->> 'status') order by (status = 'pending') desc, coalesce(submitted_at, created_at) desc limit 300) c
    join app.account a on a.id = c.account_id)) $$;

create function app.d_id_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.id_check; a app.account; v_ok boolean := p ->> 'action' = 'approve'; v_until date;
begin
  perform app.need_role('admin', 'trust_safety');
  select * into c from app.id_check where id = app.uuid_of(p, 'id') for update;
  if c.id is null or c.status <> 'pending' then raise exception 'This ID is not waiting for a check.' using errcode = 'P0001'; end if;
  if not v_ok and length(btrim(coalesce(p ->> 'reason', ''))) < 3 then raise exception 'Say why it was turned down; the renter reads it.' using errcode = 'P0001'; end if;
  v_until := least((now() at time zone 'America/Toronto')::date + coalesce(app.setting_int('id_valid_days'), 730), coalesce(c.expires_on, 'infinity'::date));
  update app.id_check set status = case when v_ok then 'approved' else 'rejected' end, reviewed_by = app.me(), reviewed_at = now(), reason = case when v_ok then null else left(btrim(p ->> 'reason'), 300) end,
    valid_until = case when v_ok then v_until end, purge_after = now() + make_interval(days => coalesce(app.setting_int('id_retention_days'), 90)) where id = c.id;
  update app.todo set done_at = now() where subject = 'id:' || c.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'id.' || case when v_ok then 'approve' else 'reject' end, c.id::text, jsonb_build_object('account_id', c.account_id));
  select * into a from app.account where id = c.account_id;
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(jsonb_build_object('code', case when v_ok then 'id_check_approved' else 'id_check_rejected' end, 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('first', app.first_name(a.name), 'reason', left(btrim(coalesce(p ->> 'reason', '')), 300), 'valid_until', v_until, 'retention_days', coalesce(app.setting_int('id_retention_days'), 90)))));
end $$;

-- the View button: a link to one image for one minute, logged. Pending IDs are open to reviewers; a reviewed one only
-- while the person has a booked or live rental or an open claim (Ajar's privacy rule), and never after the purge.
create function app.d_id_view(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.id_check; v_side text := coalesce(nullif(p ->> 'side', ''), 'front');
begin
  perform app.need_role('admin', 'trust_safety');
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  if v_side not in ('front', 'selfie') then raise exception 'Choose the ID or the selfie.' using errcode = 'P0001'; end if;
  select * into c from app.id_check where id = app.uuid_of(p, 'id');
  if c.id is null or c.status = 'draft' then raise exception 'That ID check was not found.' using errcode = 'P0001'; end if;
  if c.purged_at is not null then raise exception 'The images were removed on %, % days after review.', to_char(c.purged_at at time zone 'America/Toronto', 'FMMonth FMDD, YYYY'), coalesce(app.setting_int('id_retention_days'), 90) using errcode = 'P0001'; end if;
  if (case v_side when 'selfie' then c.selfie_key else c.front_key end) is null then raise exception 'There is no % on this check.', case v_side when 'selfie' then 'selfie' else 'ID photo' end using errcode = 'P0001'; end if;
  if not app.id_viewable(c) then raise exception 'A reviewed ID can be opened only while this person has a booked or live rental or an open claim.' using errcode = 'P0001'; end if;
  insert into app.id_view (token_sha256, id_check_id, side, staff_id) values (p ->> 'token_sha256', c.id, v_side, app.me());
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'id.view', c.id::text, jsonb_build_object('side', v_side, 'account_id', c.account_id));
  return jsonb_build_object('ok', true);
end $$;

-- the link itself: the same staff member, within the minute; gives the server the key to stream
create function app.api_id_view_open(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.id_view; c app.id_check;
begin
  update app.id_view set opened_at = coalesce(opened_at, now()) where token_sha256 = coalesce(p ->> 'token_sha256', '') and staff_id = app.uuid_of(p, 'staff_id') and expires_at > now() returning * into v;
  if v.token_sha256 is null then return jsonb_build_object('ok', false); end if;
  select * into c from app.id_check where id = v.id_check_id and purged_at is null;
  if c.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'key', case v.side when 'selfie' then c.selfie_key else c.front_key end, 'content_type', case v.side when 'selfie' then c.selfie_type else c.front_type end);
end $$;

-- the purge: images past their retention (reviewed, or never submitted or reviewed within the period) are deleted by
-- the server, then marked removed here; the decision and dates stay
create function app.api_id_purge_due(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'keys', to_jsonb(array_remove(array[c.front_key, c.selfie_key], null)))), '[]'::jsonb) from (select * from app.id_check
   where purged_at is null and (purge_after <= now() or (status in ('draft', 'pending') and created_at <= now() - make_interval(days => coalesce(app.setting_int('id_retention_days'), 90))))
   order by created_at limit 200) c $$;
create function app.api_id_purged(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer;
begin
  update app.id_check set purged_at = now(), front_key = null, selfie_key = null, status = case when status in ('draft', 'pending') then 'rejected' else status end,
    reason = case when status in ('draft', 'pending') then 'Not finished within the keeping period' else reason end
   where id in (select (x #>> '{}')::uuid from jsonb_array_elements(coalesce(p -> 'ids', '[]'::jsonb)) x) and purged_at is null;
  get diagnostics n = row_count;
  update app.todo set done_at = now() where kind = 'id_check' and done_at is null and subject in (select 'id:' || id from app.id_check where purged_at is not null);
  delete from app.id_view where expires_at < now() - interval '1 day';
  if n > 0 then insert into app.audit_log (actor, action, subject, detail) values ('system', 'id.purge', n::text, jsonb_build_object('count', n)); end if;
  return jsonb_build_object('purged', n);
end $$;

-- the privacy export lists the checks (never the images)
select pg_temp.patch_fn('app.privacy_export(uuid)'::regprocedure, $o$    'orders', $o$, $n$    'id_checks', (select coalesce(jsonb_agg(jsonb_build_object('status', c.status, 'kind', c.doc_kind, 'submitted_at', c.submitted_at, 'reviewed_at', c.reviewed_at, 'removed_on', c.purged_at) order by c.created_at), '[]'::jsonb)
      from app.id_check c where c.account_id = p_account),
    'orders', $n$);

insert into app.api_allow (name) values ('id_mine'), ('id_add'), ('id_submit'), ('id_view_open'), ('id_purge_due'), ('id_purged');
insert into app.door_allow (call, name) values ('staff_read', 'id_checks'), ('staff_do', 'id_decide'), ('staff_do', 'id_view');
insert into app.door_area (name, area) values ('id_checks', 'users'), ('id_decide', 'users'), ('id_view', 'users');
select app.posture(array['id_check', 'id_view']);
update app.schema_marker set version = 62, applied_at = now();
