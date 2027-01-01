-- 0266 (almash REQ-151): the description of a listing for search engines is made of whole sentences. It was cut at 160 characters, so most ended
-- in the middle ("... in outdoor and camping. Send a."), and it called every lister a verified neighbour. Now a sentence is added only when it fits.
create or replace function app.listing_seo_copy(l app.listing) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_place text := (select name from app.place where id = l.place_id); v_item text := btrim(l.title); v_title text; v_desc text; s text;
  dollars text := 'FM999990.00';
begin
  if length(v_item) = 0 or v_place is null then return jsonb_build_object('title', null, 'description', null); end if;
  v_title := v_item || ': rent in ' || v_place;
  if length(v_title) > 53 then v_title := btrim(left(v_item, greatest(53 - length(': rent in ' || v_place), 12))) || ': rent in ' || v_place; end if;
  v_title := left(v_title, 53);
  if length(v_title) < 20 then v_title := left(v_title || ' on Ajar by the day', 53); end if;
  v_desc := 'Rent ' || v_item || ' in ' || v_place || coalesce(' for $' || replace(to_char(l.price_day_cents / 100.0, dollars), '.00', '') || ' a day', '') || ' on Ajar.';
  if length(v_desc) > 160 then v_desc := regexp_replace(left(v_desc, 158), '[\s,.;:]+\S*$', '') || '.'; end if;
  foreach s in array array_remove(array[
    case l.condition when 'new' then 'New condition.' when 'like_new' then 'Like new.' when 'good' then 'Good condition.' when 'well_used' then 'Well used and working.' end,
    'Choose your dates and ask the lister: asking is free.',
    'A week is $' || replace(to_char(l.price_week_cents / 100.0, dollars), '.00', '') || '.',
    'Pick it up locally.'], null) loop
    if length(v_desc) + 1 + length(s) <= 160 then v_desc := v_desc || ' ' || s; end if;
  end loop;
  return jsonb_build_object('title', v_title, 'description', v_desc);
end $$;
-- the listings that are there now: the trigger writes both again, the team's own words stay
update app.listing set seo_manual = seo_manual where not seo_manual;
update app.schema_marker set version = 266, applied_at = now();
