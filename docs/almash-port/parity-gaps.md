# Parity gaps against CarmaCars (REQ-068)

One row per divergence found by walking each CarmaCars flow next to the Ajar flow. Status: done, open (to build), kit (waits for the kit tag from the parity-kit thread), n/a (with the reason).

| CarmaCars behaviour | Ajar behaviour | Fix | Status |
|---|---|---|---|
| Unanswered desk | none (matrix counted 2 files) | `/staff/unanswered`, migration 0090 | done |
| Messages inbox | messages only inside each request page | `/staff/inbox`, migration 0090 | done |
| Live desk (today's pickups, returns, late) | none | `/staff/live`, migration 0090 | done |
| To do desk page | to dos only on Today | `/staff/tasks` (existing `todos` read, grouped by role) | done |
| Deposit reviews desk | deposit state only on each request | `/staff/deposits` (list; release stays on the request page, money out) | done |
| Cancellation policy page | sentence inside the FAQ | `/cancellation-policy`, reads the cancel settings | done |
| Link expired page | each token page explains its own failure | `/link-expired` for links that land nowhere else | done |
| Incidents / check-in desk | `/staff/claims` and `/staff/checkins` exist | the matrix counted by name only | n/a (exist) |
| How it works page | exists | none | n/a (exists) |
| Guides index | `/guide` and `/guide/[slug]` | none | n/a (exists) |
| Referral partners (matrix count 0) | promo codes only | refer-a-friend credit built in 0136, off until the owner sets `referral_on`; a partner desk needs the owner's terms | done, partner desk open |
| Review a rental page (`/review`) | review form on the request page | `/review/[id]` (noindex), the review email links to it | done |
| On-site search, AI live chat, visitor map, gift cards, wallet card, what's new, sounds | search, live chat, visitor map, wallet, what's new and gift cards (0135) exist; sounds do not | kit module for sounds | done, sounds kit |
| Two-step page | staff sign in at the hub | none | n/a (no passwords here) |
| Hiring desk | careers synced from the hub | none | n/a (central by rule) |
