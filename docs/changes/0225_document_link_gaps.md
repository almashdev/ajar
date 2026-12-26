# 0225 Documents to sign: gaps closed (REQ-112)

A second review of documents to sign found these gaps.

- **Emails.** The private link left the outbox only when the email was sent. Now it also goes when the email is stopped, and one day after it failed. In that day the site may send a failed email again by itself, so the link stays until then.
- **Deleted accounts.** A document waiting for the same person as a lead, or under an address that staff typed, stayed open. It is now withdrawn, and the name and email are cleared. This happens only for an address the person proved. What is signed stays.
- **Activity list.** Every desk reads it, and it linked every document. The page of the document already refused other desks. Now the line has its link only for the desk of the document, an Admin and an owner.
- **Scanned PDFs.** The list of documents may now run the PDF reader for scans, as the page of a document could already.

Test: `db/tests`, documents to sign, part "gaps closed". Undo: a new migration that drops the trigger `zz_sign_mail_empty` and puts the functions back.
