-- 0095 Catalogue: remove the individual named vessels the first Wikidata load put in boats-watercraft (Dec 5 run of class
-- Q11446, about 152,000 rows). They are not things people rent. Only rows from that source, in that category, of kind model.
-- Needs the owner's yes before it merges (a bulk delete).
delete from app.seo_item where source = 'Wikidata' and category_id = 'boats-watercraft' and kind = 'model';
update app.schema_marker set version = 95, applied_at = now();
