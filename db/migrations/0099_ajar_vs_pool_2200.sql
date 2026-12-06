-- 0099 Ajar comparison pool ceiling 2,200 (REQ-026). The plan's arithmetic for the supply pages was wrong (3,630 items x 4 angles x 11,770
-- places is 171 million, not 171 billion), so the comparison grid is the lever that reaches hundreds of billions: 17 categories x 2,200 x 2,199 / 2
-- pairs x 11,770 places is at most about 484 billion, which stays under a trillion by construction.
update app.setting set value = '2200' where key = 'seo_vs_pool';
update app.schema_marker set version = 99, applied_at = now();
