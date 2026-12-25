# 0140_shop_inventory: rental shops of all Canada and what each one rents, from its own website (REQ-031, REQ-105)

- Areas: the import takes any province or territory (`AREAS=ON,QC` or the Admin setting `sourcing_areas`). `app.source_area` knows which map release is in for each. A town with three shops, or one far from any other, gets an entry in `app.place` with `shop_town` set and `active` off, so member lists and publishing do not change. Smaller towns stay with the nearest town.
- Kinds: twenty new kinds of rental (sound and music, cameras, inflatables, linen, toilets, containers, scaffolding, power, heating and cooling, medical, fitness, appliances, kitchen, moving, baby gear, games, sports, computers, garden, cleaning).
- Items: `app.source_item` holds real items (name, kind, the price the shop states for a day, a weekend or a week, the item's page, when it was read). No description and no picture is stored. A thing gone from the site is marked, never deleted.
- `app.source_sites_due` and `app.source_site_save` serve the reader job. A chain is read once. A doubtful shop is listed only when its own website shows what it rents. A claimed or removed shop is never read or changed.
- `stock` (new gateway name): items of a shop, near a point, in a town, in a category or by name, a page at a time. The public list of shops carries a count only.
- Claiming makes a draft listing from each item (up to 400). The owner checks and publishes each one.
- Privacy: the email a shop publishes is stored for its claim page only and is in no public answer. A site that asks for no mail is flagged, and no email goes to it even when sending is turned on. Sending stays off.

Test: `db/tests/99_zzz_shop_inventory.sql` (with 100,000 items), `scripts/sourcing/pick.test.ts`, `scripts/sourcing/items.test.ts`.
