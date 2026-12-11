-- 0108 REQ-071: the sitemap lists every catalogue item that passes the fact gate and the gated item x term x place grid.
-- The gates stay: an item needs seo_item_min_facts facts, a place needs live listings in range. Only the popular-items limit goes.
update app.setting set value = '"full"' where key = 'seo_scope';
update app.schema_marker set version = 108, applied_at = now();
