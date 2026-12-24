# 0130: the item catalogue shows only things a person can rent (REQ-031, REQ-029)

- Each item has a reason when it is hidden (`hidden_reason`: weapon, single, named, historical, not_rentable, unsure, staff). Nothing is deleted.
- `app.seo_hide_reason()` decides from source, kind, name and group. Shopify types, seed items and books stay, except weapons and ammunition. A Wikidata row is shown only when it is a type of thing that passes the rentable test.
- A trigger applies the rule to every insert and to a change of name, kind, source or facts, so new imports follow it.
- A hidden item leaves the catalogue, counts, search, chips, comparison pools and the sitemap. The item read answers `{"hidden": true, "category_id": ...}` and its pages redirect to the category for good.
- Staff doors: `item_pages`, `item_page_set` (hide, show, back to the rule, new price, popular order), `item_model_set` (rent percent and lowest day price of a category). Admin and marketing only. Each change is in the audit log with the values before and after. A weapon can never be switched on.
- Pages to refresh (platform REQ-110): the daily Search Console sync lists written pages (posts and content pages) that slip, with the reason. Doors `page_refresh` and `page_refresh_do` hold a draft; the page changes only when a person approves. Settings `gsc_rewrite_on` and `gsc_rewrite_per_day`.

Test: db/tests/99_seo_rentable.sql.
