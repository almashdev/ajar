# Owner steps for Ajar

> **Cards run on Airwallex (REQ-064, owner, Dec 2026; Helcim and Stripe were dropped).** One joint Almash Airwallex account: make a scoped API key (allow the server IP), set `AIRWALLEX_CLIENT_ID`, `AIRWALLEX_API_KEY` and `AIRWALLEX_WEBHOOK_SECRET` in the server env file (production defaults `PAYMENTS_PROVIDER` to `airwallex`; `AIRWALLEX_ENV=demo` uses the sandbox), add the webhook URL `https://ajar.rent/api/webhooks/airwallex` (events: payment_intent.*), and after the first deploy upload the Apple Pay domain file from the Airwallex dashboard. Until the keys exist cards are off and every pay page shows the Interac e-Transfer steps. The Helcim note below is kept only if Helcim is ever switched on again.

> **Owner rule 2026-11-24: cards run on Helcim only; nothing runs on Stripe.** Skip every Stripe step below. Instead: in the Helcim account, make an API token (General permissions) and copy the webhook verifier token; put `PAYMENTS_PROVIDER=helcim`, `HELCIM_API_TOKEN`, `HELCIM_VERIFIER_TOKEN` (and `HELCIM_TERMINAL_ID` if there are several) in the server env file and point Helcim's webhook at `/api/webhooks/helcim`. Until then cards are off and every pay page shows the Interac e-Transfer steps. Payouts are sent by e-Transfer from Admin To dos (no payout accounts).


Only the steps a person must click. Everything else is done in code with defaults. None of these needs a laptop left on; each takes a few minutes in a browser. The same list is in Admin, Setup, where each step can be marked done.

## Needed before the first deploy

1. **GitHub repository.** Create `almashdev/ajar` (private) and connect it to this project. Then push `main`. No other click: the CI workflow is in the repo.
2. **Deploy key and host.** GitHub, the repository, Settings, Secrets and variables, Actions: add the secret `DEPLOY_SSH_KEY` and the variables `DEPLOY_HOST` and `PUBLIC_HOST` (`ajar.rent`). The server's `almash` tool prints the key for the slug `ajar`.
3. **Server env file.** On the Almash server, the env file for `ajar` needs the values named in `.env.example` (database URL, session secret, tick secret, visitor salt, storage keys). The infra bootstrap writes all of them; confirm it ran for `ajar`.
4. **DNS.** Cloudflare, ajar.rent, DNS: point `ajar.rent` and `www` at the Almash server, proxied (orange cloud). Cloudflare is DNS and proxy only.
5. **Hub.** In the Almash hub, add the business `ajar` with the callback `https://ajar.rent/sso/callback`; the hub shows a key id and secret for each direction. They go into the server env file as `INTERNAL_KEY_ID`, `INTERNAL_KEY_SECRET`, `BIZ_TO_HUB_KEY_ID`, `BIZ_TO_HUB_KEY_SECRET`, with `HUB_INTERNAL_URL` and `HUB_PUBLIC_URL`.

## Needed before email goes out

