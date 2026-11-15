-- Granular staff permissions (YP-18), privacy requests with export and deletion (YP-19) and saved listings with
-- opt-in alerts (YP-22). New builds (YORENT_PARITY). Defaults the owner confirms are listed in docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ------------------------------------------------------------------ YP-18 granular staff permissions
-- Every door name belongs to one admin area; a per-person override (none, read or write) sits on top of the role
-- matrix. No override: the role decides, as before. The owner is never limited.
create table app.door_area (
  name text primary key check (name ~ '^[a-z][a-z0-9_]{1,59}$'),
  area text not null check (area in ('listings', 'rentals', 'payments', 'users', 'content', 'settings'))
);
insert into app.door_area (name, area) select n, 'listings' from unnest(array['listings', 'listing_decide', 'listing_seo_set', 'feature_grant', 'sponsored', 'sponsored_stop', 'holds', 'hold_set', 'availability', 'reviews', 'review_hide', 'stores', 'store_set']) n
union all select n, 'rentals' from unnest(array['requests', 'request', 'request_more', 'request_answer', 'request_confirm', 'request_mark', 'rental_cancel', 'book_now', 'book_search', 'drafts', 'draft_save', 'draft_close', 'rental_rules']) n
union all select n, 'payments' from unnest(array['money', 'approvals', 'refund_ask', 'refund_decide', 'deposit_release', 'payout_hold', 'ad_credit', 'commission_set', 'plans', 'plan_grant']) n
union all select n, 'users' from unnest(array['accounts', 'account', 'listers', 'lister_decide', 'account_suspend', 'leads', 'lead', 'lead_assign', 'lead_status', 'lead_note', 'visitors', 'call_target', 'act_as_start', 'act_as_log']) n
union all select n, 'content' from unnest(array['content', 'content_save', 'nav_set', 'search_console', 'scripts']) n
union all select n, 'settings' from unnest(array['settings', 'setting_set', 'categories', 'category_set', 'attributes', 'attribute_set', 'lister_fields', 'lister_field_set', 'closed_day_set', 'feature_package_set', 'lister_package_set', 'prize_set', 'prizes', 'game_kind_set', 'gsc_disconnect', 'owner_step_done', 'owner_steps', 'staff', 'audit', 'site_health']) n;

create table app.staff_permission (
  staff_id uuid not null references app.staff (id) on delete cascade,
  area     text not null check (area in ('listings', 'rentals', 'payments', 'users', 'content', 'settings')),
  level    text not null check (level in ('none', 'read', 'write')),
  set_by   uuid,
  set_at   timestamptz not null default now(),
  primary key (staff_id, area)
);
create function app.staff_perms(p_staff uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_object_agg(area, level), '{}'::jsonb) from app.staff_permission where staff_id = p_staff $$;
create function app.door_area_check(p_staff uuid, p_name text, p_write boolean, p_owner boolean) returns void language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_area text; v_level text;
begin
  if p_owner then return; end if;
  select area into v_area from app.door_area where name = p_name;
  if v_area is null then return; end if;
  select level into v_level from app.staff_permission where staff_id = p_staff and area = v_area;
  if v_level = 'none' then raise exception 'Your access to % is turned off. Ask an Admin if you need it.', v_area using errcode = '42501'; end if;
  if v_level = 'read' and p_write then raise exception 'You can see % but not change it. Ask an Admin if you need to.', v_area using errcode = '42501'; end if;
end $$;
select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure,
  $o$  if v_write then insert into app.audit_log$o$,
  $n$  perform app.door_area_check(p_staff, v_name, v_write, v_owner);
  if v_write then insert into app.audit_log$n$);
select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure,
  $o$'name', (select name from app.staff where id = p_staff));$o$,
  $n$'name', (select name from app.staff where id = p_staff), 'perms', case when v_owner then '{}'::jsonb else app.staff_perms(p_staff) end);$n$);
