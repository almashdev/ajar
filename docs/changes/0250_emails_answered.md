# 0250_emails_answered: every email is answered like a form (REQ-142)

- Before: an email to hello, support, billing or privacy was only forwarded to a mailbox, and the site did not know that somebody waited.
- Now each email a person wrote becomes a new lead that names what is theirs, and is answered in the usual order: code, the website's AI, an agent, a person. Newsletters, automatic answers and pitches are set aside. The answer goes only to the address that wrote.
- A new lead or request waits one minute for an agent, not ten.
- A lister who does not answer a request: we step in after 4 hours, or after one when it is for tomorrow. It was 48 hours, or two.
- The website's AI reads the FAQ too.
- Needs kit 0.114.0. The emails arrive after the release, when the mail worker of this domain is switched on (almash, email-routing.yml with answer).
- Server setting: MAIL_IN_SECRET, written by the server's own job.
