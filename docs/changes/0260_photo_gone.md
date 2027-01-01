# 0260: a photo that is gone is forgotten

Found by the full simulation (platform REQ-149): some photos of shops stand on a card although the shop's website no longer has them, so the card stayed empty.

- The server tells the database what the shop's website really answered for a photo (kit `photoCache`, `onAnswer`).
- "Gone" twice, at least six hours apart, or no picture six times over three days: the address leaves the item. The card then shows the next photo, or the example photo of its kind, and no longer counts as an item with a photo.
- A later read of the website does not bring the address back. After 60 days it may try again.

Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_photo_gone.sql
