# 0257: rent by kind, we pick the item

A renter picks a kind (drill, party tent, speaker) and days, and lands on the item with the lowest price a day within 100 km (REQ-053, platform REQ-148).

- `app.pick_kinds` names the kinds. They are kinds the marketplace already tells apart (`app.title_facts`), so the list and the pick agree.
- `app.api_pick` asks the marketplace itself, lowest price first. A weekend counts as two days and a week as seven. By the hour and for a fixed sum is not compared. A member's listing is picked only when it is free on the days.
- `app.api_kinds` gives the tiles with what each starts from.
- A request is passed on only to an item of the same kind, for every request, not only picked ones. A shop item's price now counts too: a dearer one only after the renter says yes.
- `app.pick_watch` (each hour) opens one To do for Support while a kind has nothing, and closes it again.

Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_by_category.sql, src/features/pick/pick.test.ts.
