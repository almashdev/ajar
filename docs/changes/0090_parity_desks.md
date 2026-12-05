# 0090: parity desks (REQ-068)

Ported in purpose from the reference platform's Unanswered, Messages, Live and Deposits staff desks, re-written for rent requests.

- `app.d_unanswered`: rent requests nobody answered, messages from a renter or lister with no reply for an hour, and new leads nobody owns, longest wait first.
- `app.d_inbox`: every rent request conversation, newest message first, with "needs a reply" when the renter or lister wrote last on an open request. Private staff notes are never shown as the last message.
- `app.d_live`: late returns, pickups today and tomorrow, returns due today and everything out now, on Toronto days.
- `app.d_deposits`: holds still on a renter's card and failed holds, with open claims and a ready flag. Releasing a hold stays in `d_deposit_release` on the request page (money out, Admin and Finance).
- All four are reads on the door (`door_allow`, count pinned at 168) and on the hub list (`hub_door_allow`). Pages `/staff/unanswered`, `/staff/inbox`, `/staff/live`, `/staff/deposits` and `/staff/tasks` (the existing `todos` read, grouped by role) with menu items for the roles they fit. Public pages `/cancellation-policy` (reads the cancellation settings) and `/link-expired`.
