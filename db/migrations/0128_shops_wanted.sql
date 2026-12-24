-- 0128 REQ-031: a renter finds the real rental shops wherever they look, and an empty result offers a next step.
-- 1. Every open shop has a page address, an area and one public read. 2. A visitor can say "this is my business" or "remove it":
-- a note and a To do for Support, never an email to the business. 3. "Tell us what you need": a wanted request is a quote request
-- of another kind; the renter hears when a matching listing goes live, and listers nearby see what people want.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('seo_min_shops', '3', 'Search pages: a place page may be listed in search with this many rental shops and no listings', 'seo', false),
  ('seo_shop_min_facts', '4', 'Search pages: facts a rental shop page needs before search engines may list it', 'seo', false),
  ('wanted_radius_km', '30', 'Wanted: how far from the renter a new listing may be, in km', 'quotes', false),
  ('wanted_open_max', '5', 'Wanted: the most open wanted requests one person may have', 'quotes', false),
  ('wanted_alerts_max', '5', 'Wanted: the most matching listings one request tells the renter about', 'quotes', false);

-- ===== the shops =====
-- words: what people type for this kind. narrow: the kind is one thing, so only its words match, never its whole category.
alter table app.source_tag add column words text not null default '', add column narrow boolean not null default true;
update app.source_tag t set words = v.words, narrow = v.narrow from (values
  ('ski', 'ski, skis, ski boots, ski poles', true), ('snowboard', 'snowboard, snowboards, snowboard boots', true), ('snowshoe', 'snowshoe, snowshoes', true),
  ('boat', 'boat, boats, pontoon, fishing boat, motorboat', true), ('canoe', 'canoe, canoes', true), ('kayak', 'kayak, kayaks', true),
  ('paddleboard', 'paddleboard, paddle board, sup', true), ('sup', 'paddleboard, paddle board, sup', true),
  ('av', 'audio, video, speaker, speakers, pa system, microphone, projector, projection screen, sound system, dj, mixer, camera, lens, lighting, stage lights, karaoke, tv, monitor', false),
  ('bin', 'bin, dumpster, disposal bin, roll off bin, garbage bin', true),
  ('equipment', 'generator, excavator, mini excavator, skid steer, compressor, air compressor, scaffolding, scissor lift, boom lift, lift, plate compactor, trencher, stump grinder, wood chipper, concrete mixer, pump, heater, dehumidifier, pressure washer, floor sander, carpet cleaner, aerator, log splitter, ladder', false),
  ('general', '', false),
  ('costume', 'costume, costumes, mascot, cosplay, halloween costume', true),
  ('formal_wear', 'tuxedo, tuxedos, suit, suits, gown, wedding dress, prom dress, formal wear, bridesmaid dress, evening dress', true),
  ('furniture', 'furniture, sofa, couch, bed, mattress, dining table, desk, office chair, staging', false),
  ('camping', 'camping, camp stove, sleeping bag, backpack, camping tent, cooler, lantern, camp chair', false), ('tent', 'tent, tents, marquee, canopy', true),
  ('party', 'party, party tent, tent, marquee, canopy, table, tables, chair, chairs, linen, tablecloth, bouncy castle, bounce house, inflatable, dance floor, chafing dish, glassware, dinnerware, popcorn machine, cotton candy machine, balloon arch, backdrop, stage, arch, patio heater', false),
  ('photo_booth', 'photo booth, photobooth', true),
  ('bicycle', 'bike, bikes, bicycle, bicycles, road bike, mountain bike, hybrid bike, city bike, kids bike, tandem', true), ('ebike', 'e-bike, ebike, electric bike', true), ('scooter', 'scooter, electric scooter', true),
  ('tool_hire', 'tool, tools, drill, hammer drill, saw, tile saw, chainsaw, sander, floor sander, nail gun, jackhammer, demolition hammer, ladder, pressure washer, generator, compressor, tiller, aerator, carpet cleaner, wet vac', false),
  ('tools', 'tool, tools, drill, hammer drill, saw, tile saw, chainsaw, sander, floor sander, nail gun, jackhammer, demolition hammer, ladder, pressure washer, generator, compressor, tiller, aerator, carpet cleaner, wet vac', false),
  ('car', 'car, cars, van', true), ('trailer', 'trailer, trailers, utility trailer, cargo trailer, enclosed trailer', true)) v(tag, words, narrow) where v.tag = t.tag;
update app.source_tag set label = 'General equipment' where tag = 'general' and label = 'General';
update app.source_item set title = 'General equipment rental' where tag = 'general' and title = 'General rental';

