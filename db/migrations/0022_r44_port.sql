-- 0022: what the reference platform's release 44 changed that applies to Ajar.
-- Reference: ported in shape from carmacars 2790 (Sales reads only their own leads, two restrictive policies; here the door's read
-- models, since staff reach the data only through the door), 2792 (which cars are free: here which listings are free for
-- given dates, with the reason and the next free start), 2830 (the owner's rental history: here the lister's, owner-safe
-- fields only), 2781 (a cancellation counts only for the charge kept) and 2780 (listing photos record the standard they
-- were made under, so a photo made before a standard is made again; the image edits arrive with the R4 photo studio,
-- from originals only, never an image service that edits the photo).

-- ------------------------------------------------------------------ Sales reads only their own leads
-- The hub's Sales function maps to the 'marketing' role here (src/server/staff.ts). A person in that role reads and changes
-- only the leads they own (assigned to them, or that they took). Everyone else keeps the whole list.
create function app.lead_mine_only() returns boolean language sql stable as $$ select app.role_in('marketing') $$;
create function app.lead_seen(p_owner uuid) returns boolean language sql stable as $$ select not app.lead_mine_only() or p_owner is not distinct from app.me() and p_owner is not null $$;

create or replace function app.d_leads(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'created_at', created_at, 'status', status, 'source', source, 'form', form, 'name', name, 'email', email, 'phone', phone, 'message', message, 'owner_id', owner_id,
    'owner', (select name from app.staff s where s.id = l.owner_id), 'next_step', next_step, 'last_contact_at', last_contact_at) order by created_at desc), '[]'::jsonb)
  from (select * from app.lead where ((nullif(p ->> 'status', '') is null and status in ('new', 'contacted', 'qualified', 'quoted')) or status = p ->> 'status') and app.lead_seen(owner_id)
        order by created_at desc limit 200) l $$;
