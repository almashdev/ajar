# 0291: accounts, phone numbers, lister papers and supplier quotes

Six gaps against the reference platform (REQ-150).

**Lawyer: the text of the program terms (version 1) is a draft that we wrote. A lawyer must read it before any lister signs.** It is why asking is off. An Admin publishes the lawyer's text as a new version on **Program terms**.

## What starts on release

- **Phone numbers by role.** Support, Trust and Safety and Admin see whole numbers of customers (setting `phone_full_roles`). Finance and Marketing see the last two digits. `app.door` masks every read of every role, so pages, app views, the inbox, search and exports have it alike, also one written later. Call goes through the shared line. Show the number is counted for a day (`phone_show_daily`, 40) and logged. Numbers of listed shops stay whole: staff phone them.
- Nothing else changes for anybody until they use it. Nobody is written to.

## Look at an account

- An Admin opens an account with a reason for 15 minutes (`view_as_minutes`) and sees every page. `app.api` runs each call in a transaction that cannot write, so Postgres refuses every change, also in a function written later. Calls past `app.api` run in a read-only transaction too, and the proxy refuses uploads. Each kind of read is in the audit log once for a look.
- A look that ended, or that could not be checked, refuses every call for a member (`lookFields` in `src/lib/view-mark.ts`). The page goes back to the staff portal and takes the cookie away. It never goes on as the Admin's own member account.
- Exempt, because they are about the browser and not the member: the staff session, rate limits, the error log, and the end of the look.

## Sign-in addresses and joined accounts

- A member asks for another address with their password. A link goes to that address. Opened while signed in, it proves both. They sign in with it from now on, keep both, or join the account behind it.
- The old address signs in for a week at least, and both get an email, so an owner can stop a change they did not ask for.
- `app.account_join` moves every row with a reference to an account, found in the catalog, and the columns without one (`account_soft_refs`; the test fails when a new column is in neither). A row that the kept account has already stays on the closed account, is counted, and is in `account_merge`. Nothing is deleted except sign-ins.
- Their emails, chats, forms and links move with them in the inbox (`app.inbox_moved`). What they brought as a lead finder moves too, at the fee of then.
- Statements that were sent stay as they were sent, and the lister reads those of both accounts. Together they are one chain: an item counts once, and the next statement carries the sum of both. A draft is made again.
- Erasing the member also clears the closed accounts: the name, the shop name, the bio, the tagline, and the lists of emails to each address.
- It stops while money is on its way, when the two are the two sides of one rental, and for the other reasons in `account_join_stops`. Different fees: only an Admin.
- An Admin joins with a reason of 10 letters or more. The bank account, name, phone and settings of the kept account stay.

## Lister documents and program terms

- Documents (`lister_document`): sent, approved, returned, taken back, run out. Files are under `listerdoc/`, never on `/media`; each opening by staff is logged. Reminders before the last day are off (`lister_document_reminders`, `lister_document_days` 30).
- Program terms are an agreement of kind `lister_terms`, signed as rental terms are (kit esign). Off: `lister_terms_on`, `lister_terms_reminders` (every `lister_terms_remind_days`, 7, three at most for a version). `lister_exit_days` and `lister_change_days` (30) are filled into the text. Not signing stops nothing.

## Supplier quotes

- The kit's supplier quotes, with two additions: the next steps that are due, and answers later than `quote_reply_days` (2). Both open one To do for Support, which closes by itself. Nothing is sent to a supplier.

Job `people`, every hour. Emails: `account_email_confirm`, `account_email_changed`, `account_joined`, `lister_document_approved`, `lister_document_returned`, `lister_document_expiring`, `lister_terms_reminder`.

Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_people_gaps.sql, tests/browser/people.spec.ts, src/features/people/words.test.ts

REQ-150.
