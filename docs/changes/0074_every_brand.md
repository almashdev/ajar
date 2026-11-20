# 0074_every_brand: the every-business port list

Migration `db/migrations/0074_every_brand.sql`, DB test `db/tests/99_r48_every_brand.sql` (55 checks), design lint `tests/lint/design-rules.test.mjs`. Owner port list (2026-11-20). Written here: no source row covers it.

| Item on the list | What Ajar has now |
| --- | --- |
| 1 Speed | Route-level `loading.tsx` skeletons shaped like the page (site, rent, search, listing, account, staff, admin), `src/features/site/Skeleton.tsx`, the brand loader (the door opening). Cached public reads were already in place. |
| 2 Motion | Motion tokens (`--t-1` 120ms, `--t-2` 200ms, `--t-3` 240ms, `--ease`), press squash and busy state on every button (`aria-busy`), a success flash, card lift, staggered entrances, the hero mark drawing itself, drive-off hover on vehicle cards only, reduced motion and the pause control respected. |
| 3 Tips | Already built (0070): all of a tip goes to the lister. Ajar has no staff who deliver a service, so there is no staff split. |
| 4 Comms fallbacks | Every text has its email. A text that fails for good puts a notice on the account; a text older than a day is dropped and can no longer be sent late (a bug in the claim query, fixed); a phone that refuses alerts three times is removed and the member (or staff member) is told alerts stopped. |
| 5 Notification preferences | `notify_type`, `notify_pref`, `notify_setting`: each type by email, phone alert and text; quiet hours; at once, daily or weekly (`account_digest`). Locked on: security, terms and agreements, charges, fees and receipts, booking confirmations. A code no rule knows is locked on. Page `/account/notifications`. Staff keep their own choices on Alerts (kit). |
| 6 Hiring and onboarding | Not here: hiring, agreements, the academy gate and suspensions for staff live in the Almash hub (repo rule). |
| 7 Terms notice | `terms_notice`, `terms_ack`: a pop-up with one button for members and staff, logged in the audit log; Admin, Terms notices publishes and sees the count. |
| 8 Data checks | `api_data_checks`: one name only, no phone, ID expired (blocking) or expiring, ID check not done, a pickup address with no postal code or outside Canada (a US ZIP blocks), lister details incomplete (blocking), no payout account. Shown above every account page with the link that fixes it. |
| 9 Evidence | 0073. |
| 10 Rewards | The birthday credit ($25 to the wallet, once a year, booked to goodwill in the ledger). Renter points were already built. No in-person staff, so no staff rewards. Merch kits: not built. |
| 11 Social calendar | `social_post`: next month's plan per channel is written on the 20th; Marketing approve, edit (an edit needs approval again) and mark as posted. A database trigger refuses "posted" without approval. Page `/staff/social`. Posting itself is by hand: no channel is connected. |
| 12 SEO and leads | `lead.origin` (campaign tags, click ids, landing page) and the lead's source named from them; possible duplicates on the Leads page with a merge that keeps notes and both origins. llms.txt and IndexNow were already in place. |
| 13 Branded mail | `public/brand/ajar-bimi.svg` (SVG Tiny PS, held by a test). DNS records and Apple Business Connect are owner steps in GO_LIVE. |
| 14 Guides gate | `npm run learn:check` (already in the check). |
| Design rules | 100dvh, hover only inside `(hover: hover)`, alpha borders, inputs at 16px, number fields with `inputMode`, no linear or long UI motion: all held by the lint. |
