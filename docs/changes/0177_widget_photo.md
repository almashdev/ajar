# 0177: the widget shows the photo of the item

- Request: REQ-120. The owner asked for widgets with photos where they help.
- What: the widget's first thing and its rows show the first photo of the listing, 256 px wide. Only a public listing's photo is used. The Lock Screen and the Dynamic Island never show a photo.
- `/media/<key>?w=256` answers a small JPEG of a public listing photo.
- Kit 0.70.0. An older app leaves the photo out.
- Test: `db/tests/99_zzzzzzzzzzzzzz_widget_photo.sql`, `src/features/mobile/glance-view.test.ts`.
- Undo: a new migration takes `pic` out of `app.glance_facts`.
