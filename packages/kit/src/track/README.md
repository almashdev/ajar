# @almash/kit/track
Visitor signals and leads. `emit.ts` is for client components only (touches `window`). `signals.ts` scores intent per visitor and per brand (`intentScoreByBrand`) and decides the hot alert. `leads.ts` cleans form input (`cleanLead` with `brand`), dedupes, finds unassigned leads, round-robins, and checks consent per business.
Wire up: sql/signals.sql.tmpl (and telephony.sql.tmpl for brands), `/api/track` and `/api/lead` routes using the salted daily visitor key from `security/rate.ts`, the minute tick job for unassigned and hot alerts.