alter table app.source_business add column slug text unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'), add column area text check (length(area) <= 160), add column changed_at timestamptz not null default now();
create function app.source_business_page() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v_town text; v_base text;
begin
  if tg_op = 'UPDATE' and (new.name, new.phone, new.website, new.listed, new.place_id, new.opted_out_at, new.claimed_at)
       is distinct from (old.name, old.phone, old.website, old.listed, old.place_id, old.opted_out_at, old.claimed_at) then new.changed_at := now(); end if;
  -- the page address is set once, so a link to it keeps working when the name changes
  if new.slug is null then
    select name into v_town from app.place where id = new.place_id;
    v_base := app.slugify(translate(regexp_replace(new.name, '[''’`.]', '', 'g'), 'àâäáãçéèêëíîïñóôöõúùûüÀÂÄÁÃÇÉÈÊËÍÎÏÑÓÔÖÕÚÙÛÜ', 'aaaaaceeeeiiinoooouuuuAAAAACEEEEIIINOOOOUUUU'));
    v_base := btrim(coalesce(nullif(v_base, ''), 'rental-shop'), '-');
    if position(app.slugify(v_town) in v_base) = 0 then v_base := v_base || '-' || left(app.slugify(v_town), 14); end if;
    v_base := btrim(v_base, '-');
    if v_base in ('town', 'kind') or exists (select 1 from app.source_business x where x.slug = v_base) then v_base := v_base || '-' || left(md5(new.id::text), 5); end if;
    new.slug := v_base;
  end if;
  if new.area is null and new.lat is not null then
    new.area := (select g.name from app.geo_place g where g.feature = 'neighbourhood' and g.lat between new.lat - 0.03 and new.lat + 0.03 and g.lng between new.lng - 0.04 and new.lng + 0.04
      and app.geo_km(new.lat, new.lng, g.lat, g.lng) <= 3 order by app.geo_km(new.lat, new.lng, g.lat, g.lng) limit 1);
  end if;
  return new;
end $$;
create trigger source_business_page before insert or update on app.source_business for each row execute function app.source_business_page();
do $$ declare r record; begin
  -- one row at a time, so each address sees the ones before it
  for r in select id from app.source_business where slug is null order by imported_at, id loop update app.source_business set updated_at = updated_at where id = r.id; end loop;
end $$;
alter table app.source_business alter column slug set not null;

-- the one gate for everything a visitor sees of a shop: listed, not removed, the account in order, and not a kind the GTA
-- sends to its own site (boats, cars)
create view app.shop_open_item with (security_invoker = true) as
  select i.id as item_id, i.business_id, i.tag, i.title, i.category_id, b.place_id, i.created_at
    from app.source_item i join app.source_business b on b.id = i.business_id join app.account a on a.id = b.account_id
    join app.source_tag t on t.tag = i.tag join app.place pl on pl.id = b.place_id join app.category c on c.id = i.category_id and c.active
   where b.listed and b.opted_out_at is null and a.suspended_at is null and a.deleted_at is null
     and not (pl.gta and t.gta_skip) and not app.region_routed(i.category_id, b.place_id);

select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, 'where b.listed and b.opted_out_at is null and', 'where exists (select 1 from app.shop_open_item o where o.item_id = i.id) and');
select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, $o$'business', b.name,$o$, $n$'business', b.name, 'slug', b.slug,$n$);
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, 'b.opted_out_at is not null or not b.listed', 'not exists (select 1 from app.shop_open_item o where o.item_id = i.id)');
-- the renter's leads page links each ask to its item, so another shop or a new date is one tap away
select pg_temp.patch_fn('app.leads_mine(jsonb)'::regprocedure, $o$'note', a.note, 'created_at', a.created_at, 'request_id', a.request_id) order by a.created_at desc)
      from (select * from app.item_ask where renter_id$o$, $n$'note', a.note, 'created_at', a.created_at, 'request_id', a.request_id, 'item_id', a.item_id) order by a.created_at desc)
      from (select * from app.item_ask where renter_id$n$);

