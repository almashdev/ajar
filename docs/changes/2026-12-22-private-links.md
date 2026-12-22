# Private link keys are not stored (REQ-112)

A private link (pay, sign, review, order and the like) opens a person's page by itself, so its key is as good as a password. Lens
page copies kept every link's address, and live visitors, chat, forms and error logs kept the full address of the page. Kit 0.46.1
stores `private` in place of the key: every route here that takes a page address reads it with the kit's `pageField` or
`cleanBeacon`, and Lens drops link addresses from page copies. `page-field.test.ts` fails when a new route skips it.
Rows stored before this are unchanged.
