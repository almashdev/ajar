# 0183: choose what the widget shows

- Request: platform REQ-120. "You never built out the dynamic island stuff and did all the notification mapping for the app."
- What: on an iPhone, Edit Widget, then Show, picks another board of the same person. A renter or lister: Waiting for you, Out now, Coming up. Admin, Support and Trust and Safety: one of their desks first. Finance and Marketing have one desk, so no choice.
- A note in the corner says what needs somebody ("2 late", "3 waiting") when the board does not lead with it already.
- `app.glance_facts` carries up to 60 rentals in place of 6, so "Out now" is complete.
- Kit 0.71.0. An older app shows neither.
- Test: `db/tests/99_zzzzzzzzzzzzzzzzz_widget_choices.sql`, `src/features/mobile/glance-view.test.ts`.
- Undo: a new migration puts the 6 back; take `more` and `chip` out of `glance-view.ts`.
