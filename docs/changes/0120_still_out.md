# 0120: an item that is still out is not free (almash REQ-112, reference platform REQ-1268)

- A rental whose return time has passed kept only its own days, so the next days could be offered and booked while the renter still had the item. Now `app.units_free` counts it as taken on every later day until it is marked returned: requests, offers, acceptances, holds, the listing's calendar and "Which items are free" all read that one function.
- The refusal names the rental that is still out ("This item is still out on rental AJ-10001. Mark that rental returned first."), and "Which items are free" says why.
- The renter's own extension still works. Marking the rental returned frees the days at once. The late notices and the Trust and safety To do are as before.
- Backward compatible: two new functions and five patched ones; the previous image runs on this schema.
- Test: db/tests/99_still_out.sql. Schema marker 0120.

## For staff and listers
- An item that is late coming back cannot be offered or booked again until its rental is marked returned.
