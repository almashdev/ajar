-- Listings: quick add, auto checks, publish or review, photos (ported from carmacars 0032 pipeline (listing part),
-- 0070 listing no roadblocks, 0432 more photos, 0521 steps and photos, 0566 photos any order, 2372 and 2450 photos stuck;
-- adapted: any item, a category and a pickup area in place of vehicle fields). YP-02 approval switches, YP-03 one page form.
create table app.listing (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references app.account (id) on delete cascade,
  status        text not null default 'draft' check (status in ('draft', 'review', 'published', 'photos_needed', 'paused', 'rejected', 'archived')),
  review_reason text,
  slug          text unique,
  title         text not null default '' check (length(title) <= 90),
  category_id   text references app.category (id),
  place_id      text references app.place (id),
  condition     text check (condition in ('new', 'like_new', 'good', 'well_used')),
  description   text not null default '' check (length(description) <= 4000),
  rules         text not null default '' check (length(rules) <= 2000),
  price_day_cents  integer check (price_day_cents is null or price_day_cents between 100 and 10000000),
  price_week_cents integer check (price_week_cents is null or price_week_cents between 100 and 50000000),
  min_days      integer not null default 1 check (min_days between 1 and 30),
  available_from date,
  pickup_address text check (pickup_address is null or length(pickup_address) <= 200),
  pickup_postal  text check (pickup_postal is null or length(pickup_postal) <= 12),
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index listing_account on app.listing (account_id, updated_at desc);
create index listing_public on app.listing (category_id, place_id, published_at desc) where status = 'published';
create index listing_place_public on app.listing (place_id, published_at desc) where status = 'published';
create index listing_review on app.listing (updated_at) where status = 'review';
create trigger listing_touch before update on app.listing for each row execute function app.touch_updated();

create table app.listing_photo (
  id          uuid primary key default gen_random_uuid(),
  listing_id  uuid not null references app.listing (id) on delete cascade,
  sort        integer not null default 0,
  storage_key text not null unique check (storage_key ~ '^listing/[a-z0-9/_.-]+$'),
  alt         text not null default '' check (length(alt) <= 160),
  content_type text not null check (content_type in ('image/jpeg', 'image/png')),
  bytes       integer not null check (bytes > 0),
  status      text not null default 'ready' check (status in ('processing', 'ready', 'failed')),
  created_at  timestamptz not null default now()
);
create index listing_photo_listing on app.listing_photo (listing_id, sort, created_at);

-- Search engines are told when a public page changes; the tick sends what is queued and keeps the outcome as the log.
create table app.indexnow_queue (
  id        bigint generated always as identity primary key,
  path      text not null check (path ~ '^/'),
  queued_at timestamptz not null default now(),
  sent_at   timestamptz,
  outcome   text
);
create index indexnow_due on app.indexnow_queue (queued_at) where sent_at is null;

create function app.slugify(p text) returns text language sql immutable as $$
  select left(btrim(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '-', 'g'), '-'), 60) $$;

-- What a listing still needs before it can be published, as words the form shows beside Publish.
create function app.listing_missing(p_listing uuid) returns text[]
language plpgsql stable security definer set search_path = app as $$
declare l app.listing; m text[] := '{}'; n integer;
begin
  select * into l from app.listing where id = p_listing;
  if l.id is null then return array['Listing']; end if;
  if length(btrim(l.title)) < app.setting_int('listing_min_title') then m := m || format('Title (at least %s characters)', app.setting_int('listing_min_title')); end if;
  if l.category_id is null then m := m || 'Category'::text; end if;
  if l.condition is null then m := m || 'Condition'::text; end if;
  if length(btrim(l.description)) < app.setting_int('listing_min_description') then m := m || format('Description (at least %s characters)', app.setting_int('listing_min_description')); end if;
  if l.price_day_cents is null then m := m || 'Price per day'::text; end if;
  if l.place_id is null then m := m || 'Pickup area'::text; end if;
  select count(*) into n from app.listing_photo where listing_id = p_listing and status = 'ready';
  if n < app.setting_int('listing_min_photos') then m := m || case when app.setting_int('listing_min_photos') = 1 then 'At least 1 photo' else format('At least %s photos', app.setting_int('listing_min_photos')) end; end if;
  return m;