select pg_temp.patch_fn('app.d_overview(jsonb)'::regprocedure, $o$  select jsonb_build_object(
    'requests_new',$o$, $n$  select jsonb_build_object('perms', case when coalesce((select owner from app.staff where id = app.me()), false) then '{}'::jsonb else app.staff_perms(app.me()) end,
    'requests_new',$n$);

create function app.d_permissions(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'email', s.email, 'role', s.role, 'owner', s.owner, 'perms', app.staff_perms(s.id)) order by s.name), '[]'::jsonb)
    from app.staff s where s.active $$;
create function app.d_permission_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.staff; v_level text := nullif(p ->> 'level', ''); v_area text := p ->> 'area';
begin
  perform app.need_role('admin');
  select * into s from app.staff where id = app.uuid_of(p, 'staff_id') and active;
  if s.id is null then raise exception 'That team member was not found.' using errcode = 'P0001'; end if;
  if s.owner then raise exception 'The owner always has full access.' using errcode = 'P0001'; end if;
  if s.id = app.me() then raise exception 'Ask another Admin to change your own access.' using errcode = 'P0001'; end if;
  if v_area not in ('listings', 'rentals', 'payments', 'users', 'content', 'settings') then raise exception 'Choose an area.' using errcode = 'P0001'; end if;
  if v_level is null or v_level = 'role' then delete from app.staff_permission where staff_id = s.id and area = v_area;
  elsif v_level in ('none', 'read', 'write') then
    insert into app.staff_permission (staff_id, area, level, set_by) values (s.id, v_area, v_level, app.me())
      on conflict (staff_id, area) do update set level = excluded.level, set_by = excluded.set_by, set_at = now();
  else raise exception 'Choose none, read, write or the role default.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'staff.permission', s.id::text, jsonb_build_object('area', v_area, 'level', coalesce(v_level, 'role')));
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(jsonb_build_object('code', 'staff_access_changed', 'to', jsonb_build_array(s.email),
    'data', jsonb_build_object('first', app.first_name(s.name), 'area', v_area, 'level', coalesce(v_level, 'role')))));
end $$;

-- saved listings (YP-22, below) come first: the privacy export reads them
create table app.saved_listing (
  account_id uuid not null references app.account (id) on delete cascade,
  listing_id uuid not null references app.listing (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (account_id, listing_id)
);
create index saved_listing_listing on app.saved_listing (listing_id);

-- ------------------------------------------------------------------ YP-19 privacy requests
-- A member asks for a copy of their data or for deletion; the team has 30 days (setting). The export is a ZIP built
-- on request from their own records, reached through a link only they can open; deletion removes personal fields and
-- keeps money records (rentals, payments, payouts) without personal data.
insert into app.setting (key, value, label, grp, is_public) values
  ('privacy_days', '30', 'Privacy requests: days to answer', 'privacy', false),
  ('privacy_export_days', '7', 'Privacy requests: days the download link works', 'privacy', false);
create table app.privacy_request (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references app.account (id),
  kind        text not null check (kind in ('export', 'delete')),
  status      text not null default 'open' check (status in ('open', 'done', 'declined', 'withdrawn')),
  due_at      timestamptz not null,
  created_at  timestamptz not null default now(),
  done_at     timestamptz,
  done_by     uuid,
  note        text check (length(note) <= 500),
  token_sha256 text,
  link_until  timestamptz,
  downloaded_at timestamptz,
  reminded_at timestamptz
);
create unique index privacy_request_open on app.privacy_request (account_id, kind) where status = 'open';
create index privacy_request_account on app.privacy_request (account_id);
alter table app.account add column deleted_at timestamptz;

create function app.privacy_row(r app.privacy_request) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', r.id, 'kind', r.kind, 'status', r.status, 'due_at', r.due_at, 'created_at', r.created_at, 'done_at', r.done_at, 'note', r.note,
    'link_live', r.token_sha256 is not null and r.link_until > now(), 'link_until', r.link_until) $$;
create function app.api_privacy_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('requests', (select coalesce(jsonb_agg(app.privacy_row(r) order by r.created_at desc), '[]'::jsonb) from app.privacy_request r where r.account_id = app.uuid_of(p, 'account_id')),
    'open_rentals', (select count(*) from app.rent_request q where (q.renter_id = app.uuid_of(p, 'account_id') or q.lister_id = app.uuid_of(p, 'account_id')) and q.status in ('accepted', 'confirmed', 'active', 'disputed'))) $$;
