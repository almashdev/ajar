-- 0152 REQ-031: members can block each other, forbidden things are refused when somebody lists them, shop items stand on the
-- search map, stays are priced a night, one item of a shop is found by its id, and two faults of the shop import.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. the page address of an imported shop: a long name twice made 81 characters where 80 fit, and the whole batch failed;
--    accents in the town became dashes ("trois-rivi-res")
select pg_temp.patch_fn('app.source_business_page()'::regprocedure, $o$    if position(app.slugify(v_town) in v_base) = 0 then v_base := v_base || '-' || left(app.slugify(v_town), 14); end if;$o$,
  $n$    v_town := app.slugify(app.place_key(v_town));
    if position(v_town in v_base) = 0 then v_base := v_base || '-' || left(v_town, 14); end if;
    v_base := btrim(left(v_base, 74), '-');$n$);

-- 2. Hamilton Township stood on the coordinates of the city of Hamilton and took its shops. Nobody's claimed shop moves.
update app.place set lat = 44.05400, lng = -78.23500 where id = 'hamilton-township' and lat between 43 and 43.5;
update app.source_business b set place_id = 'hamilton' from app.place c, app.place t
 where b.place_id = 'hamilton-township' and b.claimed_at is null and b.lat is not null and c.id = 'hamilton' and t.id = 'hamilton-township' and c.lat is not null
   and app.geo_km(b.lat, b.lng, c.lat, c.lng) < app.geo_km(b.lat, b.lng, t.lat, t.lng);

-- 3. one item of a shop by its id: read by its key, not by going through every item of every shop
create or replace function app.source_items(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp set jit = off as $$
declare v_place text := p ->> 'place_id'; v_ids uuid[];
begin
  if p ->> 'item_id' is not null then v_ids := array[app.uuid_of(p, 'item_id')];
  else select array_agg(i.id) into v_ids from app.source_item i join app.source_business b on b.id = i.business_id where i.ref is null and (v_place is null or b.place_id = v_place); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'real', i.ref is not null, 'day', i.price_day_cents, 'weekend', i.price_weekend_cents, 'week', i.price_week_cents, 'flat', i.price_flat_cents, 'read_at', i.read_at, 'business', b.name, 'slug', b.slug, 'joined', b.claimed_at is not null, 'chase', coalesce(app.setting_bool('chase_on'), false), 'category_id', i.category_id, 'category', c.name, 'place', pl.name, 'place_id', pl.id) order by b.name, i.title), '[]'::jsonb)
    from app.source_item i join app.source_business b on b.id = i.business_id join app.category c on c.id = i.category_id join app.place pl on pl.id = b.place_id
   where i.id = any (v_ids) and exists (select 1 from app.shop_open_item o where o.item_id = i.id) and (v_place is null or b.place_id = v_place));
end $$;

-- 4. the search map: rental shops with how many of their items fit, the nearest first. Without a part of the map, the shops
--    around the chosen place, else around the first listing found, else around Toronto.
create function app.map_shops(p jsonb, p_lat numeric, p_lng numeric) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp set jit = off as $$
declare b jsonb := p -> 'bounds'; v_cat text := nullif(p ->> 'category', ''); v_text text := nullif(btrim(left(coalesce(p ->> 'q', ''), 80)), ''); v_q tsquery;
  s numeric; w numeric; n numeric; e numeric; v_lat numeric := coalesce(p_lat, 43.6532); v_lng numeric := coalesce(p_lng, -79.3832);
