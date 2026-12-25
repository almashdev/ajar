# 0138: Roles for the new desks, pickup address for a booked rental, three phone alerts, book pages out of search

- Request: REQ-031.
- What: the desks added in December (e-Transfers, gift cards, lead emails, shop notes, wanted requests, item pages, pages to refresh) name their roles in `app.door_role`. The renter of a booked rental sees the pickup address, as the site promises. A saved phone number clears the "Mobile number" check. A phone alert goes out when the lister makes an offer or asks a question, and when a payout is sent. A book page counts no facts, so it is noindex and out of the sitemap; the rows and pages stay.
- Why: the parts were built side by side and joined here. The book pages said little beyond their title.
- Test: `db/tests/99_zzzz_joined.sql`.
- Undo: a new migration that drops the two triggers and restores the earlier function texts.