create function app.api_privacy_ask(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; r app.privacy_request; v_kind text := p ->> 'kind';
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id') and deleted_at is null;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if v_kind not in ('export', 'delete') then raise exception 'Choose a copy of your data or deletion.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.privacy_request where account_id = a.id and kind = v_kind and status = 'open') then
    raise exception 'You asked for this already. We answer within % days.', app.setting_int('privacy_days') using errcode = 'P0001'; end if;
  insert into app.privacy_request (account_id, kind, due_at, note) values (a.id, v_kind, now() + make_interval(days => app.setting_int('privacy_days')), nullif(left(app.mask_contact(btrim(coalesce(p ->> 'note', ''))), 500), ''))
    returning * into r;
  if v_kind = 'delete' then
    insert into app.account_deletion_request (account_id, reason) select a.id, r.note where not exists (select 1 from app.account_deletion_request where account_id = a.id and status = 'requested');
  end if;
  insert into app.todo (title, priority, source, kind, role, url, subject, due) values (case v_kind when 'export' then 'Privacy: send a copy of a member''s data' else 'Privacy: delete a member''s account' end,
    2, 'privacy', 'privacy_' || v_kind, 'support', '/staff/privacy', 'privacy:' || r.id, r.due_at::date);
  return jsonb_build_object('id', r.id, 'notices', jsonb_build_array(
    jsonb_build_object('code', 'account_privacy_received', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'kind', v_kind, 'due_at', r.due_at)),
    jsonb_build_object('code', 'staff_privacy_request', 'to', app.staff_emails('admin', 'support'), 'data', jsonb_build_object('kind', v_kind, 'name', a.name, 'due_at', r.due_at))));
end $$;
create function app.api_privacy_withdraw(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.privacy_request set status = 'withdrawn', done_at = now() where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') and status = 'open';
  if not found then raise exception 'That request is already closed.' using errcode = 'P0001'; end if;
  update app.account_deletion_request set status = 'withdrawn', decided_at = now() where account_id = app.uuid_of(p, 'account_id') and status = 'requested'
    and not exists (select 1 from app.privacy_request where account_id = app.uuid_of(p, 'account_id') and kind = 'delete' and status = 'open');
  update app.todo set done_at = now() where subject = 'privacy:' || (p ->> 'id') and done_at is null;
  return jsonb_build_object('ok', true);
end $$;
-- the export: only the person's own records and nothing about anyone else (other people appear by role only)
create function app.privacy_export(p_account uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'profile', (select jsonb_build_object('name', a.name, 'email', a.email, 'phone', a.phone, 'place', a.place_id, 'bio', a.bio, 'lister_status', a.lister_status, 'lister_answers', a.lister_answers,
       'marketing_email', a.marketing_email, 'created_at', a.created_at, 'last_sign_in_at', a.last_sign_in_at) from app.account a where a.id = p_account),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('title', l.title, 'status', l.status, 'description', l.description, 'rules', l.rules, 'price_day_cents', l.price_day_cents, 'created_at', l.created_at) order by l.created_at), '[]'::jsonb) from app.listing l where l.account_id = p_account),
    'rentals', (select coalesce(jsonb_agg(jsonb_build_object('number', q.number, 'my_side', case when q.renter_id = p_account then 'renter' else 'lister' end, 'item', l.title, 'start_date', q.start_date, 'end_date', q.end_date, 'status', q.status,
       'total_cents', case when q.renter_id = p_account then q.total_cents end, 'earnings_cents', case when q.lister_id = p_account then q.lister_earnings_cents end, 'currency', q.currency) order by q.created_at), '[]'::jsonb)
       from app.rent_request q join app.listing l on l.id = q.listing_id where q.renter_id = p_account or q.lister_id = p_account),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('rental', q.number, 'at', m.at, 'body', m.body) order by m.at), '[]'::jsonb) from app.rent_request_message m join app.rent_request q on q.id = m.request_id
       where not m.staff_only and ((m.from_role = 'renter' and q.renter_id = p_account) or (m.from_role = 'lister' and q.lister_id = p_account))),
    'reviews_written', (select coalesce(jsonb_agg(jsonb_build_object('rating', r.rating, 'body', r.body, 'at', r.created_at)), '[]'::jsonb) from app.review r where r.renter_id = p_account),
    'consents', (select coalesce(jsonb_agg(jsonb_build_object('channel', c.channel, 'status', c.status, 'basis', c.basis, 'at', c.at) order by c.at), '[]'::jsonb) from app.contact_consent c, app.account a
       where a.id = p_account and (c.email = a.email or (a.phone is not null and c.phone = a.phone))),
    'saved_listings', (select coalesce(jsonb_agg(jsonb_build_object('listing', l.title, 'saved_at', s.created_at)), '[]'::jsonb) from app.saved_listing s join app.listing l on l.id = s.listing_id where s.account_id = p_account),
    'made_at', now()) $$;
