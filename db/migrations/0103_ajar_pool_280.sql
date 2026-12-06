-- 0103 Ajar page cap (REQ-027). The server count after 0102 was 5.4B addressable, over the 5B the owner set (Dec 6 08:14 Toronto) and above
-- Boook's 3.7B. The comparison pool is lowered from 300 to 280 an item category: pairs fall by about 13 percent, to roughly 4.7B in all.
-- The /lend pool stays 300 (it is only about 0.14B).
update app.setting set value = '280' where key = 'seo_vs_pool';
select app.seo_refresh_vs_rank();
update app.schema_marker set version = 103, applied_at = now();