end $$;

-- The pages a listing appears on: told to search engines and rebuilt when it changes (the listings signature).
create function app.listing_touch_public(l app.listing) returns void
language plpgsql security definer set search_path = app as $$
begin
  perform app.live_bump(array['listings']);
  if app.setting_bool('indexnow_enabled') then
    insert into app.indexnow_queue (path)
    select p from unnest(array['/listing/' || l.slug, '/rent', '/rent/' || l.category_id, '/rent/' || l.category_id || '/' || l.place_id, '/in/' || l.place_id]) p
    where p is not null and not exists (select 1 from app.indexnow_queue q where q.path = p and q.sent_at is null);
  end if;
end $$;

create function app.listing_publish(p_listing uuid) returns void
language plpgsql security definer set search_path = app as $$
declare l app.listing; v_slug text;
begin
  select * into l from app.listing where id = p_listing for update;
  if not exists (select 1 from app.listing_photo where listing_id = p_listing and status = 'ready') then
    raise exception 'A listing needs at least one photo before it can be published.' using errcode = 'P0001';
  end if;
  v_slug := coalesce(l.slug, app.slugify(l.title) || '-' || left(replace(l.id::text, '-', ''), 6));
  update app.listing set status = 'published', review_reason = null, slug = v_slug, published_at = coalesce(published_at, now()) where id = p_listing returning * into l;
  -- alt text: the title plus the photo order unless the lister wrote one (YP-03)
  update app.listing_photo p set alt = l.title || ', photo ' || o.n
  from (select id, row_number() over (order by sort, created_at) n from app.listing_photo where listing_id = p_listing) o
  where p.id = o.id and btrim(p.alt) = '';
  perform app.listing_touch_public(l);
  perform app.act('listing', 'A listing was published: ' || app.mask_contact(l.title), '/listing/' || l.slug, 'published', 'listing', l.id::text);
end $$;

-- Send a listing in. Auto checks decide: published by itself, sent to review, or photos needed. Returns {status, missing, reason}.
create function app.listing_submit(p_listing uuid, p_account uuid) returns jsonb
language plpgsql security definer set search_path = app as $$
declare l app.listing; a app.account; m text[]; v_reason text; c app.category;
begin
  select * into l from app.listing where id = p_listing and account_id = p_account for update;
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  select * into a from app.account where id = p_account;
  if a.suspended_at is not null then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  if l.status in ('archived', 'rejected') then raise exception 'This listing is closed. Start a new one.' using errcode = 'P0001'; end if;
  m := app.listing_missing(p_listing);
  if array_length(m, 1) > 0 then
    if l.status in ('published', 'review') or (array_length(m, 1) = 1 and m[1] like 'At least%photo%') then
      update app.listing set status = 'photos_needed' where id = p_listing and m[1] like 'At least%photo%' and array_length(m, 1) = 1;
    end if;
    return jsonb_build_object('status', (select status from app.listing where id = p_listing), 'missing', to_jsonb(m));
  end if;
  if app.setting_bool('require_verified_email') and a.email_verified_at is null then
    raise exception 'Verify your email address to publish. We sent you a link when you signed up.' using errcode = 'P0001';
  end if;
  -- a person who lists becomes a lister; the profile waits for approval when that switch is on (YP-02)
  if a.lister_status = 'none' then
    update app.account set lister_type = coalesce(lister_type, 'individual'), lister_status = case when app.setting_bool('require_lister_approval') then 'pending' else 'approved' end,
      lister_decided_at = case when app.setting_bool('require_lister_approval') then null else now() end where id = p_account returning * into a;
  end if;
  select * into c from app.category where id = l.category_id;
  v_reason := case
    when a.lister_status = 'rejected' then 'lister_rejected'
    when app.setting_bool('require_lister_approval') and a.lister_status <> 'approved' then 'lister_approval'
    when app.setting_bool('require_listing_approval') or c.requires_approval then 'listing_approval'
    when app.has_contact(l.title || ' ' || l.description || ' ' || l.rules) then 'contact_details'
    when l.price_day_cents > app.setting_int('listing_max_price_day_cents') then 'price_check'
  end;
  if v_reason = 'lister_rejected' then raise exception 'Your lister profile was not approved, so this listing cannot be published. Contact support.' using errcode = 'P0001'; end if;
  if v_reason is not null then
    update app.listing set status = 'review', review_reason = v_reason where id = p_listing;
    insert into app.todo (title, priority, source, kind, role, url, subject)
    values (case when v_reason = 'lister_approval' then 'Review a new lister and their listing' else 'Review a listing' end, 2, 'listing', 'listing_review', 'support', '/staff/listings', 'listing:' || p_listing)
    on conflict (subject) where done_at is null do nothing;
    perform app.live_bump(array['listings_review']);
    return jsonb_build_object('status', 'review', 'missing', '[]'::jsonb, 'reason', v_reason);
  end if;
  perform app.listing_publish(p_listing);
  return jsonb_build_object('status', 'published', 'missing', '[]'::jsonb, 'slug', (select slug from app.listing where id = p_listing));
