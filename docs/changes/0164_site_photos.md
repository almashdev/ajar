# 0164: the photos of a shop's own website (platform REQ-129, REQ-118)

An item of a rental shop shows every photo the shop's own website has of it. We keep only the addresses: each photo loads from the shop's own address, with a credit and a link to the page it stands on.

- Order of a picture: the shop's own published listing, its website's photos, a labelled example photo, a drawing. A photo that does not load gives way to the next one, then to the example.
- `source_item.photos` (at most 30, https only) and `photo_url`. `source_site_save` takes `photos` and `photo_url` on each item, and `reader`. A good read replaces them; a website that says no, was sold or is gone loses them at once; one that does not answer keeps them. Another web address starts with none.
- `app.source_photo` is the one place that decides whether photos show. `feed` and `stock` answer `photo` and `photo_from` ({name, url}), `source_items` also `photos`. `source_site_photos` is the off switch.
- "Remove my photos" works at once: in the invitation, on the claim page (`/claim/<token>?do=photos`), on the shop page of a joined shop, in the app, and for staff beside "Take the shop off". `photos_off` lasts, holds for every shop of the same website, and tells the reader not to look (`photos: false` in `source_sites_due`). A shop that leaves Ajar takes its photos along.
- `sourcing_reader` is 3: a website read by an older reader is due once more. `site_reader` keeps the version that read it.
- A shop that has joined is still read while photos of its website show, for those photos only: a no on the website counts there too. A good read that shows nothing to rent takes the photos off.
- The first small circle of the feed looks 10 km farther, because a photo makes an item 10 km nearer.
- A website shared by more than 15 places no longer proves a hidden one.
- `feed_item.photo_from`: whose website a photo of a Boook.ca item is from, when its feed says so.
- A claim still makes drafts without photos: a listing shows its owner's own uploads only.

Undo: set `source_site_photos` to false. The columns can stay.
