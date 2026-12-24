# 0142: requests passed on until someone says yes, the leads page, invitations ready to start (REQ-031)

- **Pass on, turned on here (`chase_on`).** A request with no answer after `chase_wait_minutes` goes to the next nearest similar item of a member or a claimed shop, up to `chase_max_hops` times. Only the hours from `chase_from_hour` to `chase_to_hour` (Toronto) count. A question or an offer pauses it, a no moves it on at once.
- **Shops that have not claimed get nothing**: no email, text, push or account update, and they are never an automatic step. A request that starts at one goes to Support as a To do to phone it, and to the nearest member at once: two tries at the same time give the renter the soonest answer. Staff write down what the shop said (`lead_call`).
- **First yes wins** (`app.chain_close`, a trigger on `app.rent_request`, one lock a chain). The other asks become `taken`, their open rent requests are cancelled with the reason, and their listers are told once.
- **The renter** sees each step, is emailed each time, can stop it or cancel everywhere, and is asked before an item with a higher day price than the first is tried (`app.ask_chain`).
- **Leads page**: rent requests and shop requests in one list, what they could earn, one-tap yes and no, another price or other days, usual answer time, items to finish (`lead_item_start` makes the draft). A claimed shop is alerted by email, phone push and text.
- **Invitations**: ready only with the public page the address stands on (`found_url`) and that page read without a note against commercial email (`no_solicit = false`). `app.source_mail_fact(business, email, url, no_solicit)` writes both; an import that reads the shop's page calls it. The unsubscribe link has its own key that never expires. `invite_daily_cap` a day. Nothing is sent while `sourced_claim_email_on` is off (it is) or `invite_mail_address` is empty (it is).
- Boats in the Greater Toronto Area can be asked for in a wanted request again.

Tests: `db/tests/99_zz_sourcing_chase.sql`, `src/features/leads/leads.test.ts`, `tests/browser/flow.spec.ts`. Rollback: set `chase_on` to false; every step already sent stays answerable.

## Together with 0140 (what each shop rents)
0142 replaces functions that 0140 also changes, so its last block puts 0140's parts back when 0140 is in: kinds only (`ref is null`) in the chain, the counts and the leads page, `stock` on the claim page, and `no_solicit`, `site_email_url` and `site_state` in the invitation rule. Checked with 0140 applied before it: both database suites pass together.