create or replace function app.d_lead(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select to_jsonb(l) - 'dedupe' - 'visitor' || jsonb_build_object('notes', (select coalesce(jsonb_agg(jsonb_build_object('at', n.at, 'body', n.body, 'author', (select name from app.staff s where s.id = n.author)) order by n.at desc), '[]'::jsonb) from app.lead_note n where n.lead_id = l.id),
    'staff', (select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from app.staff where active))
  from app.lead l where l.id = app.uuid_of(p, 'id') and app.lead_seen(l.owner_id) $$;
create function app.lead_guard(p_id uuid) returns void language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.lead where id = p_id and app.lead_seen(owner_id)) then raise exception 'That lead was not found.' using errcode = 'P0001'; end if;
end $$;
create or replace function app.d_lead_assign(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid := coalesce(app.uuid_of(p, 'staff_id'), app.me());
begin
  if app.lead_mine_only() then raise exception 'Leads are given out by an Admin or Support.' using errcode = '42501'; end if;
  if not exists (select 1 from app.staff where id = v and active) then raise exception 'That person does not hold a role here.' using errcode = 'P0001'; end if;
  update app.lead set owner_id = v, updated_at = now() where id = app.uuid_of(p, 'id');
  if not found then raise exception 'That lead was not found.' using errcode = 'P0001'; end if;
  update app.alert set read_at = now() where code = 'lead_unassigned' and url = '/staff/leads/' || (p ->> 'id') and read_at is null;
  perform app.live_bump(array['leads', 'alerts']);
  return jsonb_build_object('ok', true);
end $$;
create or replace function app.d_lead_status(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.lead_guard(app.uuid_of(p, 'id'));
  if not (p ->> 'status' = any (array['new', 'contacted', 'qualified', 'quoted', 'won', 'lost', 'spam'])) then raise exception 'Choose a status from the list.' using errcode = 'P0001'; end if;
  update app.lead set status = p ->> 'status', last_contact_at = case when p ->> 'status' = 'contacted' then now() else last_contact_at end, next_step = coalesce(nullif(left(p ->> 'next_step', 200), ''), next_step), updated_at = now() where id = app.uuid_of(p, 'id');
  if not found then raise exception 'That lead was not found.' using errcode = 'P0001'; end if;
  perform app.live_bump(array['leads']);
  return jsonb_build_object('ok', true);
end $$;
create or replace function app.d_lead_note(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.lead_guard(app.uuid_of(p, 'id'));
  if length(btrim(coalesce(p ->> 'text', ''))) = 0 or length(p ->> 'text') > 2000 then raise exception 'Write a note of up to 2,000 characters.' using errcode = 'P0001'; end if;
  insert into app.lead_note (lead_id, body, author) values (app.uuid_of(p, 'id'), btrim(p ->> 'text'), app.me());
  update app.lead set last_contact_at = now(), updated_at = now() where id = app.uuid_of(p, 'id');
  return jsonb_build_object('ok', true);
exception when foreign_key_violation or not_null_violation then raise exception 'That lead was not found.' using errcode = 'P0001';
end $$;

-- The hub reads leads for the person looking (the actor): the route passes only_owner for the Sales role.
create or replace function app.api_int_leads(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(app.lead_row(l) order by l.created_at desc, l.id desc), '[]'::jsonb) from (
    select * from app.lead where (nullif(p ->> 'status', '') is null or status = p ->> 'status') and (app.uuid_of(p, 'assignee') is null or owner_id = app.uuid_of(p, 'assignee'))
      and (app.uuid_of(p, 'only_owner') is null or owner_id = app.uuid_of(p, 'only_owner'))
      and (nullif(p ->> 'q', '') is null or name ilike '%' || (p ->> 'q') || '%')
      and (nullif(p ->> 'from', '') is null or created_at >= (p ->> 'from')::date) and (nullif(p ->> 'to', '') is null or created_at < (p ->> 'to')::date + 1)
      and (p ->> 'cursor_at' is null or (created_at, id) < ((p ->> 'cursor_at')::timestamptz, (p ->> 'cursor_id')::uuid))
    order by created_at desc, id desc limit (p ->> 'limit')::integer + 1) l $$;
create or replace function app.api_int_lead(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.lead_row(l) || jsonb_build_object('email', l.email, 'phone', l.phone, 'notes', (select coalesce(jsonb_agg(jsonb_build_object('at', n.at, 'staff_id', n.author::text, 'text', n.body) order by n.at desc), '[]'::jsonb) from app.lead_note n where n.lead_id = l.id))
  from app.lead l where l.id = app.uuid_of(p, 'id') and (app.uuid_of(p, 'only_owner') is null or l.owner_id = app.uuid_of(p, 'only_owner')) $$;

-- A Call on the shared line: the number of a lead or an account, read by id for the staff member asking (the browser
-- never sends a number). The call itself is placed in the hub (kit requestHubCall).
create function app.d_call_target(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  if p ->> 'kind' = 'lead' then
    select jsonb_build_object('phone', l.phone, 'name', l.name, 'about', jsonb_build_object('kind', 'lead', 'id', l.id)) into v from app.lead l where l.id = app.uuid_of(p, 'id') and app.lead_seen(l.owner_id);
  elsif p ->> 'kind' = 'account' then
    select jsonb_build_object('phone', a.phone, 'name', a.name, 'about', jsonb_build_object('kind', 'account', 'id', a.id)) into v from app.account a where a.id = app.uuid_of(p, 'id');
  elsif p ->> 'kind' = 'request' then
    select jsonb_build_object('phone', a.phone, 'name', a.name, 'about', jsonb_build_object('kind', 'rental', 'id', q.number)) into v
      from app.rent_request q join app.account a on a.id = case when p ->> 'side' = 'lister' then q.lister_id else q.renter_id end where q.id = app.uuid_of(p, 'id');
  end if;
  if v is null or v ->> 'phone' is null then raise exception 'There is no phone number to call.' using errcode = 'P0001'; end if;
  return v;
end $$;

-- ------------------------------------------------------------------ which listings are free
-- For a pickup and a return: every live listing, free or not with the reason (booked, blocked, closed, not yet
-- available) and the next start with the same length free in the next 90 days. Free first. No renter is named.
create function app.d_availability(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_from date; v_to date; v_len integer;
begin
  begin v_from := (p ->> 'from')::date; v_to := (p ->> 'to')::date; exception when others then v_from := null; end;
  if v_from is null or v_to is null or v_to < v_from then raise exception 'Choose a pickup day and a return day on or after it.' using errcode = 'P0001'; end if;
  if v_to - v_from > 92 then raise exception 'Choose at most 93 days.' using errcode = 'P0001'; end if;
  v_len := v_to - v_from;
  return (select coalesce(jsonb_agg(x order by (x ->> 'free')::boolean desc, x ->> 'title'), '[]'::jsonb) from (
    select jsonb_build_object('id', l.id, 'slug', l.slug, 'title', l.title, 'category', l.category_id, 'place', l.place_id, 'units', l.units, 'price_day_cents', l.price_day_cents,
      'free', f.free_units > 0, 'free_units', greatest(f.free_units, 0),
      'reason', case when f.free_units > 0 then null
                     when l.available_from is not null and l.available_from > v_from then 'not_yet'
                     when exists (select 1 from generate_series(v_from, v_to, interval '1 day') d where app.is_closed(l, d::date)) then 'closed'
                     when exists (select 1 from app.listing_block b where b.listing_id = l.id and daterange(b.start_date, b.end_date, '[]') && daterange(v_from, v_to, '[]')) then 'blocked'
                     else 'booked' end,
      'next_free', case when f.free_units > 0 then null else (select min(s::date) from generate_series(v_from + 1, v_from + 90, interval '1 day') s
                       where app.units_free(l, s::date, s::date + v_len) > 0 and (l.available_from is null or l.available_from <= s::date)) end) as x
      from app.listing l, lateral (select case when l.available_from is not null and l.available_from > v_from then 0 else app.units_free(l, v_from, v_to) end as free_units) f
     where l.status = 'published'
       and (nullif(p ->> 'category', '') is null or l.category_id = p ->> 'category')
       and (nullif(p ->> 'place', '') is null or l.place_id = p ->> 'place')
       and (nullif(p ->> 'max_day', '') is null or l.price_day_cents <= round((p ->> 'max_day')::numeric * 100))
     limit 300) y);
exception when invalid_text_representation then raise exception 'The highest price a day must be a number.' using errcode = 'P0001';
end $$;

-- ------------------------------------------------------------------ the lister's rental history
-- Every rental on the lister's listings, oldest first (or newest), 50 a page, one listing or all, with totals at the top.
-- Owner-safe fields only: number, item, days, status, what the lister earns. Never the renter, contact details, payment
-- details, deposits or notes; never a request, an open offer or an unpaid one; a cancelled rental is listed only when a
-- charge was kept, and counts only the kept amount (before tax, less the commission at its rate).
create function app.kept_cents(q app.rent_request) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(sum(x.captured_cents - x.refunded_cents), 0)::bigint from app.payment x where x.reference = q.number and x.kind in ('charge', 'manual') and x.status = 'succeeded' $$;
create function app.history_earnings(q app.rent_request) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select case when q.status in ('cancelled', 'expired') then
           (select (k - round(k * coalesce(q.commission_bps, 0) / 10000.0))::bigint from (select least(app.kept_cents(q), q.subtotal_cents::bigint) as k) z)
         else coalesce(q.lister_earnings_cents, q.subtotal_cents - coalesce(q.commission_cents, 0))::bigint end $$;
create function app.api_rental_history(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with h as (
    select q.id, q.number, q.listing_id, l.title, q.start_date, q.end_date, q.days, q.status, app.history_earnings(q) as earnings
      from app.rent_request q join app.listing l on l.id = q.listing_id
     where q.lister_id = app.uuid_of(p, 'account_id') and q.renter_id <> q.lister_id
       and (app.uuid_of(p, 'listing_id') is null or q.listing_id = app.uuid_of(p, 'listing_id'))
       and (q.status in ('confirmed', 'active', 'returned', 'closed', 'disputed') or (q.status in ('cancelled', 'expired') and app.kept_cents(q) > 0)))
  select jsonb_build_object(
    'count', (select count(*) from h), 'days', (select coalesce(sum(days), 0) from h), 'earnings_cents', (select coalesce(sum(earnings), 0) from h),
    'listings', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title) order by l.title), '[]'::jsonb) from app.listing l where l.account_id = app.uuid_of(p, 'account_id') and l.status <> 'archived'),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'title', r.title, 'start_date', r.start_date, 'end_date', r.end_date, 'days', r.days, 'earnings_cents', r.earnings,
               'status', case when r.status in ('confirmed') and r.start_date > current_date then 'upcoming' when r.status in ('confirmed', 'active') then 'on_rent'
                              when r.status in ('cancelled', 'expired') then 'cancelled_kept' else 'completed' end)
               order by case when p ->> 'order' = 'newest' then r.start_date end desc, r.start_date, r.number), '[]'::jsonb)
             from (select * from h order by case when p ->> 'order' = 'newest' then start_date end desc, start_date, number
                    offset greatest(coalesce((p ->> 'page')::integer, 1) - 1, 0) * 50 limit 50) r)) $$;

