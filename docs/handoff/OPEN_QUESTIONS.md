# Ajar open questions

Only decisions that block building. Each has a default; work proceeds on the default until the owner answers. Answers go into settings, never into code constants.

| # | Question | Blocks | Default if no answer |
|---|---|---|---|
| 1 | Launch market, currency and categories? | R1 | Greater Toronto Area, CAD, eight starting categories: tools, cameras and electronics, party and events, outdoor and camping, sports, music gear, home and garden, baby and kids. Categories are a settings table. |
| 2 | Fees? | R2 | Renter service fee 10 percent and lister commission 10 percent of the rental subtotal, both settings; deposit hold per category (setting, default 0 for categories under a value threshold). |
| 3 | How are listers paid? | R2 | Stripe Connect Express, payout after the return window closes (setting, default 48 hours) with no open claim. Fallback if Connect is refused: payouts recorded by Finance as manual e-Transfers. |
| 4 | When is ID verification required? | R3 | Listers before their first payout; renters before their first rental in a category with a deposit hold, or when the risk panel flags them. In-house ID photo read plus staff review (ported from CarmaCars), no outside verification vendor. |
| 5 | Arabic at launch or later? | R1 copy, R4 build | English at launch; Arabic and English with right-to-left layout in R4. R1 already stores every public string in a translatable table so R4 adds no rework. |
| 6 | Which developer account publishes the Ajar apps? | R1A | Almash Corp's Apple Developer Program (organization) and Google Play Console accounts, shared by the Almash brands; the App Store shows Almash Corp's legal name as the seller. A separate account only if the owner wants Ajar under its own company. |

> Owner decision (2026-11-12): Ajar's domain is **ajar.rent** (on the Almash Cloudflare account, registered to Oct 2027).
