-- 0262 the pick is the whole thing (REQ-053, platform REQ-148). On the live site "Ladder" picked a "Ladder Frame" (a scaffold part), "Party
-- tent" picked "Tent Hooks", "Chairs" picked the work of setting chairs up, "Speaker" a microphone stand and "Camping tent" a 10x20 pop-up
-- tent. Three causes, each closed here: what stands after " - " was cut away before it was read, the list of parts was short, and nothing
-- stopped a price that is far too low for the thing. Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_by_category.sql, with those titles.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;


drop function app.pick_kinds(), app.pick_fits(text, text);
-- `word` is what the title must say, `never` what makes it another thing
create function app.pick_kinds() returns table (code text, label text, line text, cats text, fact text, n integer, word text, never text) language sql immutable set search_path = app, pg_temp as $$
  values ('drill', 'Drill', 'For holes and screws', 'tools', 'Drills', 1, 'drills?|perceuses?', 'drains?|sergeant|rigs?'), ('saw', 'Saw', 'For wood, tile or trees', 'tools', 'Saws', 2, '(chain ?)?saws?|scies?', 'see|horses?|blades?'), ('ladder', 'Ladder', 'To reach higher', 'tools', 'Ladders', 3, '(step ?)?ladders?|[eé]chelles?|escabeaux?', 'toss|games?|hoists?|challenge|jacob''?s?|back|lifts?'),
    ('pressure_washer', 'Pressure washer', 'For decks and driveways', 'tools,home-garden', 'Pressure washers', 4, '(pressure|power) washers?|laveuses? [àa] pression', 'surface|windows?'), ('floor_cleaner', 'Carpet cleaner', 'For carpets and floors', 'home-garden', 'Carpet and floor cleaners', 5, 'cleaners?|scrubbers?|polishers?|extractors?|shampooers?', 'drains?|windows?|glass|air|pools?|pressure|power'),
    ('generator', 'Generator', 'Power anywhere', 'equipment-hire', 'Generators and power', 6, 'generators?|g[eé]n[eé]ratrices?', 'time ?codes?|lines?|lasers?|levels?|fog|smoke|snow|bubbles?|foam|ozone|tone|signal|steam'), ('trailer', 'Trailer', 'To move big things', 'vehicles-trailers', 'Trailers', 7, 'trailers?|remorques?', 'child(ren)?(''?s)?|kids?(''?s)?|bikes?|bicycles?|snowmobiles?|sleds?|kayaks?|canoes?|boats?|horses?|stock|motorcycles?|offices?|stages?|toilets?|wash ?rooms?|bath ?rooms?|rest ?rooms?|movies?|film'),
    ('party_tent', 'Party tent', 'Shade for guests', 'party-events', 'Tents and canopies', 8, 'tents?|tentes?|chapiteaux?|marquees?|canop(y|ies)|gazebos?|pagodas?', 'numbers?|letters?|packages?|child(ren)?(''?s)?|kids?(''?s)?|camping|[1-9][ -]?person|signs?'), ('chairs', 'Chairs', 'Priced for each chair', 'party-events', 'Chairs and benches', 9, 'chairs?|chaises?|chiavari', 'child(ren)?(''?s)?|kids?(''?s)?|high(?! ?back)|wheel|booster|lifts?|massage|transport|dunk|stair'), ('bouncy_castle', 'Bouncy castle', 'For a birthday', 'party-events', 'Bouncy castles', 10, 'bounc(y|e|ers?)|castles?|ch[aâ]teaux?', 'nuts?|balls?|sand'),
    ('speaker', 'Speaker', 'Music and speeches', 'cameras-electronics', 'Speakers and sound', 11, 'speakers?|haut-?parleurs?|(pa|sound) systems?', 'micro(phone)?s?|mics?|sub-?woofers?|speaker amp(lifier)?s?'), ('projector', 'Projector or screen', 'Movies and slides', 'cameras-electronics', 'Projectors and screens', 12, 'projectors?|projecteurs?|screens?|[eé]crans?', 'green|fabrics?|lattice|touch|privacy|shower|divid(er|ing)|overhead|slides?|lasers?|gobo|stars?|galaxy|lasers?|windows?|fire'), ('camera', 'Camera', 'Photo and video', 'cameras-electronics', 'Cameras', 13, 'cameras?|camcorders?|dslrs?|mirrorless', 'riser|support|control|tripods?|gimbals?|monitors?|follow focus|dolly|sliders?|disposable|security'),
    ('camping_tent', 'Camping tent', 'For a night outside', 'outdoor-camping', 'Tents', 14, 'tents?|tentes?', 'pop[ -]?up(?! camping)|[1-9]\d+ ?(''|’|′|ft|feet|foot)? ?[x×] ?\d+.*|canop(y|ies)|frames?|marquees?|party|parties|events?|weddings?|carnival|military|sail ?cloth|child(ren)?(''?s)?|kids?(''?s)?'), ('bike', 'Bike', 'For a day out', 'sports', 'Bikes', 15, 'bikes?|bicycles?|v[eé]los?|tandems?', 'exercise|stationary|spin|arcade|pedals?|clip-?in|tables?|trailers?|scooters?|helmets?|rollers?') $$;
