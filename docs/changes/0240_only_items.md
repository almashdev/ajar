# 0240 Only things a person can rent stand in the feed (REQ-129, REQ-112)

- All 3,488 names of the live feed were read on Dec 26. About one in seven was an article, a question page or a notice of a shop's website ("Container Rental FAQs"), not an item.
- `app.source_not_item(name)` says which. The website reader's save leaves them out, and those already in get `gone_at`: hidden, not deleted. A shop that joined keeps its own list; an item somebody asked for stays.
- `app.source_title(name)` takes page words off a real name ("8 Yard Bin - GET A Quote" is "8 Yard Bin").
- The example picture fits better for signs, packers, mulchers and bicycle forks.

Rollback: `update app.source_item set gone_at = null` for the rows this migration marked (same `gone_at` moment as `app.schema_marker.applied_at` of 240), then restore `app.source_site_save` from the migration before.
