# 0218 Shop invitations: 25 to 200 a day (REQ-105)

- **Pace:** 25 on the first day, then 50, 100 and 200 (`app.invite_step`; settings `invite_warm_start`, `invite_daily_cap`). A day counts only when invitations really went out on it. The setting `invite_warm_days` is gone.
- **Hours:** from 9 am to 5 pm Toronto time (new settings `invite_from_hour`, `invite_to_hour`), five in each run of ten minutes.
- **Same day or not at all:** an invitation that did not leave on the day it was released (a pause, a fault with the email service) is held again. The next day's number never leaves on top of it.
- **Stop:** more than 3 in 100 came back, and at least 3, of the last 100 or of all since an Admin turned it on; or complaints pass 1 in 1,000 of all that were sent. Until 1,000 are sent the first complaint stops it, as before.
- **Turns (kit 0.97.0):** only a shop that Boook lists too waits for its turn, and none within 30 days of an email from Boook. `app.invite_domains()` gives the server job (`almash job ajar invites-compare`, each morning) the hashes of our domains. Before the first comparison every shop takes turns. A shop added since the last one waits for the next.
- Who may be invited (0200) and the switch (off) do not change.
