# Owner steps for Ajar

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

8. **Turnstile.** Cloudflare, Turnstile, Add widget, hostname `ajar.rent`. Site key to `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (build variable), secret to `TURNSTILE_SECRET`. Public forms refuse in production until the secret is set.
9. **Search Console.** Add the property `ajar.rent` (DNS verification in Cloudflare). Create a Google OAuth client (web application, redirect `https://ajar.rent/api/google/search-console/callback`) and put `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` in the server env file. Then Staff portal, Search Console, Connect. The site submits the sitemap and reads the figures once a day by itself.
10. **IndexNow key.** Any random 32 character string as `INDEXNOW_KEY` in the server env file. Until then changed pages are logged as "no key".
11. **Shared phone number.** Admin, Settings, Phone: paste the shared line number in E.164 form. Call and Text buttons appear on the site at once.
12. **Decisions with defaults in place** (change in Admin, Settings, or answer in `OPEN_QUESTIONS.md`): launch market GTA, CAD, eight categories; lister profile approval on; fees 10 percent each side (charged from the payments release).

13. **Address database.** Run the address load once on the server (`docs/runbooks/addresses.md`). Until then listers type the pickup address by hand.

## Apps (R1A)

14. **Apple Developer Program, Google Play Console and Firebase** for the iOS and Android apps: the exact steps and where each key goes are in `docs/apps/publish.md`. The app code, icons, store text and build workflow are ready.

## Later releases

- R2 payments: a Stripe account for Ajar with Connect enabled. Keys in the server env file (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` as a build variable); webhook to `https://ajar.rent/api/webhooks/stripe`. Until then the pay page says card payments are not on yet; refunds wait in the queue.
- R2 rental terms: have a lawyer read Admin, Rental terms (the text every renter signs). A change becomes a new version; signed rentals keep theirs.
- R2 map: the search map uses OpenStreetMap's free map pictures, capped at 5,000 loads a day. When traffic grows, take a paid map picture service and paste its address in Admin, Settings, `map_tiles_url`.
- R2 texts: urgent texts go out through the hub's text gateway on the shared line; nothing to set here once the hub keys (step 5) are in.