-- every open shop in one read; the site keeps it for a minute and filters it in memory. No email and no street address leave.
create function app.api_shops(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('min_shops', app.setting_int('seo_min_shops'), 'min_facts', app.setting_int('seo_shop_min_facts'),
    'kinds', (select coalesce(jsonb_object_agg(t.tag, jsonb_build_object('label', t.label, 'words', t.words, 'narrow', t.narrow, 'category_id', t.category_id)), '{}'::jsonb) from app.source_tag t),
    'places', (select coalesce(jsonb_object_agg(id, jsonb_build_array(lat, lng)), '{}'::jsonb) from app.place where active and lat is not null),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('slug', b.slug, 'name', b.name, 'place_id', b.place_id, 'place', pl.name, 'area', nullif(b.area, pl.name), 'lat', b.lat, 'lng', b.lng, 'phone', b.phone,
        'website', case when b.website ~* '^https?://[^\s<>"]+$' then b.website end, 'joined', b.claimed_at is not null, 'source', b.source, 'lastmod', greatest(b.changed_at, o.last), 'items', o.items) order by b.name, b.slug), '[]'::jsonb)
      from (select business_id, max(created_at) as last, jsonb_agg(jsonb_build_object('id', item_id, 'tag', tag, 'category_id', category_id) order by title) as items from app.shop_open_item group by business_id) o
      join app.source_business b on b.id = o.business_id join app.place pl on pl.id = b.place_id)) $$;

-- an item page in a place shows the shops around that point
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure, $o$'name', g.name, 'region', g.region_name,$o$, $n$'name', g.name, 'lat', g.lat, 'lng', g.lng, 'region', g.region_name,$n$);

-- ===== "Is this your business? Claim it or ask us to remove it" =====
create table app.shop_note (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.source_business(id) on delete cascade,
  kind text not null check (kind in ('claim', 'remove', 'fix')),
  name text not null check (length(name) between 2 and 80),
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' and length(email) <= 200),
  message text not null default '' check (length(message) <= 2000),
  status text not null default 'open' check (status in ('open', 'linked', 'removed', 'done')),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references app.staff(id) on delete set null);
create index shop_note_business on app.shop_note (business_id, created_at desc);
create index shop_note_open on app.shop_note (created_at desc) where status = 'open';
create index shop_note_handled_by on app.shop_note (handled_by);

create function app.api_shop_note_create(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business; n app.shop_note; v_email text := lower(btrim(coalesce(p ->> 'email', ''))); v_kind text := p ->> 'kind';
begin
  select * into b from app.source_business where slug = p ->> 'slug' and listed and opted_out_at is null;
  if b.id is null then raise exception 'This shop is no longer on Ajar.' using errcode = 'P0001'; end if;
  if v_kind is null or v_kind not in ('claim', 'remove', 'fix') then raise exception 'Choose what we can do for you.' using errcode = 'P0001'; end if;
  if v_kind = 'claim' and b.claimed_at is not null then raise exception 'This shop already has an owner on Ajar. Sign in, or write to us.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'name', ''))) < 2 then raise exception 'Write your name.' using errcode = 'P0001'; end if;
  if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]{2,}$' or length(v_email) > 200 then raise exception 'Write a working email address, so we can answer you.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.shop_note where business_id = b.id and email = v_email and kind = v_kind and status = 'open') then return jsonb_build_object('ok', true, 'again', true); end if;
  if (select count(*) from app.shop_note where business_id = b.id and status = 'open') >= 10 then raise exception 'We already have several notes about this shop and are looking at them.' using errcode = 'P0001'; end if;
  insert into app.shop_note (business_id, kind, name, email, message) values (b.id, v_kind, left(btrim(p ->> 'name'), 80), v_email, left(btrim(coalesce(p ->> 'message', '')), 2000)) returning * into n;
  insert into app.todo (title, priority, source, kind, role, url, subject)
  values (left(case v_kind when 'claim' then 'Someone says they own ' || b.name || '. Check it and send their link'
                           when 'remove' then 'Someone asks us to remove ' || b.name || '. Check it and take the shop off'
                           else 'Someone says a detail of ' || b.name || ' is wrong. Check it' end, 200),
          case when v_kind = 'remove' then 1 else 2 end, 'request', 'shop_note', 'support', '/staff/sourcing', 'shop-note:' || n.id) on conflict do nothing;
  perform app.live_bump(array['sourcing']);
  return jsonb_build_object('ok', true, 'again', false);
end $$;