begin
  if v_text is not null then
    v_q := websearch_to_tsquery('english', v_text);
    if numnode(v_q) = 0 then return '[]'::jsonb; end if;
  end if;
  if jsonb_typeof(b) = 'object' then s := (b ->> 's')::numeric; n := (b ->> 'n')::numeric; w := (b ->> 'w')::numeric; e := (b ->> 'e')::numeric; v_lat := (s + n) / 2; v_lng := (w + e) / 2;
  else s := v_lat - 0.35; n := v_lat + 0.35; w := v_lng - 0.6; e := v_lng + 0.6; end if;
  return (with near as materialized (
      select x.id, x.slug, x.name, x.lat, x.lng, pl.name as place, app.geo_km(x.lat, x.lng, v_lat, v_lng) as km
        from app.source_business x join app.account a on a.id = x.account_id join app.place pl on pl.id = x.place_id
       where x.listed and x.opted_out_at is null and a.suspended_at is null and a.deleted_at is null and x.lat between s and n and x.lng between w and e),
    fit as (select i.business_id, count(*) filter (where i.ref is not null) as items from near join app.source_item i on i.business_id = near.id
             where i.gone_at is null and (v_cat is null or i.category_id = v_cat) and (v_q is null or (i.ref is not null and i.words @@ v_q)) and (i.listing_id is null or not exists (select 1 from app.listing l where l.id = i.listing_id and l.status = 'published')) group by 1),
    top as (select near.*, fit.items from near join fit on fit.business_id = near.id order by (fit.items > 0) desc, near.km, near.slug limit 60)
    select coalesce(jsonb_agg(jsonb_build_object('slug', top.slug, 'name', top.name, 'lat', round(top.lat, 4), 'lng', round(top.lng, 4), 'place', top.place, 'items', top.items, 'item', o.item) order by (top.items > 0) desc, top.km, top.slug), '[]'::jsonb)
      -- the item shown for each: the best fit, a real one before a kind of item
      from top join lateral (select jsonb_build_object('id', i.id, 'title', i.title, 'day', i.price_day_cents, 'category_id', i.category_id) as item from app.source_item i
        where i.business_id = top.id and i.gone_at is null and (v_cat is null or i.category_id = v_cat) and (v_q is null or (i.ref is not null and i.words @@ v_q)) and (i.listing_id is null or not exists (select 1 from app.listing l where l.id = i.listing_id and l.status = 'published'))
          and exists (select 1 from app.shop_open_item s where s.item_id = i.id)
        order by (i.ref is null), case when v_q is null then 0 else ts_rank(i.words, v_q, 1) end desc, i.seq, i.id limit 1) o on true);
