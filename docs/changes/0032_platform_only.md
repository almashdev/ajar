# 0032_platform_only: Ajar is the marketplace; owners rent their own items

Migration `db/migrations/0032_platform_only.sql`, DB test `db/tests/97_fees_platform.sql`. New build (owner rule, 2026-11-15): wording only.

| Part | What changed |
| --- | --- |
| Rental terms | Version 2: a first section says the rental is between the renter and the lister, Ajar is not a party and does not own, store, inspect, deliver or insure the item; damage claims are the lister's, reviewed by Ajar's team. Signed rentals keep version 1 |
| Call helper | How renting works and a rent request no longer say the team confirms rentals |
| App alert | An accepted request says "Sign and pay to book it" |
| FAQ | "Who am I renting from?" |
| Pages (code) | Terms of use rewritten with section 2 "Ajar is the marketplace; owners rent their own items" (flagged for a lawyer in OWNER_STEPS); trust and safety, about, how it works, home, city and category pages, llms.txt, the listing form, the accept message and the deposit-declined email no longer say the team confirms or arranges rentals |
