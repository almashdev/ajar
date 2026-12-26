-- 0226 REQ-051: renters rent through Ajar, never directly from a rental business. 1. No public read gives a way to reach
-- a business: no phone, no website, no page address, a map point rounded to about a kilometre. Names stay, and one setting
-- switches them off. 2. A request carries the renter's details and needs no account first. 3. A business is told it has a
-- lead, never who the renter is. 4. After a yes, our team finishes the booking.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('shop_names_public', 'true', 'Rental businesses that have not joined: show their names to visitors', 'sourcing', false);

create function app.shop_public_name(p_name text, p_place text, p_joined boolean) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select case when p_joined or coalesce(app.setting_bool('shop_names_public'), true) then p_name
    else 'A rental business' || coalesce(' in ' || (select name from app.place where id = p_place), '') end $$;
revoke all on function app.shop_public_name(text, text, boolean) from public, anon, authenticated, service_role;

-- ===== 1. what a visitor can read about a business =====
select pg_temp.patch_fn('app.api_shops(jsonb)'::regprocedure, $o$'name', b.name,$o$, $n$'name', app.shop_public_name(b.name, b.place_id, b.claimed_at is not null),$n$);
select pg_temp.patch_fn('app.api_shops(jsonb)'::regprocedure, $o$'lat', b.lat, 'lng', b.lng, 'phone', b.phone,$o$, $n$'lat', round(b.lat::numeric, 2), 'lng', round(b.lng::numeric, 2),$n$);
select pg_temp.patch_fn('app.api_shops(jsonb)'::regprocedure, $o$
        'website', case when b.website ~* '^https?://[^\s<>"]+$' then b.website end, 'joined'$o$, $n$
        'joined'$n$);
select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, $o$'title', i.title,$o$, $n$'title', app.mask_contact(i.title),$n$);
select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, $o$'url', i.url, $o$, $n$$n$);
select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, $o$'business', b.name,$o$, $n$'business', app.shop_public_name(b.name, b.place_id, b.claimed_at is not null),$n$);
select pg_temp.patch_fn('app.stock_row(uuid,text,text,integer,integer,integer,integer,text,timestamp with time zone,text,text,text,boolean,numeric)'::regprocedure,
  $o$'title', p_title,$o$, $n$'title', app.mask_contact(p_title),$n$);
select pg_temp.patch_fn('app.stock_row(uuid,text,text,integer,integer,integer,integer,text,timestamp with time zone,text,text,text,boolean,numeric)'::regprocedure,
  $o$'url', p_url, $o$, $n$$n$);
select pg_temp.patch_fn('app.stock_row(uuid,text,text,integer,integer,integer,integer,text,timestamp with time zone,text,text,text,boolean,numeric)'::regprocedure,
  $o$'shop', p_shop,$o$, $n$'shop', app.shop_public_name(p_shop, p_place, p_joined),$n$);
-- the photo keeps its credit by name; the link to the business's page is gone
select pg_temp.patch_fn('app.source_photo(app.source_item,app.source_business,boolean)'::regprocedure,
  $o$jsonb_build_object('name', b.name, 'url', coalesce(i.photo_url, i.url, b.website))$o$,
  $n$jsonb_build_object('name', app.shop_public_name(b.name, b.place_id, b.claimed_at is not null))$n$);

