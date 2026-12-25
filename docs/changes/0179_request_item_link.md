# 0179: a request links its item only while the item is on the site

- Request: REQ-116 (every button works).
- What: the staff page of a request showed a link to a paused listing, which opened "not found". It now shows the title alone.
- Test: `db/tests/99_zzzzzzzzzzzzzzz_request_item_link.sql`.
- Undo: a new migration gives `slug` back without the condition.