end $$;
revoke all on function app.map_shops(jsonb, numeric, numeric) from public, anon, authenticated, service_role;
select pg_temp.patch_fn('app.api_map_search(jsonb)'::regprocedure, $o$  return v || jsonb_build_object('listers',$o$,
  $n$  return v || jsonb_build_object('shops', app.map_shops(p, coalesce(v_lat, (v #>> '{rows,0,area,lat}')::numeric), coalesce(v_lng, (v #>> '{rows,0,area,lng}')::numeric)), 'listers',$n$);

-- 5. members block each other: no requests, offers, orders or messages between them. The blocked person is never told; what
--    they try is refused in the words of an item that is not free or a request that is closed.
create table app.member_block (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references app.account (id) on delete cascade,
  blocked_id uuid not null references app.account (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id), check (blocker_id <> blocked_id));
create index member_block_blocked on app.member_block (blocked_id);
alter table app.member_block enable row level security;
revoke all on app.member_block from public, anon, authenticated, service_role;

create function app.members_blocked(a uuid, b uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.member_block m where (m.blocker_id = a and m.blocked_id = b) or (m.blocker_id = b and m.blocked_id = a)) $$;
/* the refusal: the one who blocked hears why, the other one hears p_words */
create function app.block_refuse(p_me uuid, p_other uuid, p_words text) returns void language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if exists (select 1 from app.member_block where blocker_id = p_me and blocked_id = p_other) then
    raise exception 'You blocked this member. Undo it under My privacy first.' using errcode = 'P0001';
  elsif app.members_blocked(p_me, p_other) then raise exception '%', p_words using errcode = 'P0001'; end if;
end $$;
create function app.member_block_guard() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v_renter uuid; v_lister uuid; v_me uuid; v_closed text := 'This request is closed to new messages. Contact support if you need help with it.';
begin
  if tg_table_name = 'rent_request' then
    if tg_op = 'INSERT' then perform app.block_refuse(new.renter_id, new.lister_id, 'This listing is not available right now.');
    elsif app.members_blocked(new.renter_id, new.lister_id) then raise exception 'This request is closed.' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'sale_order' then perform app.block_refuse(new.buyer_id, new.lister_id, 'This item is not for sale.');
  elsif tg_table_name = 'sale_message' then
    select buyer_id, lister_id into v_renter, v_lister from app.sale_order where id = new.order_id;
    perform app.block_refuse(new.author_id, case when new.author_id = v_renter then v_lister else v_renter end, 'This order is closed to new messages. Contact support if you need help with it.');
  elsif tg_table_name = 'quote_reply' then
    select renter_id into v_renter from app.quote_request where id = new.quote_request_id;
    if v_renter is not null then perform app.block_refuse(new.lister_id, v_renter, 'This request is closed.'); end if;
  else
    select renter_id, lister_id into v_renter, v_lister from app.rent_request where id = new.request_id;
    if tg_table_name = 'rent_request_message' then v_me := case new.from_role when 'renter' then v_renter when 'lister' then v_lister end;
    else v_me := case tg_table_name when 'rent_offer' then v_lister else v_renter end; end if;
    if v_me is not null then perform app.block_refuse(v_me, case when v_me = v_renter then v_lister else v_renter end, v_closed); end if;
  end if;
  return new;
end $$;
revoke all on function app.members_blocked(uuid, uuid), app.block_refuse(uuid, uuid, text), app.member_block_guard() from public, anon, authenticated, service_role;
-- who presses accept is known here, so the one who blocked hears why
select pg_temp.patch_fn('app.rent_request_answer(uuid,text,uuid,text,text)'::regprocedure, $o$  if p_action = 'needs_info' and v_note is null then$o$, $n$  if p_action = 'accept' and p_by = 'lister' then perform app.block_refuse(p_actor, v.renter_id, 'This request is closed.'); end if;
  if p_action = 'needs_info' and v_note is null then$n$);
create trigger rent_request_block before insert on app.rent_request for each row execute function app.member_block_guard();
create trigger rent_request_block_yes before update of status on app.rent_request for each row when (new.status = 'accepted' and old.status in ('new', 'needs_info', 'offered')) execute function app.member_block_guard();
create trigger rent_request_message_block before insert on app.rent_request_message for each row execute function app.member_block_guard();
create trigger rent_offer_block before insert on app.rent_offer for each row execute function app.member_block_guard();
create trigger rental_extension_block before insert on app.rental_extension for each row execute function app.member_block_guard();
create trigger sale_order_block before insert on app.sale_order for each row execute function app.member_block_guard();
create trigger sale_message_block before insert on app.sale_message for each row execute function app.member_block_guard();
create trigger quote_reply_block before insert on app.quote_reply for each row execute function app.member_block_guard();

-- a no to a blocked member goes through without its note
select pg_temp.patch_fn('app.rent_request_answer(uuid,text,uuid,text,text)'::regprocedure, $o$  if p_action = 'needs_info' and v_note is null then$o$, $n$  if p_by = 'lister' and p_action = 'decline' and app.members_blocked(v.renter_id, v.lister_id) then v_note := null; end if;
  if p_action = 'needs_info' and v_note is null then$n$);
-- a claimed shop, the search for the next lister, quotes and wanted requests leave blocked members out
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $o$  if v_start is null or v_end is null then raise$o$, $n$  perform app.block_refuse(r.id, b.account_id, 'This item is not available right now.');
  if v_start is null or v_end is null then raise$n$);
select pg_temp.patch_fn('app.item_ask_answer(jsonb)'::regprocedure, $o$  if v_do = 'offer' then$o$, $n$  if v_do <> 'no' then perform app.block_refuse(a.lister_id, a.renter_id, 'This request is closed.'); elsif app.members_blocked(a.lister_id, a.renter_id) then v_note := null; end if;
  if v_do = 'offer' then$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, $o$      where not exists (select 1 from app.item_ask x where x.chain_id = c.chain_id and x.lister_id = s.lister_id)$o$, $n$      where not exists (select 1 from app.item_ask x where x.chain_id = c.chain_id and x.lister_id = s.lister_id) and not app.members_blocked(c.renter_id, s.lister_id)$n$);
select pg_temp.patch_fn('app.wanted_fits(app.quote_request,app.listing)'::regprocedure, $o$l.account_id is distinct from q.renter_id$o$, $n$l.account_id is distinct from q.renter_id and not app.members_blocked(l.account_id, q.renter_id)$n$);
select pg_temp.patch_fn('app.api_wanted_near(jsonb)'::regprocedure, $o$q.renter_id is distinct from me.id$o$, $n$q.renter_id is distinct from me.id and not app.members_blocked(q.renter_id, me.id)$n$);
select pg_temp.patch_fn('app.api_rfq_create(jsonb)'::regprocedure, $o$l.account_id <> a.id and$o$, $n$l.account_id <> a.id and not app.members_blocked(l.account_id, a.id) and$n$);

-- block somebody met on Ajar: the other side of a rental, the lister of a listing or of a shop page. "undo" takes the id.
-- the other member of a request, a listing or a shop
create function app.block_other(p jsonb, v_me uuid) returns uuid language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select case when q.renter_id = v_me then q.lister_id else q.renter_id end from app.rent_request q where q.id = app.uuid_of(p, 'request_id') and v_me in (q.renter_id, q.lister_id)),
      (select l.account_id from app.listing l where l.slug = nullif(p ->> 'listing', '') and l.status = 'published'), (select s.account_id from app.shop s where s.handle = lower(nullif(p ->> 'handle', '')))) $$;
revoke all on function app.block_other(jsonb, uuid) from public, anon, authenticated, service_role;
create function app.api_member_block_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); v_other uuid; o app.account;
begin
  if not exists (select 1 from app.account where id = v_me and suspended_at is null and deleted_at is null) then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if nullif(p ->> 'undo', '') is not null then
    delete from app.member_block where id = app.uuid_of(p, 'undo') and blocker_id = v_me returning blocked_id into v_other;
    if v_other is null then raise exception 'That member is not blocked.' using errcode = 'P0001'; end if;
  else
    v_other := app.block_other(p, v_me);
    if v_other is null then raise exception 'That member was not found.' using errcode = 'P0001'; end if;
    if v_other = v_me then raise exception 'This is you.' using errcode = 'P0001'; end if;
    insert into app.member_block (blocker_id, blocked_id) values (v_me, v_other) on conflict do nothing;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values ('account:' || v_me, case when nullif(p ->> 'undo', '') is null then 'member.block' else 'member.unblock' end, v_other::text, '{}');
  select * into o from app.account where id = v_other;
  return jsonb_build_object('ok', true, 'first', app.first_name(o.name));
end $$;
create function app.api_member_blocks(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'first', app.first_name(o.name), 'shop', nullif(app.mask_contact(s.name), ''), 'at', m.created_at) order by m.created_at desc), '[]'::jsonb)
    from app.member_block m join app.account o on o.id = m.blocked_id left join app.shop s on s.account_id = o.id where m.blocker_id = app.uuid_of(p, 'account_id')
      -- with a request, a listing or a shop named: only the block of that person
      and (not p ?| array['request_id', 'listing', 'handle'] or m.blocked_id = app.block_other(p, m.blocker_id)) $$;
