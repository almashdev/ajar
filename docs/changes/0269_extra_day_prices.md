# 0269: the price of an extra day is not the price of one day

- Found by the live check of renting by category: a tent at $20 a day, $100 a weekend and $200 a week. $20 is the shop's price for each day more.
- Counted on the live site before the change: 13,982 items have a day price, 173 of them (24 shops) one that does not fit their own weekend or week.
- Causes in the reader, each from a real page: a second day column ("First day, Add. day") took the place of the first; "Extra days", "Additional 24 hours", "each day after" and "a day from 28 days" counted as a day; and "Daily $55 Weekend $100 Weekly $250" was read one word off, so the week price stood under the weekend, and "Daily $45 Weekly $180" became $180 a day.
- Reader 9 reads all of these right, and takes out a day price that still does not fit: a weekend above three days, or a week above nine. Shops do ask seven to eight days for a week, so those stay.
- The migration takes those day prices out at once. The weekend or week price stays and is the price the site counts with. Every website is read again with reader 9: the reader now gives its own number to `app.source_sites_due`. Before, a setting had to be raised by hand for that, and it was forgotten since reader 5.

Test: db/tests/99_zzz_shop_inventory.sql, scripts/sourcing/items.test.ts