-- deletion: personal fields go, money rows stay (without the person); refused while a rental is open
create function app.account_erase(p_account uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if exists (select 1 from app.rent_request q where (q.renter_id = p_account or q.lister_id = p_account) and q.status in ('accepted', 'confirmed', 'active', 'disputed')) then
    raise exception 'This member has a rental that is still open. Delete after it closes.' using errcode = 'P0001'; end if;
  update app.listing set status = 'archived', pickup_address = null, pickup_postal = null, pickup_lat = null, pickup_lng = null where account_id = p_account;
  update app.rent_request_message m set body = 'Removed at the member''s request.' from app.rent_request q where q.id = m.request_id
    and ((m.from_role = 'renter' and q.renter_id = p_account) or (m.from_role = 'lister' and q.lister_id = p_account));
  update app.review set body = '', status = 'hidden' where renter_id = p_account;
  delete from app.saved_listing where account_id = p_account;
  delete from app.account_session where account_id = p_account;
  delete from app.account_token where account_id = p_account;
  delete from app.push_device where account_id = p_account;
  update app.account set name = 'Deleted member', email = 'deleted-' || replace(id::text, '-', '') || '@deleted.invalid', phone = null, phone_verified_at = null, password_hash = null,
      bio = null, lister_answers = '{}'::jsonb, marketing_email = false, suspended_at = now(), suspended_reason = 'Deleted at the member''s request', deleted_at = now(), updated_at = now()
   where id = p_account;
  update app.account_deletion_request set status = 'done', decided_at = now() where account_id = p_account and status = 'requested';
end $$;

create function app.d_privacy(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('open', (select coalesce(jsonb_agg(app.privacy_row(r) || jsonb_build_object('name', a.name, 'email', a.email, 'account_id', a.id, 'days_left', greatest(0, extract(day from r.due_at - now())::integer)) order by r.due_at), '[]'::jsonb)
      from app.privacy_request r join app.account a on a.id = r.account_id where r.status = 'open'),
    'recent', (select coalesce(jsonb_agg(x order by x ->> 'done_at' desc), '[]'::jsonb) from (select app.privacy_row(r) || jsonb_build_object('name', a.name) x from app.privacy_request r join app.account a on a.id = r.account_id
      where r.status <> 'open' order by r.done_at desc nulls last limit 30) y)) $$;
create function app.d_privacy_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.privacy_request; a app.account; v_email text; v_first text; v_do text := p ->> 'do';
begin
  perform app.need_role('admin', 'support');
  select * into r from app.privacy_request where id = app.uuid_of(p, 'id') and status = 'open' for update;
  if r.id is null then raise exception 'That request is already closed.' using errcode = 'P0001'; end if;
  select * into a from app.account where id = r.account_id;
  v_email := a.email; v_first := app.first_name(a.name);
  if v_do = 'decline' then
    if length(btrim(coalesce(p ->> 'reason', ''))) < 10 then raise exception 'Write the reason the member will read (at least 10 characters).' using errcode = 'P0001'; end if;
    update app.privacy_request set status = 'declined', done_at = now(), done_by = app.me(), note = left(btrim(p ->> 'reason'), 500) where id = r.id;
    update app.todo set done_at = now() where subject = 'privacy:' || r.id and done_at is null;
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'privacy.declined', r.account_id::text, jsonb_build_object('kind', r.kind));
    return jsonb_build_object('ok', true, 'notices', jsonb_build_array(jsonb_build_object('code', 'account_privacy_declined', 'to', jsonb_build_array(v_email), 'data', jsonb_build_object('first', v_first, 'kind', r.kind, 'reason', btrim(p ->> 'reason')))));
  end if;
  if r.kind = 'export' then
    if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'The download link could not be made.' using errcode = 'P0001'; end if;
    update app.privacy_request set status = 'done', done_at = now(), done_by = app.me(), token_sha256 = p ->> 'token_sha256', link_until = now() + make_interval(days => app.setting_int('privacy_export_days')) where id = r.id;
  else
    perform app.account_erase(r.account_id);
    update app.privacy_request set status = 'done', done_at = now(), done_by = app.me() where id = r.id;
  end if;
  update app.todo set done_at = now() where subject = 'privacy:' || r.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'privacy.' || r.kind, r.account_id::text, jsonb_build_object('request', r.id));
  return jsonb_build_object('ok', true, 'kind', r.kind, 'id', r.id, 'notices', jsonb_build_array(jsonb_build_object('code', case r.kind when 'export' then 'account_privacy_export_ready' else 'account_privacy_deleted' end,
    'to', jsonb_build_array(v_email), 'data', jsonb_build_object('first', v_first, 'id', r.id, 'days', app.setting_int('privacy_export_days')))));
