-- 0269 (almash REQ-105, REQ-148): the price of an extra day is not the price of one day. The reader of shop websites took it for one ($20 a day beside
-- $100 a weekend), so the item, the search and the pick of a whole item showed a price the shop will not honour. Reader 9 tells them apart and reads
-- every website once more: the reader now says its own number, so no setting has to follow it. Until then a day price that does not fit the item's own weekend and week is taken out; the weekend or week price stays and counts.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.source_sites_due(jsonb)'::regprocedure, 'coalesce(app.setting_int(''sourcing_reader''), 0)', 'greatest((p ->> ''reader'')::integer, app.setting_int(''sourcing_reader''), 0)');
update app.source_item i set price_day_cents = null from app.source_business b
 where b.id = i.business_id and b.claimed_at is null and i.ref is not null and i.price_day_cents is not null
   and (i.price_weekend_cents > i.price_day_cents * 3 or i.price_week_cents > i.price_day_cents * 9);
update app.schema_marker set version = 269, applied_at = now();
