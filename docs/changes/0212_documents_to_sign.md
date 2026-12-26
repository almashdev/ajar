# 0212 Documents to sign: any PDF, one or more people, one signed copy (almash REQ-112)

From the reference platform (REQ-1339) through kit 0.89.0 (`sign-docs`). The rental agreements stay as they are.

- **Staff > Documents to sign**: upload a PDF, check the places to fill in, name 1 to 10 people, send. Each person gets a private link by email, reads, fills in and signs, typed or drawn, on a phone or a computer. When everyone has signed, each person and the sender get the PDF with its certificate.
- Who sees what: Support and Trust and Safety share a desk, Finance and Marketing have their own, an Admin sees all. Members are offered to Support, Trust and Safety, Finance and Admin; rental businesses that did not opt out to Support, Marketing and Admin.
- What was sent never changes. A signature is append only, with the time of the database. A signed document is never withdrawn or replaced: a new one for a longer period stands beside it. A withdrawal after one signature needs a reason, and those who signed are told.
- The link is only in the email. It is not in the updates on the account page, and the outbox forgets it once the email is on its way (`app.api_outbox_result`). `sendEmail` answers false for an address that is blocked, so staff see it at once.
- A deleted account: what nobody signed is withdrawn and its PDFs go; what somebody else signed waits for the desk with a to do; what is signed stays. A member's data export names their documents.
- Settings: `sign_link_days` (14), `sign_daily_emails` (60 for each staff member; an Admin has no limit).
- Emails: `document_to_sign`, `document_reminder`, `document_signed`, `document_withdrawn`, `staff_document_signed`. Jobs: `sign_copies` every minute, `sign_files` every hour, `sign_check` once a day.
- The phone app has the list and the page of each document; the upload and the places are on the website. A signer's link opens in the browser.
- Needs the file storage and the mail service that the site has already. pdf.js is served from the site itself (`public/vendor/pdfjs`, made by the build).
- Tests: `db/tests/99_zzzzzzzzzzzzzzzzzzzz_documents_to_sign.sql`, `tests/browser/documents.spec.ts`, `tests/e2e/run.mjs`; the rules and the PDFs in the kit.
- Rollback: put the previous site version back; it does not use these tables. Signed documents stay in the database and the storage.