end $$;
-- the download: the signed-in member and the link's token, inside its days
create function app.api_privacy_download(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.privacy_request;
begin
  select * into r from app.privacy_request where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') and kind = 'export' and status = 'done'
     and token_sha256 = p ->> 'token_sha256' and link_until > now();
  if r.id is null then raise exception 'This link has expired or is not yours. Ask for a new copy from your privacy page.' using errcode = 'P0001'; end if;
  update app.privacy_request set downloaded_at = coalesce(downloaded_at, now()) where id = r.id;
  insert into app.audit_log (actor, action, subject, detail) values ('member:' || r.account_id, 'privacy.downloaded', r.account_id::text, jsonb_build_object('request', r.id));
  return app.privacy_export(r.account_id);
end $$;

-- ------------------------------------------------------------------ YP-22 saved listings
alter table app.account add column saved_alerts boolean not null default false;
-- a change worth telling savers about: a lower day price, or a listing that is back to rent
create table app.saved_change (
  id         bigint generated always as identity primary key,
  listing_id uuid not null references app.listing (id) on delete cascade,
  kind       text not null check (kind in ('price_drop', 'back')),
  old_cents  integer,
  new_cents  integer,
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index saved_change_listing on app.saved_change (listing_id);
create index saved_change_due on app.saved_change (id) where sent_at is null;
create function app.saved_change_watch() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.saved_listing where listing_id = new.id) then return new; end if;
  if new.status = 'published' and old.status = 'published' and new.price_day_cents < old.price_day_cents then
    insert into app.saved_change (listing_id, kind, old_cents, new_cents) values (new.id, 'price_drop', old.price_day_cents, new.price_day_cents);
  elsif new.status = 'published' and old.status = 'paused' then
    insert into app.saved_change (listing_id, kind) values (new.id, 'back');
  end if;
  return new;
end $$;
create trigger saved_change after update of price_day_cents, status on app.listing for each row execute function app.saved_change_watch();

create function app.api_saved_toggle(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_account uuid := app.uuid_of(p, 'account_id'); v_listing uuid;
begin
  if not exists (select 1 from app.account where id = v_account and deleted_at is null) then raise exception 'Sign in to save listings.' using errcode = 'P0001'; end if;
  select id into v_listing from app.listing where (id = app.uuid_of(p, 'listing_id') or slug = p ->> 'slug') and status = 'published' and account_id <> v_account;
  if v_listing is null then raise exception 'That listing cannot be saved.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.saved_listing where account_id = v_account and listing_id = v_listing) and coalesce(p ->> 'on', '') <> 'true' then
    delete from app.saved_listing where account_id = v_account and listing_id = v_listing;
    return jsonb_build_object('saved', false);
  end if;
  insert into app.saved_listing (account_id, listing_id) values (v_account, v_listing) on conflict do nothing;
  return jsonb_build_object('saved', true);
end $$;
create function app.api_saved_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('alerts', (select saved_alerts from app.account where id = app.uuid_of(p, 'account_id')),
    'slugs', (select coalesce(jsonb_agg(l.slug), '[]'::jsonb) from app.saved_listing s join app.listing l on l.id = s.listing_id where s.account_id = app.uuid_of(p, 'account_id')),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'slug', l.slug, 'title', l.title, 'status', l.status, 'price_day_cents', l.price_day_cents, 'price_hour_cents', l.price_hour_cents, 'saved_at', s.created_at,
       'photo', (select storage_key from app.listing_photo ph where ph.listing_id = l.id order by ph.created_at limit 1)) order by s.created_at desc), '[]'::jsonb)
       from app.saved_listing s join app.listing l on l.id = s.listing_id where s.account_id = app.uuid_of(p, 'account_id'))) $$;
