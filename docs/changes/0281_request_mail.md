# A renter's request reaches the business (almash REQ-157)

A business that had not joined was never written to about a request, so a real request became a To do that nobody could finish.

- It now gets one email about that request: the item and the days, never who asked. It claims its free page and says yes or no
  on its leads page. After a yes, our team finishes the booking with the renter.
- Who may be written to is the invitation rule: a shared mailbox at the business's own website, read in the last 60 days, not
  Quebec, never one that said no. An address invited before still hears about a real request. Anyone else stays a To do.
- Its own switch, **request_mail_on** (on), with 5 a day for one business and 50 a day for the whole site. The bulk
  invitations stay off. Nothing goes while the mailing address is empty.
- A second request keeps the first email's link working.
- Amazon's bounce and complaint reports are not connected, so a bad address is not seen here.

Test: `db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzz_request_mail.sql`, `emails/check.mjs`
