-- Marketplace parity, part 9: the home page for each visitor (YP-41). A new build of YORENT_PARITY; written here (no
-- source row covers it), see docs/changes. The browser keeps the visitor's recently viewed listings (first-party, on
-- the device only, cleared with one button) and the chosen area; signed-in members add their saved listings and their
-- area. Nothing is stored about a visitor on the server and no outside tracker is used. A new visitor gets the same
-- home page as before.

insert into app.setting (key, value, label, grp, is_public) values
  ('home_personal_on', 'true', 'Home page: show rails from the visitor''s recent views, saved listings and area', 'content', true),
  ('home_rail_size', '8', 'Home page: listings in each personal rail', 'content', false);

create function app.api_home_for_you(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); v_n integer := least(greatest(coalesce(app.setting_int('home_rail_size'), 8), 2), 16);
  v_ids uuid[]; v_place text; v_seen jsonb; v_saved jsonb; v_like jsonb; v_near jsonb; v_place_name text;
begin
  if not app.setting_bool('home_personal_on') then return jsonb_build_object('rails', '[]'::jsonb); end if;
  -- the recent ids the browser sent, newest first, at most 20, only well-formed ones
  select array_agg(x::uuid order by o) into v_ids from (select x, o from jsonb_array_elements_text(coalesce(p -> 'recent', '[]'::jsonb)) with ordinality t(x, o)
    where x ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' limit 20) r;
  select coalesce(jsonb_agg(c order by o), '[]'::jsonb) into v_seen from (select app.listing_card(l) c, o from unnest(v_ids) with ordinality u(id, o) join app.listing l on l.id = u.id
    where l.status = 'published' and l.account_id is distinct from v_me order by o limit v_n) s;
  if v_me is not null then
    select coalesce(jsonb_agg(c), '[]'::jsonb) into v_saved from (select app.listing_card(l) c from app.saved_listing s join app.listing l on l.id = s.listing_id
      where s.account_id = v_me and l.status = 'published' order by s.created_at desc limit v_n) s;
  end if;
  -- more like what they looked at: the lister-picked suggestions first, then the same categories, newest first, not already seen
  if v_ids is not null then
    select coalesce(jsonb_agg(app.listing_card(l) order by k.rank, l.published_at desc nulls last), '[]'::jsonb) into v_like
      from (select r.id, min(coalesce(x.sort, 1000)) as rank from app.listing r
              left join app.listing_reco x on x.reco_id = r.id and x.listing_id = any (v_ids)
             where r.status = 'published' and not r.id = any (v_ids) and r.account_id is distinct from v_me
               and (x.listing_id is not null or r.category_id in (select category_id from app.listing where id = any (v_ids)))
             group by r.id order by min(coalesce(x.sort, 1000)), max(r.published_at) desc nulls last limit v_n) k join app.listing l on l.id = k.id;
  end if;
  -- near them: the area they chose in the browser, else the member's own area
  v_place := coalesce(nullif(p ->> 'place', ''), (select place_id from app.account where id = v_me));
  select name into v_place_name from app.place where id = v_place and active;
  if v_place_name is not null then
    select coalesce(jsonb_agg(c), '[]'::jsonb) into v_near from (select app.listing_card(l) c from app.listing l
      where l.status = 'published' and l.place_id = v_place and l.account_id is distinct from v_me and not l.id = any (coalesce(v_ids, '{}'))
      order by l.published_at desc nulls last limit v_n) s;
  end if;
  return jsonb_build_object('rails', (select coalesce(jsonb_agg(r order by o), '[]'::jsonb) from (values
      (1, jsonb_build_object('id', 'recent', 'title', 'Pick up where you left off', 'rows', v_seen)),
      (2, jsonb_build_object('id', 'like', 'title', 'More like what you looked at', 'rows', v_like)),
      (3, jsonb_build_object('id', 'saved', 'title', 'Your saved listings', 'rows', v_saved, 'more', '/account/saved')),
      (4, jsonb_build_object('id', 'near', 'title', 'New near ' || v_place_name, 'rows', v_near, 'more', '/in/' || v_place))) t(o, r)
    where case when jsonb_typeof(r -> 'rows') = 'array' then jsonb_array_length(r -> 'rows') > 0 else false end));
end $$;

insert into app.api_allow (name) values ('home_for_you');
select app.posture(array[]::text[]);
update app.schema_marker set version = 56, applied_at = now();
