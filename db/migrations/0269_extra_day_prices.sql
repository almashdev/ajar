-- 0269 (almash REQ-105, REQ-148): the price of an extra day is not the price of one day. The reader of shop websites took it for one ($20 a day beside
-- $100 a weekend), so the item, the search and the pick of a whole item showed a price the shop will not honour. Reader 9 tells them apart and reads
-- every website again. Until then a day price that does not fit the item's own weekend and week is taken out; the weekend or week price stays and counts.
update app.source_item i set price_day_cents = null from app.source_business b
 where b.id = i.business_id and b.claimed_at is null and i.ref is not null and i.price_day_cents is not null
   and (i.price_weekend_cents > i.price_day_cents * 3 or i.price_week_cents > i.price_day_cents * 9);
update app.schema_marker set version = 269, applied_at = now();