create function app.api_saved_alerts(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.account set saved_alerts = coalesce((p ->> 'on')::boolean, false), updated_at = now() where id = app.uuid_of(p, 'account_id');
  return jsonb_build_object('alerts', coalesce((p ->> 'on')::boolean, false));
end $$;
-- the lister sees how many saved each listing, never who
create function app.api_saved_counts(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_object_agg(l.id, (select count(*) from app.saved_listing s where s.listing_id = l.id)), '{}'::jsonb) from app.listing l where l.account_id = app.uuid_of(p, 'account_id') $$;

-- the trust tick: saved-listing alerts and privacy requests close to their due date (more jobs join it later)
create function app.api_tick_trust(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb := '[]'::jsonb; c record;
begin
  for c in select x.*, l.title, l.slug from app.saved_change x join app.listing l on l.id = x.listing_id where x.sent_at is null and x.created_at < now() - interval '10 minutes' order by x.id limit 50 for update of x skip locked loop
    v := v || (select coalesce(jsonb_agg(jsonb_build_object('code', case c.kind when 'price_drop' then 'renter_saved_price_drop' else 'renter_saved_back' end, 'to', jsonb_build_array(a.email),
      'data', jsonb_build_object('first', app.first_name(a.name), 'title', c.title, 'slug', c.slug, 'old_cents', c.old_cents, 'new_cents', c.new_cents))), '[]'::jsonb)
      from app.saved_listing s join app.account a on a.id = s.account_id where s.listing_id = c.listing_id and a.saved_alerts and a.deleted_at is null and a.suspended_at is null);
    update app.saved_change set sent_at = now() where id = c.id;
  end loop;
  with due as (update app.privacy_request set reminded_at = now() where status = 'open' and reminded_at is null and due_at < now() + interval '5 days' returning *)
  select v || coalesce(jsonb_agg(jsonb_build_object('code', 'staff_privacy_due', 'to', app.staff_emails('admin', 'support'), 'data', jsonb_build_object('kind', d.kind, 'name', a.name, 'due_at', d.due_at))), '[]'::jsonb)
    into v from due d join app.account a on a.id = d.account_id;
  return jsonb_build_object('notices', v);
end $$;

-- the listing page shows Save or Saved for the signed-in visitor
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $o$'mine', l.account_id is not distinct from v_viewer,$o$,
  $n$'mine', l.account_id is not distinct from v_viewer, 'saved', exists (select 1 from app.saved_listing s where s.listing_id = l.id and s.account_id = v_viewer),$n$);

insert into app.api_allow (name) values ('privacy_mine'), ('privacy_ask'), ('privacy_withdraw'), ('privacy_download'), ('saved_toggle'), ('saved_mine'), ('saved_alerts'), ('saved_counts'), ('tick_trust');
insert into app.door_allow (call, name) values ('admin_read', 'permissions'), ('admin_do', 'permission_set'), ('staff_read', 'privacy'), ('staff_do', 'privacy_decide');
insert into app.door_area (name, area) values ('permissions', 'settings'), ('permission_set', 'settings'), ('privacy', 'users'), ('privacy_decide', 'users');
select app.posture(array['door_area', 'staff_permission', 'privacy_request', 'saved_listing', 'saved_change']);
update app.schema_marker set version = 39, applied_at = now();
