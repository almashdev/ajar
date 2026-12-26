# Search follow-up

Platform REQ-112 and REQ-134, from the independent review of 0220. No migration.

- Two branches of one rental shop in the same part of town had one title and one description. Each now says its branch number.
- The sitemap of our own pages keeps its last good list when the database cannot answer. Before, a failed read left pages out.
- That list is split at 50,000 addresses: `core.xml`, then `core-2.xml` and on.
- A page title never cuts the name of its place (kit 0.98.1).

Test: src/features/shops/match.test.ts, tests/e2e/run.mjs.