-- Support answers a note: take the shop off, make a claim link to send by hand, or close the note
create function app.d_shop_note_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare n app.shop_note; b app.source_business; v_token text; v_do text := p ->> 'do';
begin
  select * into n from app.shop_note where id = app.uuid_of(p, 'id') for update;
  if n.id is null then raise exception 'That note was not found.' using errcode = 'P0001'; end if;
  select * into b from app.source_business where id = n.business_id for update;
  if v_do = 'remove' then
    update app.source_business set opted_out_at = coalesce(opted_out_at, now()), claim_token_hash = null where id = b.id;
    update app.source_claim_mail set status = 'opted_out' where business_id = b.id;
    -- the renters waiting on it are passed on or told, the same as when the business removes itself
    update app.item_ask set status = 'declined', answered_at = now(), note = 'This business left Ajar.' where item_id in (select id from app.source_item where business_id = b.id) and status in ('waiting', 'passed');
    update app.shop_note set status = 'removed', handled_at = now(), handled_by = nullif(current_setting('app.staff_id', true), '')::uuid where business_id = b.id and status in ('open', 'linked');
    update app.todo set done_at = now() where done_at is null and subject in (select 'shop-note:' || id from app.shop_note where business_id = b.id);
    perform app.act('account', b.name || ' was taken off Ajar at its request', '/staff/sourcing', 'opted_out', 'source_business', b.id::text);
  elsif v_do = 'link' then
    if n.kind <> 'claim' then raise exception 'This person did not ask to claim the shop.' using errcode = 'P0001'; end if;
    if b.claimed_at is not null then raise exception 'This shop already has an owner on Ajar.' using errcode = 'P0001'; end if;
    if b.opted_out_at is not null then raise exception 'This shop was removed from Ajar.' using errcode = 'P0001'; end if;
    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update app.source_business set claim_token_hash = app.token_hash(v_token), claim_token_expires_at = now() + interval '14 days' where id = b.id;
    -- the claim signs in the person who wrote to us. "queued" keeps the row out of the claim email job: no email leaves by itself
    insert into app.source_claim_mail (business_id, to_email, status, released_at) values (b.id, n.email, 'queued', now())
      on conflict (business_id) do update set to_email = excluded.to_email, status = 'queued', released_at = now();
    update app.shop_note set status = 'linked', handled_at = now(), handled_by = nullif(current_setting('app.staff_id', true), '')::uuid where id = n.id;
    update app.todo set done_at = now() where done_at is null and subject = 'shop-note:' || n.id;
    perform app.act('account', 'A claim link was made for ' || b.name, '/staff/sourcing', 'linked', 'source_business', b.id::text);
  elsif v_do = 'done' then
    update app.shop_note set status = 'done', handled_at = now(), handled_by = nullif(current_setting('app.staff_id', true), '')::uuid where id = n.id;
    update app.todo set done_at = now() where done_at is null and subject = 'shop-note:' || n.id;
  else raise exception 'Choose what to do with the note.' using errcode = 'P0001'; end if;
  perform app.live_bump(array['sourcing']);
  return jsonb_build_object('ok', true, 'token', v_token, 'email', case when v_token is not null then n.email end);
end $$;
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, $o$    'regions', coalesce($o$, $n$    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'name', n.name, 'email', n.email, 'message', n.message, 'status', n.status, 'created_at', n.created_at,
        'business', b.name, 'slug', b.slug, 'place', pl.name, 'phone', b.phone, 'website', b.website, 'claimed', b.claimed_at is not null) order by (n.status = 'open') desc, n.created_at desc)
      from (select * from app.shop_note order by (status = 'open') desc, created_at desc limit 50) n join app.source_business b on b.id = n.business_id join app.place pl on pl.id = b.place_id), '[]'::jsonb),
    'regions', coalesce($n$);

