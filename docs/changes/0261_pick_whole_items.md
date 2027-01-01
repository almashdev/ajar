# 0261: rent by kind picks the whole thing, never a part

On the live site five kinds picked the wrong item (REQ-053, platform REQ-148): "Ladder" a ladder frame, "Party tent" tent hooks, "Chairs" the work of setting chairs up, "Speaker" a microphone stand, "Camping tent" a 10x20 pop-up tent.

- **What stands behind a dash is read.** It was cut away as an extra before the list of parts was checked.
- **Each kind says what it never is** (`app.pick_kinds().never`): a ladder toss game, a snowmobile trailer, a child's chair, marquee letters. The list of parts and services is longer.
- **A price far too low is not trusted.** Under a tenth of what the cheapest ones of the kind ask, an item is not picked and its price is not on the tile. This stops a part whose name nobody thought of.

Checked against 430 priced titles from the live site. Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_by_category.sql