revoke all on function app.api_member_block_set(jsonb), app.api_member_blocks(jsonb) from public, anon, authenticated;
grant execute on function app.api_member_block_set(jsonb), app.api_member_blocks(jsonb) to service_role;
insert into app.api_allow (name) values ('member_block_set'), ('member_blocks');

-- 6. what nobody may list: the word that gives it away, or null. Names that only sound like it (a glue gun, a gun safe, a
--    paintball marker, a toy, a prop, a grow tent) are taken out first. English and French.
create function app.listing_forbidden(p_text text) returns text language sql immutable set search_path = app, pg_temp as $$
  select substring(regexp_replace(lower(translate(coalesce(p_text, ''), 'ÀÂÉÈÊàâéèê', 'aaeeeaaeee')),
      '\mswords? costumes?\M|\m(photo|nail|staple|glue|heat|hot[- ]air|hot glue|caulk(ing)?|grease|massage|spray(ing|er)?|paint|rivet|radar|speed|tagging|tag|price|temperature|infrared|thermal|water|squirt|solder(ing)?|weld(ing)?|foam|screw|air ?brush|sand ?blast(ing)?|bubble|blow|impact|texture|wire|label|barcode|tufting|silicone|putty|fog|bait|laser( tag)?|nerf|tattoo|stud|riveting|sand ?blaster|hopper|ramset|powder actuated|prop|fake|plastic|toy|ice|bath|chocolate|cocoa|costume|cake|cookie|insulation|drywall|t-?shirt|confetti|glitter|snow|smoke|popcorn|light|air|pressure washer|cap|video|game|arcade)[- ]+(guns?|pistols?|rifles?|grenades?|cannons?|swords?|bombs?)\M'
      '|\m(paintball|laser|airsoft field)[- ](guns?|markers?|rifles?)\M|\mcostumes?( with| and)?( an?| plastic| foam| toy)? (guns?|swords?|pistols?|rifles?)\M|\mgun[- ](style|shaped|type)\M|\msword ferns?\M|\m(cigarettes?|smoking) (disposal|butts?|bins?|receptacles?|urns?|ash ?trays?)\M|\m(guns?|rifles?|pistols?|ammo|ammunition|shotguns?)[- ](safes?|cabinets?|cases?|racks?|vaults?|bags?|box(es)?|cans?|stands?|scopes?|vises?|smithing|cleaning kits?|grips?|mics?|microphones?)\M|\mtop gun\M|\mguns n'
      '|\m(shotgun|rifle) (mic|microphone)s?\M|\mgun ?metal\M|\mfireworks? (backdrops?|projectors?|lights?|lamps?|machines?|displays?)\M|\mcold[- ]spark\M|\mbath bombs?\M|\m(cannabis|marijuana|weed) (grow(ing)?|trimm(er|ing)|dry(er|ing)|hydroponic) ?[a-z]*\M|\m(pistolets?|fusils?) (a|de) (colle|peinture|eau|air|chaleur|graisse|calfeutrer|clous|mastic|silicone|souder|sabler|agrafes|massage|scellement)\M|\mpistolets? (thermiques?|pulverisateurs?|cloueurs?|agrafeurs?|sableurs?)\M', ' ', 'g'),
    ('\m(ammunition|ammo|firearms?|guns?|handguns?|shotguns?|rifles?|carbines?|revolvers?|pistols?|muskets?|gun ?powder|airsoft|silencers?|crossbows?|tasers?|stun guns?|pepper spray|bear spray|tear gas|brass knuckles|knuckledusters?|switchblades?|butterfly knives|balisongs?|throwing stars?|nunchucks?|swords?|katanas?|bayonets?|grenades?|bombs?|explosives?|detonators?|dynamite|fireworks|firecrackers?'
     '|armes? a feu|fusils?|carabines?|pistolets?|munitions?|explosifs?|feux d.artifice|arbaletes?'
     '|cocaine|heroin|fentanyl|meth|methamphetamine|crystal meth|lsd|mdma|ecstasy pills?|ketamine|opioids?|opium|oxycodone|oxycontin|percocet|xanax|marijuana|cannabis|magic mushrooms?|psilocybin|shrooms|anabolic steroids?|prescription (drugs?|pills?|medications?|medicines?)|illegal drugs?|drugs|drogues?'
     '|cigarettes?|e-?cigarettes?|vapes?|tobacco|tabac|fake (ids?|passports?|licen[cs]es?|documents?|money)|counterfeit|stolen|escort services?|sexual services?|prostitution|pornograph(y|ic)|hacked accounts?)\M')) $$;
