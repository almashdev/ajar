-- 0170 platform REQ-129, REQ-124: every rental business's website is read once more by reader 4, which leaves out what a shop
-- only sells: "ready in 24 hours" is no longer a price a day, and a product beside the rentals is not one of them.
update app.setting set value = '4' where key = 'sourcing_reader';
update app.schema_marker set version = 170, applied_at = now();