-- ===== 2. the request =====
alter table app.item_ask
  add column renter_phone text check (renter_phone is null or app.is_e164(renter_phone)),
  add column handover text not null default 'pickup' check (handover in ('pickup', 'delivery')),
  add column handover_address text check (length(handover_address) <= 300),
  add column time_from text check (time_from ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  add column time_to text check (time_to ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  add column quantity integer not null default 1 check (quantity between 1 and 500),
  add column heard text check (length(heard) <= 40);

-- a signed in renter, or a guest by name, email and phone: the address gets an account without a password (set one by
-- "forgot password") and no marketing unless they tick it
create function app.ask_renter(p jsonb) returns uuid language plpgsql security definer set search_path = app, pg_temp as $$
declare v uuid := app.uuid_of(p, 'account_id'); v_owned boolean; v_email text := lower(btrim(coalesce(p ->> 'email', '')));
  v_name text := left(btrim(btrim(coalesce(p ->> 'first', '')) || ' ' || btrim(coalesce(p ->> 'last', ''))), 80);
begin
  if v is not null then return v; end if;
  if length(btrim(coalesce(p ->> 'first', ''))) = 0 or length(btrim(coalesce(p ->> 'last', ''))) = 0 then raise exception 'Enter your first and last name.' using errcode = 'P0001'; end if;
  if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]{2,}$' or length(v_email) > 200 then raise exception 'Enter your full email address.' using errcode = 'P0001'; end if;
  -- an address that has a password or was proven belongs to somebody: they sign in, a stranger cannot ask in their name
  select id, password_hash is not null or email_verified_at is not null into v, v_owned from app.account where email = v_email and deleted_at is null;
  if v_owned then raise exception 'This email has an Ajar account. Sign in, then send your request.' using errcode = 'P0001'; end if;
  if v is not null then return v; end if;
  v := app.account_register(v_email, null, v_name);
  update app.account set marketing_email = coalesce((p ->> 'marketing')::boolean, false) where id = v;
  return v;
end $$;
revoke all on function app.ask_renter(jsonb) from public, anon, authenticated, service_role;

select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $o$  v_start date := $o$, $n$  v_renter uuid; v_start date := $n$);
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $o$  select * into r from app.account where id = app.uuid_of(p, 'account_id');$o$,
  $n$  if coalesce(p ->> 'phone', '') = '' or not app.is_e164(p ->> 'phone') then raise exception 'Enter a phone number with the area code.' using errcode = 'P0001'; end if;
  if p ->> 'handover' = 'delivery' and length(btrim(coalesce(p ->> 'address', ''))) < 5 then raise exception 'Add the delivery address.' using errcode = 'P0001'; end if;
  v_renter := app.ask_renter(p);
  select * into r from app.account where id = v_renter;$n$);
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $o$  returning * into v;
  insert into app.ask_chain$o$, $n$  returning * into v;
  update app.item_ask set renter_phone = p ->> 'phone', handover = case when p ->> 'handover' = 'delivery' then 'delivery' else 'pickup' end,
    handover_address = case when p ->> 'handover' = 'delivery' then left(btrim(p ->> 'address'), 300) end,
    time_from = nullif(p ->> 'time_from', ''), time_to = nullif(p ->> 'time_to', ''),
    quantity = greatest(least(coalesce(nullif(p ->> 'quantity', '')::integer, 1), 500), 1), heard = nullif(left(p ->> 'heard', 40), '')
    where id = v.id returning * into v;
  update app.account set phone = p ->> 'phone' where id = r.id and phone is null and app.uuid_of(p, 'account_id') is not null;
  insert into app.ask_chain$n$);

-- a request passed on to another business keeps the renter's details
create function app.item_ask_carry() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.hop > 0 and new.renter_phone is null then
    select a.renter_phone, a.handover, a.handover_address, a.time_from, a.time_to, a.quantity, a.heard
      into new.renter_phone, new.handover, new.handover_address, new.time_from, new.time_to, new.quantity, new.heard
      from app.item_ask a where a.chain_id = new.chain_id and a.hop = 0;
    new.handover := coalesce(new.handover, 'pickup'); new.quantity := coalesce(new.quantity, 1);
  end if;
  return new;
end $$;
revoke all on function app.item_ask_carry() from public, anon, authenticated, service_role;
create trigger item_ask_carry before insert on app.item_ask for each row execute function app.item_ask_carry();

-- ===== 3. the business learns of a lead, never of the person =====
select pg_temp.patch_fn('app.item_ask_notify(uuid)'::regprocedure, $o$app.first_name(r.name) || ' asked for '$o$, $n$'A renter asked for '$n$);
select pg_temp.patch_fn('app.item_ask_notify(uuid)'::regprocedure, $o$'renter_first', app.first_name(r.name), $o$, $n$'renter_first', 'A renter', $n$);
select pg_temp.patch_fn('app.api_item_ask_decide(jsonb)'::regprocedure, $o$'renter_first', app.first_name(r.name), $o$, $n$'renter_first', 'The renter', $n$);
-- the first account update of 0114 named the renter; the notice function writes none since 0142
select pg_temp.patch_fn('app.leads_mine(jsonb)'::regprocedure, $o$'renter_first', app.first_name(r.name),$o$, $n$'renter_first', case when a.kind = 'ask' then 'A renter' else app.first_name(r.name) end,$n$);

-- a business reads what was asked for, never the address, the free text or anything else that could name the person
create function app.ask_brief(p_ask uuid) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select concat_ws('. ', case when a.quantity > 1 then a.quantity || ' of them' end, case when a.handover = 'delivery' then 'Wants delivery' else 'Picks up' end,
      nullif(concat_ws(' to ', 'From ' || a.time_from, 'until ' || a.time_to), '')) from app.item_ask a where a.id = p_ask $$;
