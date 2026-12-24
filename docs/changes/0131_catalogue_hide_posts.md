# 0131: the rule applied to the rows already loaded, and six posts (REQ-031)

- One set-based update applies the rule of 0130 to the existing items. On a copy with 299,608 rows it took 19 seconds; readers are not blocked. Two partial indexes keep the shown and hidden lists quick.
- Six posts for renters and listers: checking a tool at pickup, a fair day price, rent or buy, a backyard party, a first camping trip, listing photos. Admin edits or unpublishes them in Admin, Pages, blog and FAQ.

Test: db/tests/99_seo_rentable.sql.
