# 0113 Data checks registry

REQ-029, REQ-030, REQ-035. Kit 0.42.0 `data-checks`.

- Before: the account banner from 0074 told a member what to fix, but staff saw none of it.
- Now each banner check is a row in `app.data_check`, with an `app.dc_account_<key>(uuid)` that reads the same rule through `app.dc_account_pick`. `app.api_data_checks` stays the one implementation.
- A check that blocks for some members and warns for others has two rows: the `_block` row is blocking, the other is a warning.
- Two new rules:
  - `payout_name`: the current payout bank account is in a name that is neither the member's name nor the business name.
  - `pickup_province`: a published listing's pickup postal code is in another province than its place.
- Staff use the door:
  - `staff_read data_checks` returns one account (`id`), or a list of every lister and renting member with something open.
  - `staff_do data_check_answer` puts a warning off (setting `data_check_later_hours`) or marks it correct with a reason. A blocking check is refused.
  - `staff_do data_check_remind` returns the `account_fix_details` notice that the server action sends. It works once a day, and it reopens a warning that was put off.
- When staff mark a warning correct, the member's banner closes it too, until its words change.
- New tables (from the kit template): `app.data_check`, `app.data_check_answer` and `app.data_check_reminder`. Each has row-level security on and no policy, and no role has a grant: the server role reaches them only through the door, as on every other table.
- UI:
  - The kit pop-up on `/staff/accounts/[id]`.
  - A new `/staff/data-checks` page in the Accounts area (users), for every staff role the users area allows.
- Tests: `db/tests/99_data_checks.sql` covers every check kind, the answers, the reminder and the grants. `db/tests/99_notification_matrix.sql` is the REQ-035 matrix.
- `staff_social_plan_ready` was sent in the transactional category. It is now in the staff category.
