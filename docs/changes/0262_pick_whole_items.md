# 0262: rent by kind picks the whole thing, never a part

On the live site five kinds picked the wrong item (REQ-053, platform REQ-148): "Ladder" a ladder frame, "Party tent" tent hooks, "Chairs" the work of setting chairs up, "Speaker" a microphone stand, "Camping tent" a 10x20 pop-up tent.

- **What stands behind a dash is read.** It was cut away as an extra before the list of parts was checked.
- **Each kind says what it never is** (`app.pick_kinds().never`): a ladder toss game, a snowmobile trailer, a child's chair, marquee letters. The list of parts and services is longer.
- **A price far too low is not trusted.** Under a tenth of the third lowest price of its kind, an item is not picked and its price is not on the tile. This stops a part whose name nobody thought of.
- **Fast with a full stock.** All kinds at once took 36 seconds with 75,000 priced items near one point in a first version, and take 2 now; one kind takes 0.2.

Checked against 430 priced titles from the live site. Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_by_category.sql