revoke all on function app.ask_brief(uuid) from public, anon, authenticated, service_role;
select pg_temp.patch_fn('app.item_ask_notify(uuid)'::regprocedure, $o$'message', coalesce(a.message, '')$o$, $n$'message', app.ask_brief(a.id)$n$);
select pg_temp.patch_fn('app.leads_mine(jsonb)'::regprocedure, $o$'message', a.message, 'created_at'$o$, $n$'message', case when a.kind = 'ask' then app.ask_brief(a.id) else a.message end, 'created_at'$n$);
-- the search map and the feed: the same name rule, a rounded point, no contact hidden in a title
select pg_temp.patch_fn('app.map_shops(jsonb, numeric, numeric)'::regprocedure, $o$select x.id, x.slug, x.name, x.lat,$o$, $n$select x.id, x.slug, app.shop_public_name(x.name, x.place_id, x.claimed_at is not null) as name, x.lat,$n$);
select pg_temp.patch_fn('app.map_shops(jsonb, numeric, numeric)'::regprocedure, $o$round(top.lat, 4), 'lng', round(top.lng, 4)$o$, $n$round(top.lat, 2), 'lng', round(top.lng, 2)$n$);
select pg_temp.patch_fn('app.map_shops(jsonb, numeric, numeric)'::regprocedure, $o$'id', i.id, 'title', i.title,$o$, $n$'id', i.id, 'title', app.mask_contact(i.title),$n$);
select pg_temp.patch_fn('app.api_feed(jsonb)'::regprocedure, $o$'id', i.id, 'title', i.title, 'category_id'$o$, $n$'id', i.id, 'title', app.mask_contact(i.title), 'category_id'$n$);
select pg_temp.patch_fn('app.api_feed(jsonb)'::regprocedure, $o$'by', b.name, 'by_url'$o$, $n$'by', app.shop_public_name(b.name, b.place_id, b.claimed_at is not null), 'by_url'$n$);

-- a passed-on request never becomes a rent request on a business's own listing: that would name the renter to it
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, $o$and l.account_id <> c.renter_id and o.suspended_at is null$o$,
  $n$and l.account_id <> c.renter_id and not exists (select 1 from app.source_business sb where sb.account_id = l.account_id) and o.suspended_at is null$n$);

-- ===== 4. a yes is ours to finish: neither side gets the other's details =====
create function app.item_ask_yes() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if new.item_id is not null and new.status = 'answered' and old.status <> 'answered' then
    insert into app.todo (title, priority, source, kind, role, url, subject)
    select left(b.name || ' said yes to ' || i.title || '. Finish the booking and payment with the renter', 200), 1, 'request', 'lead_chase', 'support', '/staff/sourcing', 'book:' || new.chain_id
      from app.source_item i join app.source_business b on b.id = i.business_id where i.id = new.item_id
    on conflict do nothing;
  end if;
  return null;
end $$;
revoke all on function app.item_ask_yes() from public, anon, authenticated, service_role;
create trigger item_ask_yes after update of status on app.item_ask for each row execute function app.item_ask_yes();

-- what the renter asked beyond the days, in one line
create function app.ask_needs(p_ask uuid) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select concat_ws('. ', case when a.quantity > 1 then a.quantity || ' of them' end,
      case when a.handover = 'delivery' then 'Delivery to ' || a.handover_address else 'Picks up' end,
      nullif(concat_ws(' to ', 'From ' || a.time_from, 'until ' || a.time_to), ''), a.message) from app.item_ask a where a.id = p_ask $$;
revoke all on function app.ask_needs(uuid) from public, anon, authenticated, service_role;

-- the team that finishes reads who to write to; a business never does
select pg_temp.patch_fn('app.chase_counts()'::regprocedure, $o$'renter_first', app.first_name(r.name), 'title'$o$,
  $n$'renter_first', app.first_name(r.name), 'renter', r.name, 'renter_email', r.email, 'renter_phone', a.renter_phone, 'needs', app.ask_needs(a.id), 'title'$n$);
select pg_temp.patch_fn('app.chase_counts()'::regprocedure, $o$  select jsonb_build_object('asked', $o$, $n$  select jsonb_build_object('finish', coalesce((select jsonb_agg(f order by f ->> 'at' desc) from (
      select jsonb_build_object('chain_id', y.chain_id, 'at', y.answered_at, 'title', i.title, 'business', b.name, 'business_phone', b.phone, 'renter', r.name, 'renter_email', r.email, 'renter_phone', y.renter_phone,
          'needs', app.ask_needs(y.id), 'start_date', coalesce(y.offer_start, y.start_date), 'end_date', coalesce(y.offer_end, y.end_date)) as f
        from app.todo t join app.item_ask y on t.subject = 'book:' || y.chain_id and y.status = 'answered' and y.item_id is not null
        join app.source_item i on i.id = y.item_id join app.source_business b on b.id = i.business_id join app.account r on r.id = y.renter_id
       where t.done_at is null order by y.answered_at desc limit 20) z), '[]'::jsonb), 'asked', $n$);

update app.schema_marker set version = 226, applied_at = now();