6. **Amazon SES.** Verify the domain `ajar.rent` (three DNS records, shown by SES; add them in Cloudflare DNS) and ask for production access. Keys go in the server env file (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`). Until then email waits in the outbox; nothing is lost.
7. **Resend (fallback).** Add the domain `ajar.rent` in Resend and put `RESEND_API_KEY` in the server env file.

## Needed before public launch

8. **Turnstile.** Cloudflare, Turnstile, Add widget, hostname `ajar.rent`. Site key to `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the server env file (read when each page is drawn, not at build), secret to `TURNSTILE_SECRET`. Public forms refuse in production until the secret is set.
9. **Search Console.** Add the property `ajar.rent` (DNS verification in Cloudflare). Create a Google OAuth client (web application, redirect `https://ajar.rent/api/google/search-console/callback`) and put `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` in the server env file. Then Staff portal, Search Console, Connect. The site submits the sitemap and reads the figures once a day by itself.
10. **IndexNow key.** Any random 32 character string as `INDEXNOW_KEY` in the server env file. Until then changed pages are logged as "no key".
11. **Shared phone number.** Admin, Settings, Phone: paste the shared line number in E.164 form. Call and Text buttons appear on the site at once.
12. **Decisions with defaults in place** (change in Admin, Settings, or answer in `OPEN_QUESTIONS.md`): launch market GTA, CAD, eight categories; lister profile approval on; fees 10 percent each side (charged from the payments release).

13. **Address database.** Run the address load once on the server (`docs/runbooks/addresses.md`). Until then listers type the pickup address by hand.

## Apps (R1A)

14. **Apps, under Almash Corp (not any other brand's account).** In this order, each in a browser:
    1. **D-U-N-S number for Almash Corp**: request it free at Apple's D-U-N-S lookup (developer.apple.com/enroll/duns-lookup) with the legal name and address exactly as registered. Takes up to 5 business days.
    2. **Apple Developer Program** as the organisation Almash Corp (99 USD a year, the one cost here; the owner pays it, Claude never does), then App Store Connect, New App, bundle id `rent.ajar.app`, and an App Store Connect API key (App Manager): paste the key id, issuer id and `.p8` into GitHub secrets when Claude asks.
    3. **Google Play Console** as the organisation Almash Corp (25 USD once), Create app, package `rent.ajar.app`, and a service account JSON for uploads into GitHub secrets.
    4. **Expo account** (free) named for Almash, and say the user name: Claude links `apps/ajar-native` to it and makes the EAS project.
    5. **Firebase** project Ajar (free): download nothing; Claude makes the Android app and the service account by API once you sign in, and `FCM_SERVICE_ACCOUNT` goes in the server env file.
   The native app (`apps/ajar-native`, Expo) is the one that goes to the stores; `docs/apps/publish.md` has the store text and where each key goes. The older Capacitor shell (`apps/ajar`) is kept only until the first Expo build is approved.

## Branded mail (R48)

15. **DMARC to enforcement, then BIMI.** Once SES and Resend have sent for two weeks with no failures, Claude moves the DMARC record to `p=quarantine` and adds the BIMI record pointing at `https://ajar.rent/brand/ajar-bimi.svg` (made from the final Ajar logo, SVG Tiny PS). Nothing to click unless you want the logo in Gmail: that needs a paid mark certificate (VMC or CMC) and a registered trademark, which is your decision.
16. **Apple Business Connect.** Sign in at businessconnect.apple.com with the Almash Apple account, add the brand Ajar, and verify the domain `ajar.rent` (Claude adds the DNS record). Then Branded Mail shows the Ajar logo in Apple Mail.

## Defaults to confirm (R48, each a setting in Admin, Settings)

17. Deposit holds stay 30 days after the return on items with late charges; a debit or prepaid card holds twice the deposit; 3 days to answer a charge; 12 hours to answer an extension; $25 birthday credit; the social plan is written on the 20th. Change any of them there, or leave them.

## Later releases

- R2 payments: a Stripe account for Ajar with Connect enabled. Keys in the server env file (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, all read at run time); webhook to `https://ajar.rent/api/webhooks/stripe`. Until then the pay page says card payments are not on yet; refunds wait in the queue.
- R2 rental terms: have a lawyer read Admin, Rental terms (the text every renter signs). A change becomes a new version; signed rentals keep theirs.
- **Lawyer review, platform-only wording (R3):** have a lawyer read `/terms` sections 2, 6 and 8 and rental terms version 2 ("Who this rental is between"). They say Ajar is the marketplace, is not a party to rentals, does not own, manage, deliver or insure items, collects payments for listers, and limits its liability to the fees kept. Change the wording in code (terms) or Admin, Rental terms (a new version) if the lawyer asks.
- **Stores (R3):** Cloudflare DNS: add `*.ajar.rent` (A record to the Almash server) **without** the orange cloud (DNS only), and `stores.ajar.rent` the same way (the CNAME target listers use). On the server, the Caddy global block needs `on_demand_tls { ask http://ajar-web:3000/internal/tls-allowed }` once (shared with the other white-label sites). Then listers' stores get certificates by themselves.
- **Store emails (R3):** renters of a store get email with the store's name as the sender name; the address stays the site's own sending address. Nothing to set.
- **Lawyer review, stores (R3):** on a store, the rental terms and pages do not name Ajar or Almash (owner rule); they say the store's booking site provides the website and payments and is not a party. Ask the lawyer whether a store must still name the operator somewhere (for example in its privacy page).
- **Sponsored and plan prices (R3):** featured packages, bids, the own-domain price and the plan prices are defaults; confirm or change them in Staff, Sponsored listings and Plans, and Admin, Settings.
- R2 map: the search map uses OpenStreetMap's free map pictures, capped at 5,000 loads a day. When traffic grows, take a paid map picture service and paste its address in Admin, Settings, `map_tiles_url`.
- R2 texts: urgent texts go out through the hub's text gateway on the shared line; nothing to set here once the hub keys (step 5) are in.