-- ------------------------------------------------------------------ listing photos: the standard each was made under
-- 2780's structure: a photo records the standard it was made under (null: as uploaded) and keeps its original, so a
-- change of standard makes the photo again from the original, never from an edited copy. The edits themselves (the R4
-- photo studio, Gemini from originals) are not switched on yet; app.photo_redo_due lists what a new standard would redo.
insert into app.setting (key, value, label, grp, is_public) values
  ('photo_standard', '0', 'Listing photo standard (photos made under an older one are made again from their original)', 'listings', false)
on conflict (key) do nothing;
alter table app.listing_photo add column made_standard integer, add column original_key text check (original_key is null or original_key ~ '^listing/[a-z0-9/_.-]+$');
create function app.photo_redo_due(p_limit integer default 20) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'listing_id', x.listing_id, 'original_key', coalesce(x.original_key, x.storage_key))), '[]'::jsonb) from (
    select ph.* from app.listing_photo ph join app.listing l on l.id = ph.listing_id
     where l.status = 'published' and ph.status = 'ready' and (select (value #>> '{}')::integer from app.setting where key = 'photo_standard') > 0
       and coalesce(ph.made_standard, 0) < (select (value #>> '{}')::integer from app.setting where key = 'photo_standard')
     order by ph.sort, ph.created_at limit greatest(1, least(p_limit, 100))) x $$;

insert into app.api_allow (name) values ('rental_history');
insert into app.door_allow (call, name) values ('staff_read', 'availability'), ('staff_read', 'call_target');
revoke all on function app.lead_mine_only(), app.lead_seen(uuid), app.lead_guard(uuid), app.d_call_target(jsonb), app.d_availability(jsonb), app.kept_cents(app.rent_request),
  app.history_earnings(app.rent_request), app.api_rental_history(jsonb), app.photo_redo_due(integer) from public;
select app.posture(array[]::text[]);
update app.schema_marker set version = 22, applied_at = now();
