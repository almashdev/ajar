# 0214: every page is offered to search (platform REQ-134)

- The owner, Dec 26: offer every single page, the same rules for each brand. Item, use, comparison, rent or buy, earning, lending, place, town and shop pages all ask to be listed; no page waits for a number of facts or listings. Places we do not serve say they are coming soon.
- Sitemap files are worked out from their number and one short read (`app.api_seo_lists`), 50,000 addresses each. The reads that counted and listed gated pages are gone, with their four settings.
- A thing listed twice is one page: the second address redirects to the first (`app.seo_join_twins`, after every import). A use that does not fit an item redirects to the item.
- Every page has its own title of 20 to 60 characters with the item and the place.
- Tests: `db/tests/99_seo_catalogue.sql`, `db/tests/99_seo_rentable.sql`, `src/features/seo/seo.test.ts`, and the end to end run draws random addresses from every kind of file.
- Undo: a new migration that puts the settings and `api_seo_sitemap` of 0122 back; the pages alone can be held back by `noindex` in their metadata.
