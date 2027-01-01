# 0263: three days before a shop photo counts as gone

- A photo leaves an item only when the shop's website says "gone" (404 or 410) on three different days, or gives no picture six times over five days. Before (0260) twice in six hours was enough, so a website that was broken for a day could have lost its photos.
- One good answer starts the count again.

Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_photo_gone.sql
