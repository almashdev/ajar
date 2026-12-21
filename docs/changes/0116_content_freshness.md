# 0116: content freshness (almash REQ-110, Ajar REQ-1229)

- Dates: trigger `content_touch` on `app.content` now runs kit `app.content_touch` in place of `app.touch_updated`. `updated_at` moves only when title, body, meta title or meta description changes; a hand-edited date is put back and a publish or IndexNow stamp does not move it.
- Stale winners: `app.gsc_rewrite_queue` accepts reason `stale`. `app.api_gsc_begin` returns `content_dates` (posts and pages that are live). The rewrite writer is still off (`rewrite_on` false), and Ajar has no rewrite page in staff yet, so nothing is queued or shown until it is switched on.
- Kit 0.44.2. Test: db/tests/99_content_freshness.sql. Schema marker 0116.