-- Is a title the thing itself? A part, a service or a game for it is not, also behind a dash ("Chair - Set Up"). What comes after "with",
-- "and", a comma or a bracket is an extra.
create function app.pick_fits(p_word text, p_never text, p_title text) returns boolean language sql immutable parallel safe as $$
  select h ~* ('\m(' || p_word || ')\M') and h !~* ('\m(' || p_never || ')(\M|$)') and h !~* ('\m(' || p_word || ')\M.*' || a) and h !~* (a || '.*\m(for|pour|to fit)\M')
      and h !~* '^\s*(housses?|couvre|installation|montage|livraison|poids|supports?|m[eè]ches?|lames?|piquets?|planchers?|murs?|batteries)\M'
    from (select regexp_replace(p_title, '(,|\(| [+&] |\mw/|\m(with|without|incl\.?|includ\w*|and|avec|sans|et)(\M| )).*$', '', 'i') as h,
      '\m(bits?|blades?|chains?|covers?|weights?|stands?|batter(y|ies)|chargers?|racks?|locks?|hitch(es)?|stabili[sz]ers?|levell?ers?|legs?|pegs?|poles?|stakes?|straps?|cases?|bags?|adapt[eo]rs?|cables?|cords?|mounts?|brackets?|side ?walls?|walls?|helmets?|cushions?|pads?|sash(es)?|hoses?|nozzles?|wands?|tips?|lens(es)?|filters?|tripods?|horses?|guides?|jacks?|blowers?|heaters?|lights?|lighting|fans?|floor(s|ing)?|carts?|doll(y|ies)|carriers?|seats?|pumps?|parts?|accessor(y|ies)|attachments?|kit for|remotes?|solutions?|detergents?|shampoos?|chemicals?|delivery|set[ -]?up|tear[ -]?down|take[ -]?down|labou?r|services?|install(ation|ing)?|repairs?|frames?|hooks?|mic(rophone)?s?|ties?|bands?|bows?|nuts?|clamps?|cages?|rigs?|risers?|gimbals?|housings?|pedals?|windows?|doors?|curtains?|liners?|rails?|skirts?|panels?|ballasts?|sand ?bags?|anchors?|ropes?|hardware|shel(f|ves)|trays?|ramps?|wheels?|t[iy]res?|games?|toss|deposit|waiver|operator|shash\w*|connectors?|controls?|controllers?)\M' as a) x $$;
-- As 0257, and a price under a tenth of what the cheapest ones of the kind ask (the third lowest, once there are three) is not
-- picked and not shown: a part with a name nobody thought of is always far cheaper than the thing.
create or replace function app.pick_rows(p_lat float8, p_lng float8, p_code text default null, p_me uuid default null) returns table (code text, src text, id uuid, km float8, cents integer) language sql stable security definer set search_path = app, pg_temp as $$
  with k as materialized (select x.code, x.word, x.never, c.cat, 'kind:' || x.fact as f from app.pick_kinds() x cross join unnest(string_to_array(x.cats, ',')) c(cat) join app.category g on g.id = c.cat and g.active where p_code is null or x.code = p_code),
  near as materialized (select b.id, b.km from (select b.id, app.feed_km(p_lat, p_lng, coalesce(b.lat, pl.lat), coalesce(b.lng, pl.lng)) as km from app.source_business b join app.account a on a.id = b.account_id join app.place pl on pl.id = b.place_id
    where b.listed and b.opted_out_at is null and b.stock_n > 0 and a.suspended_at is null and a.deleted_at is null and (p_me is null or (b.account_id <> p_me and not app.members_blocked(p_me, b.account_id)))) b where b.km <= 100),
  c as materialized (select * from (select k.code, 'shop'::text as src, i.id, near.km, i.rate_cents as cents, i.title, k.word, k.never from near join app.source_item i on i.business_id = near.id join k on k.cat = i.category_id and k.f = any (i.facts)
   where i.ref is not null and i.gone_at is null and not i.loose and coalesce(i.price_day_cents, i.price_weekend_cents, i.price_week_cents) > 0 and i.rate_cents > 0
     and not exists (select 1 from app.listing l where l.id = i.listing_id and l.status = 'published')
  union all
  select k.code, 'listing', l.id, l.km, l.cents, l.title, k.word, k.never from (select l.id, l.title, l.facts, l.category_id, app.feed_km(p_lat, p_lng, coalesce(pl.lat, u.lat), coalesce(pl.lng, u.lng)) as km, app.to_base(l.price_day_cents, app.listing_currency(l))::integer as cents
      from app.listing l join app.account a on a.id = l.account_id join app.place pl on pl.id = l.place_id left join app.place u on u.id = pl.parent_id
     where l.status = 'published' and l.slug is not null and l.sale_mode <> 'sell' and l.rent_mode <> 'hourly' and l.price_day_cents > 0 and a.suspended_at is null and a.deleted_at is null
       and (p_me is null or (l.account_id <> p_me and not app.members_blocked(p_me, l.account_id)))) l join k on k.cat = l.category_id and k.f = any (l.facts)
   where l.km <= 100) u order by u.code),
  -- read kind by kind: Postgres keeps only the last 32 patterns, and mixed kinds took ten times as long
  r as materialized (select c.code, c.src, c.id, c.km, c.cents from c where app.pick_fits(c.word, c.never, c.title)),
  low as (select r.*, nth_value(r.cents, 3) over (partition by r.code order by r.cents, r.id rows between unbounded preceding and unbounded following) as mid from r)
  select low.code, low.src, low.id, low.km, low.cents from low where low.mid is null or low.cents * 10 >= low.mid $$;
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'app.pick_fits((select k.word from app.pick_kinds() k where k.code = ch.pick), l.title)', '(select app.pick_fits(k.word, k.never, l.title) from app.pick_kinds() k where k.code = ch.pick)');
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('pick_kinds', 'pick_fits') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
update app.schema_marker set version = 262, applied_at = now();
