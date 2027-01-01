# 0267: an item leaves a shop's list only when its own page was read

- Cause: the reader has a page budget for each website. A reading that reached fewer pages than the one before took every other item as gone, with its price and photos (January 1).
- Now the reader says which pages answered and whether it read everything. An item on a page it did not reach stays as it was, for at most 60 days. An item it knows only by the address of a page changes nothing.
- What the reading of January 1 took away is back, and those websites are read again first.

Test: db/tests/99_zzz_shop_inventory.sql, scripts/sourcing/items.test.ts