end $$;

-- Staff decide a listing in review.
create function app.listing_decide(p_listing uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = app as $$
declare l app.listing; a app.account;
begin
  select * into l from app.listing where id = p_listing for update;
  if l.id is null or l.status <> 'review' then raise exception 'That listing is not waiting for review.' using errcode = 'P0001'; end if;
  select * into a from app.account where id = l.account_id;
  if p_approve then
    if app.setting_bool('require_lister_approval') and a.lister_status <> 'approved' then raise exception 'Approve the lister profile first.' using errcode = 'P0001'; end if;
    perform app.listing_publish(p_listing);
  else
    if length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why, so the lister can fix it.' using errcode = 'P0001'; end if;
    update app.listing set status = 'rejected', review_reason = left(btrim(p_note), 300) where id = p_listing;
  end if;
  update app.todo set done_at = now() where subject = 'listing:' || p_listing and done_at is null;
  perform app.live_bump(array['listings_review']);
  return jsonb_build_object('status', (select status from app.listing where id = p_listing), 'email', a.email, 'name', a.name, 'title', l.title, 'slug', (select slug from app.listing where id = p_listing), 'note', p_note);
end $$;

-- Staff decide a lister profile. Approving sends the lister's waiting listings through the checks again.
create function app.lister_decide(p_account uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = app as $$
declare a app.account; r record; v_published integer := 0; v jsonb;
begin
  select * into a from app.account where id = p_account for update;
  if a.id is null or a.lister_status not in ('pending', 'rejected', 'approved') then raise exception 'That lister profile is not waiting for a decision.' using errcode = 'P0001'; end if;
  update app.account set lister_status = case when p_approve then 'approved' else 'rejected' end, lister_decided_at = now() where id = p_account;
  update app.todo set done_at = now() where subject = 'lister:' || p_account and done_at is null;
  if p_approve then
    for r in select id from app.listing where account_id = p_account and status = 'review' and review_reason = 'lister_approval' loop
      v := app.listing_submit(r.id, p_account);
      if v ->> 'status' = 'published' then v_published := v_published + 1; update app.todo set done_at = now() where subject = 'listing:' || r.id and done_at is null; end if;
    end loop;
  else
    update app.listing set status = 'paused' where account_id = p_account and status = 'published';
  end if;
  perform app.live_bump(array['listers', 'listings_review']);
  return jsonb_build_object('status', case when p_approve then 'approved' else 'rejected' end, 'published', v_published, 'email', a.email, 'name', a.name);
end $$;

do $$
declare t text;
begin
  foreach t in array array['listing', 'listing_photo', 'indexnow_queue'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on function app.listing_missing(uuid), app.listing_touch_public(app.listing), app.listing_publish(uuid), app.listing_submit(uuid, uuid), app.listing_decide(uuid, boolean, text), app.lister_decide(uuid, boolean) from public, anon, authenticated;
update app.schema_marker set version = 9, applied_at = now();