-- ===== wanted requests: a quote request of another kind =====
alter table app.quote_request
  add column kind text not null default 'quote' check (kind in ('quote', 'wanted')),
  add column contact_email text check (contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' and length(contact_email) <= 200),
  add column budget_cents integer check (budget_cents between 100 and 10000000),
  add column item_slug text check (length(item_slug) <= 120),
  add column stop_key uuid not null default gen_random_uuid() unique,
  alter column renter_id drop not null, alter column category_id drop not null,
  drop constraint quote_request_title_check, drop constraint quote_request_details_check,
  add constraint quote_request_title_check check (length(title) between case when kind = 'wanted' then 2 else 5 end and 90),
  add constraint quote_request_details_check check (length(details) between case when kind = 'wanted' then 0 else 20 end and 2000),
  add constraint quote_request_person_check check (renter_id is not null or (kind = 'wanted' and contact_email is not null)),
  add constraint quote_request_category_check check (kind = 'wanted' or category_id is not null);
create index quote_request_place on app.quote_request (place_id);
create index quote_request_contact on app.quote_request (contact_email) where contact_email is not null;
create index quote_request_wanted on app.quote_request (created_at desc) where kind = 'wanted' and status = 'open';

create table app.quote_match (
  quote_request_id uuid not null references app.quote_request(id) on delete cascade,
  listing_id uuid not null references app.listing(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (quote_request_id, listing_id));
create index quote_match_listing on app.quote_match (listing_id);

-- the thing itself in "Party tent (20 x 40) for a wedding": tent
create function app.wanted_word(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select w from (select regexp_replace(x, '(?<=[a-z]{3})s$', '') as w, ord from regexp_split_to_table(regexp_replace(regexp_replace(lower(coalesce(p, '')), '\(.*?\)', ' ', 'g'), '\s(for|with|to|near|in|from|and|or)\s.*$', ''), '[^a-z0-9-]+') with ordinality t(x, ord)) s
   where length(w) >= 3 and w ~ '[a-z]' and w !~ '^(set|kit|rental|rent|hire|pack|person|people|size|large|small|big|the|any|some|day|week|weekend|need|want|looking|unit|piece|system|machine|equipment|gear)$' order by ord desc limit 1 $$;

-- does this listing answer this request: the same category when one is set, the thing named, near enough, within the budget
create function app.wanted_fits(q app.quote_request, l app.listing) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select l.status = 'published' and l.account_id is distinct from q.renter_id and (q.category_id is null or l.category_id = q.category_id)
     and (q.budget_cents is null or coalesce(l.price_day_cents, 0) <= q.budget_cents)
     and app.wanted_word(q.title) is not null and (l.title ~* ('\m' || app.wanted_word(q.title) || '(e?s)?\M') or (q.category_id is not null and l.description ~* ('\m' || app.wanted_word(q.title) || '(e?s)?\M')))
     and (q.place_id is null or q.place_id = l.place_id or exists (select 1 from app.place a join app.place b on b.id = l.place_id where a.id = q.place_id and a.lat is not null and b.lat is not null
            and app.geo_km(a.lat, a.lng, b.lat, b.lng) <= app.setting_int('wanted_radius_km')))
     and exists (select 1 from app.account o where o.id = l.account_id and o.suspended_at is null and o.deleted_at is null) $$;

create function app.api_wanted_create(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; q app.quote_request; v_email text := nullif(lower(btrim(coalesce(p ->> 'email', ''))), ''); v_to text; v_start date; v_end date; v_qty integer; v_budget integer; v_cat text := nullif(p ->> 'category_id', '');
  v_place text := nullif(p ->> 'place_id', ''); v_item app.seo_item; v_listings jsonb; v_invited jsonb := '[]'::jsonb; v_today date := (now() at time zone 'America/Toronto')::date;
begin
  if app.uuid_of(p, 'account_id') is not null then
    select * into a from app.account where id = app.uuid_of(p, 'account_id');
    if a.id is null then raise exception 'Sign in again to send this.' using errcode = 'P0001'; end if;
    if a.suspended_at is not null then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  elsif v_email is null or v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]{2,}$' or length(v_email) > 200 then
    raise exception 'Write a working email address, so we can tell you.' using errcode = 'P0001';
  end if;
  v_to := coalesce(a.email, v_email);
  if length(btrim(coalesce(p ->> 'title', ''))) < 2 then raise exception 'Say what you need.' using errcode = 'P0001'; end if;
  begin
    v_start := nullif(p ->> 'start', '')::date; v_end := coalesce(nullif(p ->> 'end', '')::date, v_start); v_qty := coalesce(nullif(p ->> 'quantity', '')::integer, 1);
    v_budget := round(nullif(regexp_replace(coalesce(p ->> 'budget', ''), '[$,\s]', '', 'g'), '')::numeric * 100)::integer;
  exception when others then raise exception 'Check the dates, the number and the budget.' using errcode = 'P0001'; end;
  if v_start is null or v_start < v_today then raise exception 'Choose a first day from today on.' using errcode = 'P0001'; end if;
  if v_start > v_today + 366 then raise exception 'Choose a first day within the next 12 months.' using errcode = 'P0001'; end if;
  if v_end < v_start then raise exception 'The last day must be on or after the first day.' using errcode = 'P0001'; end if;
  if v_end - v_start + 1 > app.setting_int('request_max_days') then raise exception 'A request can cover up to % days.', app.setting_int('request_max_days') using errcode = 'P0001'; end if;
  if v_qty not between 1 and 500 then raise exception 'Ask for 1 to 500.' using errcode = 'P0001'; end if;
  if v_budget is not null and v_budget not between 100 and 10000000 then raise exception 'Write a budget of at least 1 dollar a day, or leave it empty.' using errcode = 'P0001'; end if;
  if v_place is not null and not exists (select 1 from app.place where id = v_place and active) then raise exception 'Choose a town from the list.' using errcode = 'P0001'; end if;
  select * into v_item from app.seo_item where slug = nullif(p ->> 'item_slug', '');
  v_cat := coalesce(v_cat, v_item.category_id);
  if v_cat is not null and not exists (select 1 from app.category where id = v_cat and active) then raise exception 'Choose a category from the list.' using errcode = 'P0001'; end if;
  if v_cat is not null and v_place is not null and app.region_routed(v_cat, v_place) then raise exception '% in the Greater Toronto Area is on %, not on Ajar.', (select name from app.category where id = v_cat), (select site from app.region_route where category_id = v_cat and region = 'gta') using errcode = 'P0001'; end if;
  -- one queue per person, so the open requests are counted right when two are sent at once
  perform pg_advisory_xact_lock(hashtext('wanted:' || lower(v_to)));
  if exists (select 1 from app.quote_request where kind = 'wanted' and status = 'open' and (renter_id = a.id or contact_email = lower(v_to)) and lower(title) = lower(btrim(p ->> 'title')) and place_id is not distinct from v_place and start_date = v_start) then
    raise exception 'You already asked for this. We email you when something matches.' using errcode = 'P0001';
  end if;
  if (select count(*) from app.quote_request where kind = 'wanted' and status = 'open' and (renter_id = a.id or contact_email = lower(v_to))) >= app.setting_int('wanted_open_max') then
    raise exception 'You have % open requests. Stop one first: the link is in the email we sent you.', app.setting_int('wanted_open_max') using errcode = 'P0001';
  end if;
  insert into app.quote_request (kind, renter_id, contact_email, category_id, place_id, title, details, quantity, start_date, end_date, budget_cents, item_slug, expires_at)
    values ('wanted', a.id, case when a.id is null then v_email end, v_cat, v_place, left(app.mask_contact(btrim(p ->> 'title')), 90), left(app.mask_contact(btrim(coalesce(p ->> 'details', ''))), 2000), v_qty, v_start, v_end, v_budget, v_item.slug,
            ((v_end + 1)::timestamp at time zone 'America/Toronto')) returning * into q;
  -- what is already there goes into the first email, and is never sent again as new
  with m as (insert into app.quote_match (quote_request_id, listing_id) select q.id, l.id from app.listing l where l.status = 'published' and app.wanted_fits(q, l) order by l.published_at desc limit 3 returning listing_id)
  select coalesce(jsonb_agg(jsonb_build_object('title', l.title, 'slug', l.slug, 'price_cents', l.price_day_cents)), '[]'::jsonb) into v_listings from m join app.listing l on l.id = m.listing_id;
  -- a member with a confirmed address may also get prices: the listers nearby with a live item of the category are asked
  if a.email_verified_at is not null and q.category_id is not null then
    insert into app.quote_invite (quote_request_id, lister_id)
      select q.id, x.account_id from (select l.account_id, max(l.published_at) last from app.listing l join app.account o on o.id = l.account_id where app.wanted_fits(q, l) group by l.account_id) x order by x.last desc limit app.setting_int('rfq_max_listers');
    select coalesce(jsonb_agg(o.email), '[]'::jsonb) into v_invited from app.quote_invite i join app.account o on o.id = i.lister_id where i.quote_request_id = q.id;
  end if;
  perform app.act('request', 'Wanted ' || q.number || ': ' || q.title, '/staff/quotes', 'created', 'quote_request', q.id::text);
  return jsonb_build_object('number', q.number, 'found', jsonb_array_length(v_listings), 'asked', jsonb_array_length(v_invited), 'notices', jsonb_build_array(
    jsonb_build_object('code', 'renter_wanted_saved', 'to', jsonb_build_array(v_to), 'data', jsonb_build_object('title', q.title, 'number', q.number, 'place', (select name from app.place where id = q.place_id), 'start_date', q.start_date, 'end_date', q.end_date,
      'key', q.stop_key, 'member', q.renter_id is not null, 'fits', v_listings)))
    || case when jsonb_array_length(v_invited) > 0 then jsonb_build_array(jsonb_build_object('code', 'lister_rfq_new', 'to', v_invited, 'data', jsonb_build_object('title', q.title, 'number', q.number, 'id', q.id, 'quantity', q.quantity,
         'start_date', q.start_date, 'end_date', q.end_date, 'delivery', q.delivery, 'expires_at', q.expires_at))) else '[]'::jsonb end);
end $$;

-- each tick: listings that went live after a request, 10 minutes old so the lister can still fix a slip, one email per request
create function app.wanted_match_due() returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.quote_request; v_new uuid[]; v jsonb := '[]'::jsonb; v_left integer;
begin
  for q in select * from app.quote_request r where r.kind = 'wanted' and r.status = 'open' and r.expires_at > now()
      and exists (select 1 from app.listing l where l.status = 'published' and l.published_at > r.created_at and l.published_at between now() - interval '2 days' and now() - interval '10 minutes'
        and not exists (select 1 from app.quote_match m where m.quote_request_id = r.id and m.listing_id = l.id) and app.wanted_fits(r, l)) order by r.created_at limit 200 for update skip locked loop
    v_left := app.setting_int('wanted_alerts_max') - (select count(*) from app.quote_match m where m.quote_request_id = q.id and m.created_at > q.created_at);
    if v_left <= 0 then continue; end if;
    with m as (insert into app.quote_match (quote_request_id, listing_id, created_at) select q.id, l.id, clock_timestamp() from app.listing l where l.status = 'published' and l.published_at > q.created_at
        and l.published_at between now() - interval '2 days' and now() - interval '10 minutes' and app.wanted_fits(q, l) order by l.published_at limit v_left on conflict do nothing returning listing_id)
    select array_agg(listing_id) into v_new from m;
    if v_new is null then continue; end if;
    v := v || coalesce((select jsonb_build_array(jsonb_build_object('code', 'renter_wanted_match', 'to', jsonb_build_array(t.email), 'data', jsonb_build_object('title', q.title, 'number', q.number, 'key', q.stop_key, 'member', q.renter_id is not null,
        'fits', (select jsonb_agg(jsonb_build_object('title', l.title, 'slug', l.slug, 'price_cents', l.price_day_cents, 'place', pl.name) order by l.published_at) from app.listing l left join app.place pl on pl.id = l.place_id where l.id = any (v_new)))))
      from (select coalesce((select a.email from app.account a where a.id = q.renter_id and a.deleted_at is null and a.suspended_at is null), q.contact_email) as email) t where t.email is not null), '[]'::jsonb);
  end loop;
  return v;
end $$;
select pg_temp.patch_fn('app.api_tick_trust(jsonb)'::regprocedure, $o$    into v from gone g join app.account a on a.id = g.renter_id;$o$, $n$    into v from gone g join app.account a on a.id = g.renter_id where g.kind = 'quote' or exists (select 1 from app.quote_reply r where r.quote_request_id = g.id);
  v := v || app.wanted_match_due();$n$);

-- the link in every wanted email: look, stop, start again. The key is the only proof, so the answer names no person
create function app.api_wanted_stop(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.quote_request; v_was text;
begin
  select * into q from app.quote_request where stop_key = app.uuid_of(p, 'key') and kind = 'wanted' for update;
  if q.id is null then return null; end if;
  v_was := q.status;
  if p ->> 'do' = 'stop' and q.status = 'open' then
    update app.quote_request set status = 'closed' where id = q.id returning * into q;
    update app.quote_reply set status = 'declined' where quote_request_id = q.id and status = 'sent';
  elsif p ->> 'do' = 'start' and q.status = 'closed' and q.expires_at > now() then
    update app.quote_request set status = 'open' where id = q.id returning * into q;
  end if;
  return jsonb_build_object('title', q.title, 'number', q.number, 'status', q.status, 'can_start', q.status = 'closed' and q.expires_at > now(),
    'notices', case when v_was = 'open' and q.status = 'closed' then coalesce((select jsonb_agg(jsonb_build_object('code', 'lister_rfq_closed', 'to', jsonb_build_array(x.email), 'data', jsonb_build_object('first', app.first_name(x.name), 'title', q.title, 'number', q.number, 'chosen', false)))
      from app.quote_reply y join app.account x on x.id = y.lister_id where y.quote_request_id = q.id), '[]'::jsonb) else '[]'::jsonb end);
end $$;

-- what people near a lister want. Never who asked: no name, no email, and the text is masked when it is saved
create function app.api_wanted_near(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with me as (select a.id, a.place_id, pl.lat, pl.lng, pl.name from app.account a
      left join app.place pl on pl.id = coalesce(a.place_id, (select l.place_id from app.listing l where l.account_id = a.id and l.place_id is not null order by l.created_at desc limit 1)) where a.id = app.uuid_of(p, 'account_id'))
  select jsonb_build_object('place', (select name from me), 'km', app.setting_int('wanted_radius_km'), 'rows', (select coalesce(jsonb_agg(x.j order by x.d nulls last, x.created_at desc), '[]'::jsonb) from (
    select q.created_at, case when me.lat is not null and pl.lat is not null then round(app.geo_km(me.lat, me.lng, pl.lat, pl.lng)) end as d, jsonb_build_object('id', q.id, 'title', q.title, 'details', q.details, 'quantity', q.quantity, 'start_date', q.start_date, 'end_date', q.end_date, 'budget_cents', q.budget_cents,
        'category_id', q.category_id, 'category', c.name, 'place', pl.name, 'km', case when me.lat is not null and pl.lat is not null then round(app.geo_km(me.lat, me.lng, pl.lat, pl.lng)) end, 'created_at', q.created_at,
        'invited', exists (select 1 from app.quote_invite i where i.quote_request_id = q.id and i.lister_id = me.id)) as j
      from me join app.quote_request q on q.kind = 'wanted' and q.status = 'open' and q.expires_at > now() and q.renter_id is distinct from me.id
      left join app.place pl on pl.id = q.place_id left join app.category c on c.id = q.category_id
     where me.lat is null or pl.lat is null or app.geo_km(me.lat, me.lng, pl.lat, pl.lng) <= app.setting_int('wanted_radius_km')
     order by 2 nulls last, q.created_at desc limit 100) x)) $$;

-- "List yours" from a wanted request: the draft opens with the name and the category filled in
select pg_temp.patch_fn('app.api_listing_start(jsonb)'::regprocedure, 'returning id into v; end if;', $n$returning id into v; end if;
  if length(btrim(coalesce(p ->> 'title', ''))) >= 2 then
    update app.listing set title = left(app.mask_contact(btrim(p ->> 'title')), 90), category_id = (select c.id from app.category c where c.id = p ->> 'category_id' and c.active) where id = v;
  end if;$n$);

-- quote requests: a member's page also shows what they asked as a guest with the same confirmed address; the limit counts each kind alone
select pg_temp.patch_fn('app.api_rfq_mine(jsonb)'::regprocedure, $o$where q.renter_id = app.uuid_of(p, 'account_id'))$o$,
  $n$where q.renter_id = app.uuid_of(p, 'account_id') or (q.renter_id is null and q.contact_email = (select lower(a.email) from app.account a where a.id = app.uuid_of(p, 'account_id') and a.email_verified_at is not null)))$n$);
select pg_temp.patch_fn('app.api_rfq_mine(jsonb)'::regprocedure, $o$to_jsonb(q) - 'renter_id' ||$o$, $n$to_jsonb(q) - 'renter_id' - 'contact_email' || jsonb_build_object('place', (select name from app.place where id = q.place_id), 'matches', (select coalesce(jsonb_agg(jsonb_build_object('title', l.title, 'slug', l.slug) order by m.created_at desc), '[]'::jsonb) from app.quote_match m join app.listing l on l.id = m.listing_id and l.status = 'published' where m.quote_request_id = q.id)) ||$n$);
select pg_temp.patch_fn('app.api_rfq_create(jsonb)'::regprocedure, $o$where renter_id = a.id and status = 'open')$o$, $n$where renter_id = a.id and status = 'open' and kind = 'quote')$n$);
select pg_temp.patch_fn('app.notify_type_of(text)'::regprocedure, $o$'request|offer|extension|rfq|quote'$o$, $n$'request|offer|extension|rfq|quote|wanted'$n$);
select pg_temp.patch_fn('app.d_quotes(jsonb)'::regprocedure, $o$'category', (select$o$, $n$'kind', q.kind, 'budget_cents', q.budget_cents, 'place', (select name from app.place where id = q.place_id), 'guest', q.renter_id is null, 'item_slug', q.item_slug,
      'matches', (select count(*) from app.quote_match m where m.quote_request_id = q.id), 'category', (select$n$);

-- Support may stop a wanted request (spam, or the person asked)
create function app.d_wanted_close(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.quote_request;
begin
  update app.quote_request set status = 'closed' where id = app.uuid_of(p, 'id') and kind = 'wanted' and status = 'open' returning * into q;
  if q.id is null then raise exception 'That request is already closed.' using errcode = 'P0001'; end if;
  update app.quote_reply set status = 'declined' where quote_request_id = q.id and status = 'sent';
  perform app.act('request', 'Wanted ' || q.number || ' was stopped', '/staff/quotes', 'closed', 'quote_request', q.id::text);
  return jsonb_build_object('ok', true);
end $$;

insert into app.api_allow (name) values ('shops'), ('shop_note_create'), ('wanted_create'), ('wanted_stop'), ('wanted_near');
insert into app.door_allow (call, name) values ('staff_do', 'shop_note_do'), ('staff_do', 'wanted_close');
insert into app.door_area (name, area) values ('shop_note_do', 'listings'), ('wanted_close', 'rentals') on conflict do nothing;

alter table app.shop_note enable row level security;
alter table app.quote_match enable row level security;
revoke all on app.shop_note, app.quote_match, app.shop_open_item from public, anon, authenticated, service_role;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('source_business_page', 'wanted_word', 'wanted_fits', 'wanted_match_due', 'api_shops', 'api_shop_note_create', 'd_shop_note_do', 'api_wanted_create', 'api_wanted_stop', 'api_wanted_near', 'd_wanted_close') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text ~ '^app\.(api|d)_' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;

update app.schema_marker set version = 128, applied_at = now();
