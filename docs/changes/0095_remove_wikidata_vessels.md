# 0095: remove named vessels from the catalogue

The first Wikidata load (class Q11446, ship) added about 152,000 individual named vessels to boats-watercraft. They are not rentable boat types and stay noindex. The class is removed from `data/seo/wikidata-classes.tsv`; this migration deletes the rows (source Wikidata, category boats-watercraft, kind model). Bulk delete: merge only after the owner's yes.