revoke all on function app.listing_forbidden(text) from public, anon, authenticated, service_role;
select pg_temp.patch_fn('app.listing_submit(uuid,uuid)'::regprocedure, $o$  m := app.listing_missing(p_listing);$o$, $n$  if app.listing_forbidden(l.title) is not null then
    if l.status in ('published', 'review', 'photos_needed') then update app.listing set status = 'draft', review_reason = null where id = p_listing; end if;
    return jsonb_build_object('status', 'draft', 'missing', '[]'::jsonb, 'reason', 'forbidden', 'word', app.listing_forbidden(l.title));
  end if;
  m := app.listing_missing(p_listing);$n$);
-- in the description such a word may be harmless ("no guns on site"): a person looks, once for each text
alter table app.listing add column words_ok text;
select pg_temp.patch_fn('app.listing_submit(uuid,uuid)'::regprocedure, $o$    when l.price_day_cents > app.setting_int('listing_max_price_day_cents') then 'price_check'$o$, $n$    when l.words_ok is distinct from md5(l.description) and app.listing_forbidden(l.description) is not null then 'forbidden_check'
    when l.price_day_cents > app.setting_int('listing_max_price_day_cents') then 'price_check'$n$);
select pg_temp.patch_fn('app.listing_publish(uuid)'::regprocedure, $o$  if not exists (select 1 from app.listing_photo$o$, $n$  if app.listing_forbidden(l.title) is not null then raise exception 'Ajar does not allow this item: the title says "%". Weapons, ammunition, explosives, drugs, tobacco and illegal things are not listed.', app.listing_forbidden(l.title) using errcode = 'P0001'; end if;
  if not exists (select 1 from app.listing_photo$n$);
select pg_temp.patch_fn('app.listing_publish(uuid)'::regprocedure, $o$review_reason = null, slug = v_slug$o$, $n$review_reason = null, words_ok = md5(description), slug = v_slug$n$);

-- 7. a stay is priced a night: the pages and emails that showed "a day" get the category
select pg_temp.patch_fn('app.listing_missing(uuid)'::regprocedure, $o$m := m || 'Price per day'::text;$o$, $n$m := m || case when l.category_id = 'stays' then 'Price per night' else 'Price per day' end;$n$);
select pg_temp.patch_fn('app.api_saved_mine(jsonb)'::regprocedure, $o$'status', l.status, 'price_day_cents'$o$, $n$'status', l.status, 'category_id', l.category_id, 'price_day_cents'$n$);
select pg_temp.patch_fn('app.d_book_search(jsonb)'::regprocedure, $o$'title', l.title, 'lister'$o$, $n$'title', l.title, 'category_id', l.category_id, 'lister'$n$);
select pg_temp.patch_fn('app.leads_mine(jsonb)'::regprocedure, $o$'slug', (select slug from app.listing where id = k.ask_listing_id), 'cents'$o$, $n$'slug', (select slug from app.listing where id = k.ask_listing_id), 'category_id', (select category_id from app.listing where id = k.ask_listing_id), 'cents'$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, $o$'price_cents', v_dearer.cents,$o$, $n$'category_id', c.category_id, 'price_cents', v_dearer.cents,$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, $o$' costs more a day. Tap to choose.'$o$, $n$case when c.category_id = 'stays' then ' costs more a night. Tap to choose.' else ' costs more a day. Tap to choose.' end$n$);
select pg_temp.patch_fn('app.wanted_match_due()'::regprocedure, $o$'price_cents', l.price_day_cents, 'place'$o$, $n$'price_cents', l.price_day_cents, 'category_id', l.category_id, 'place'$n$);
select pg_temp.patch_fn('app.api_tick_trust(jsonb)'::regprocedure, $o$select x.*, l.title, l.slug from$o$, $n$select x.*, l.title, l.slug, l.category_id from$n$);
select pg_temp.patch_fn('app.api_tick_trust(jsonb)'::regprocedure, $o$'title', c.title, 'slug', c.slug, 'old_cents'$o$, $n$'title', c.title, 'slug', c.slug, 'category_id', c.category_id, 'old_cents'$n$);

update app.schema_marker set version = 152, applied_at = now();
