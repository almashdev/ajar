# 0178: A website with nothing to rent keeps no items (platform REQ-129, REQ-124)

- A read that answers with nothing to rent, or a website that says no, was sold or is parked, now takes the items of the read before it off Ajar. A website that does not answer keeps them.
- Items that earlier reads left behind go at once. A joined shop is never changed.
- Why: stores that only sell kept bike hubs and clothes on the live lists after the corrected reader found no rentals there.
- This changes a choice of 0164, where such an item stayed without its photos.
- Test: `db/tests/99_zzz_shop_inventory.sql`, `db/tests/99_zzzzzzzz_site_photos.sql`.
