# 0009_listings: Listings pipeline

Migration `db/migrations/0009_listings.sql`.

Listings, photos, auto checks, publish or review (YP-02), missing-fields list (YP-03), IndexNow queue. A listing without a photo is never published.

Tests: `db/tests/` (run `bash scripts/test-db.sh`). Staff guide: no change to existing guides (first release).
