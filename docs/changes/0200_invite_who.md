# Who a shop invitation may go to (REQ-105)

The check of the shop invitations against Canada's anti-spam law (CASL), the privacy law (PIPEDA) and Quebec's language law. Nothing is sent: `sourced_claim_email_on` stays off until an Admin turns it on.

An invitation goes only to an address that passes every line. What was there before: the shop's own page shows the address, no note against commercial email, not claimed, removed, bounced or unsubscribed, one invitation for one address, our mailing address and a contact in the email, a removal link that never expires, a small number a day, and a stop at the first complaint. New in 0200 (`app.invite_block`):

- The shop wrote the address there itself: a page where visitors write proves nothing.
- The address is at the shop's own website, and it is a shared mailbox (info@, rentals@, the shop's own name). An address that may be one person's is held: the privacy law forbids collecting people's addresses with a program.
- The page was read in the last 60 days.
- Not in Quebec, until there is an invitation in French.
- The proof is kept with each invitation (`source_claim_mail.proof`): the page, the address, the day it was read.

The email no longer says that an account is ready. It says that Ajar listed the shop itself, that the shop has not joined or agreed to anything, that it can claim its page for free, and how to be removed.

The start is 10 a day (`invite_daily_cap`), and it stays there until an Admin raises it.

This is a check of the published law and guidance, not a lawyer's opinion.
