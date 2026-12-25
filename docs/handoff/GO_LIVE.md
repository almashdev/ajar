# Ajar go-live

> **Cards run on Airwallex (REQ-064, owner, Dec 2026; Helcim and Stripe were dropped).** One joint Almash Airwallex account: make a scoped API key (allow the server IP), set `AIRWALLEX_CLIENT_ID`, `AIRWALLEX_API_KEY` and `AIRWALLEX_WEBHOOK_SECRET` in the server env file (production defaults `PAYMENTS_PROVIDER` to `airwallex`; `AIRWALLEX_ENV=demo` uses the sandbox), add the webhook URL `https://ajar.rent/api/webhooks/airwallex` (events: payment_intent.*), and after the first deploy upload the Apple Pay domain file from the Airwallex dashboard. Until the keys exist cards are off and every pay page shows the Interac e-Transfer steps. The Helcim note below is kept only if Helcim is ever switched on again.

> **Owner rule 2026-11-24: cards run on Helcim only; nothing runs on Stripe.** Skip every Stripe step below. Instead: in the Helcim account, make an API token (General permissions) and copy the webhook verifier token; put `PAYMENTS_PROVIDER=helcim`, `HELCIM_API_TOKEN`, `HELCIM_VERIFIER_TOKEN` (and `HELCIM_TERMINAL_ID` if there are several) in the server env file and point Helcim's webhook at `/api/webhooks/helcim`. Until then cards are off and every pay page shows the Interac e-Transfer steps. Payouts are sent by e-Transfer from Admin To dos (no payout accounts).


What it takes to put ajar.rent live on the Almash server, in order. Only the clicks a person must make are owner steps; everything else Claude does by API once the sign-in exists. Checked 2026-11-20 on branch `almash-rebuild` (schema 0076). Nothing has been deployed and no DNS record was changed.

State today: releases R1 to R3 and the R48 port (`docs/releases`). No production key exists yet and the server env file has not been written, so every value below is missing today; the tables say what each one waits for.

## Where the checks run

The build machine is shared, so the production `next build`, the end-to-end suite (375 and 1440 with axe), the smoke and contract test and the SEO audit run in this repo's GitHub CI, not locally. The `check` job of `.github/workflows/ci.yml` runs `scripts/check-all.sh` (every step below, then the build and the end-to-end run on a fresh database) and types the Expo app. Run it with **Actions, ci, Run workflow** on `almash-rebuild`: the `deploy` job only runs from `main` or an `r*` tag, so this run builds and tests and deploys nothing. Merging to `main` and the first deploy wait for the owner clicks below.

Passed locally on `almash-rebuild` (2026-11-20):

| Check | Result |
|---|---|
| Text and copy check | Passed |
| Guides and academy check (`learn:check`) | Passed (deck refreshed for schema 0076) |
| Lint | 0 warnings |
| Types | Site passes; Expo app passes (navigation and link types fixed) |
| Migration guard | 76 files in order, none changed against `main` |
| Unit tests | 104 pass (mobile contract, identity, ledger client, native API client, lint guards) |
| Release notes | Every migration has a change record |
| Store app config | Passes |
| Email preview | 149 templates in the Ajar theme |
| Database suite | 1102 assertions, 0 failed |
| Ledger package suite | 42 pass (a test hook dated entries in UTC, so it failed after 7 pm Toronto; fixed, and the README now tells porters to date entries in the business time zone) |
| Generated types | No difference from the migrations |
| Security audit | `docs/security/audit-2026-11.md`, all 20 items, each with a test or a reason |

Left to CI: production build, end to end, smoke, contract test, SEO audit, `npm audit`. If any fails, the fix goes into this release before `main`.

Fixed during the go-live check: the bot-check widget read its site key at build time, and CI builds the image with no keys, so in production no public form would have shown the widget and every one would have been refused. It is read when the page is drawn now, and a lint test fails on any build-time read of a public value.

## Owner clicks, in order

| # | Area | Exactly what to click | Browser on | Unblocks |
|---|---|---|---|---|
| 1 | Domain and DNS | Sign in to Cloudflare when Claude asks. If `ajar.rent` is not a Cloudflare zone yet, replace the two nameservers at the registrar with the two Cloudflare shows. Claude then makes every record by API: `@` and `www` (proxied), `*.ajar.rent` and `stores.ajar.rent` (DNS only, for lister stores), SES DKIM, SPF, DMARC (`p=none` first), Search Console, SSL Full (strict) and the Turnstile widget | Yes | Everything below |
| 2 | Hub and hosting | In the Almash hub, approve your own Ajar Admin membership and set the Ajar break-glass password and its authenticator code. In GitHub, `almashdev/ajar`, Settings, Environments, `production`: confirm `DEPLOY_HOST` is the Almash server when Claude asks; Claude adds `PUBLIC_HOST` and `DEPLOY_SSH_KEY` | Yes | Staff sign-in, deploys |
| 3 | Payments | Sign in to the Ajar Stripe account. Developers, API keys, **Create restricted key** (write: Payment Intents, Setup Intents, Refunds, Customers, Checkout Sessions, Webhook Endpoints, Connect accounts, Transfers), paste it once; copy the publishable key the same way. Turn on Connect (Express) and finish the platform profile. Claude makes the webhook by API | Yes | Deposits, holds, charges, payouts, tips |
| 4 | Email | Sign in to AWS when Claude asks and press Submit on the SES production access form (Canada Central). Paste the API key of the Ajar Resend account, or create a free one | Yes | Every email |
| 5 | Google | Sign in to Google when Claude asks so it can make the OAuth client for Search Console | Yes | Search data, sitemap |
| 6 | After the first deploy | In Admin, Settings: approve the terms and privacy text once a lawyer has read them; fill in the legal name and mailing address (marketing email waits for it); paste the shared line number; confirm the R48 defaults (30-day hold on items with late charges, double hold on debit or prepaid cards, 3 days to answer a charge, 12 hours to answer an extension, $25 birthday credit, social plan on the 20th) | No (any browser) | Honest copy, marketing email, Call and Text buttons |
| 7 | Apps (separate track) | D-U-N-S for Almash Corp, Apple Developer Program and Google Play Console as Almash Corp, a free Expo account, a free Firebase project: `OWNER_STEPS.md` step 14 | Yes | Store apps and phone alerts |

The Apple fee (99 USD a year) and the Google fee (25 USD once) are the only costs; the owner pays them, Claude never does.

Then Claude, with no further click: writes `/opt/almash/env/ajar.env` from the list below, creates the database `ajar` and its roles, runs migrations 0001 to 0076, starts the slim Auth, REST and Storage set, registers `ajar` on the hub (role map, service keys, the shared line), installs the Caddy site and the minute timer from `infra/`, merges `almash-rebuild` into `main`, runs the CI `deploy` job, checks `/api/health` (schema 0076), points DNS at the server, submits the sitemap, pings IndexNow and posts the update.

## Server checks at deploy (Claude, no owner click)

From the security audit: Caddy 2.7.5 or later; `ajar.rent` takes traffic only from Cloudflare's address ranges; a request with both `Content-Length` and `Transfer-Encoding` is refused; `CF-Connecting-IP` arrives on every request.

## Environment variables of the production build

Server env file `/opt/almash/env/ajar.env` (names in `.env.example`). Nothing is a build input: the image is built once by the CI check job with no key, and every value is read when the container starts.

### Required

| Variable | What it is | Waits for |
|---|---|---|
| `APP_ENV` | `production` | Nothing |
| `APP_URL` | `https://ajar.rent` | Nothing |
| `DATABASE_URL` | The app role on the server's Postgres, database `ajar` | Claude: database created |
| `SESSION_SECRET`, `TICK_SECRET`, `VISITOR_SALT`, `INDEXNOW_KEY` | Random values | Claude: generated on the server |
| `STORAGE_DIR` or `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | Private file store (photos, evidence, dispute kits) | Claude: storage started |
| `HUB_INTERNAL_URL`, `HUB_PUBLIC_URL`, `HUB_ISSUER`, `SSO_AUDIENCE` (`ajar`) | The hub and staff sign-in | Hub live, step 2 |
| `INTERNAL_KEY_ID`, `INTERNAL_KEY_SECRET`, `BIZ_TO_HUB_KEY_ID`, `BIZ_TO_HUB_KEY_SECRET` | Keys each way with the hub | Step 2 |
| `TURNSTILE_SECRET`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Bot check on public forms; without both, forms take requests from our own pages only. The site key is read at run time | Step 1 |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` (`ca-central-1`), `SES_CONFIGURATION_SET` | Email | Step 4 |
| `SES_EVENTS_TOPIC_ARN` | The Amazon SNS topic that sends SES bounces and complaints to `/api/webhooks/ses` (shop invitations wait for it) | Claude, with step 4 |
| `PAYMENTS_PROVIDER` (`stripe`), `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Cards, holds, charges, payouts. The publishable key is read at run time | Step 3 |

### Optional (each feature hides its button or waits in its queue until set)

| Variable | Feature | Waits for |
|---|---|---|
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Search Console figures | Step 5 |
| `FCM_SERVICE_ACCOUNT`, `APP_APPLE_TEAM_ID`, `APP_ANDROID_CERT_SHA256` | Phone alerts, universal links and app links | Step 7 |
| `CAREERS_FEED_URL` | Careers roles (default the central feed) | Nothing |
| `INTERNAL_KEY_ID_NEXT`, `INTERNAL_KEY_SECRET_NEXT` | Only during a key rotation | Nothing |
| `BUILD_VERSION` | Set by the image build | Nothing |

Never set in production: `PAYMENTS_PROVIDER=fake`.

## Not in this build (so nobody is surprised on day one)

- Taking photos inside the native app (version 2; photos are taken on the site for now), merch kits for rewards, a live tracker feed (the field exists).
- The photo standard remakes every listing photo to one size and crop; no AI model is connected to it yet.
- BIMI (the Ajar logo in Gmail) waits for two weeks of clean sending and DMARC at enforcement; a mark certificate is the owner's decision (`OWNER_STEPS.md` step 15).
- Until the native app is in the stores, alerts go by email, in the portal and by urgent text on the shared line.

## Round 4 (2026-11-25)

No new owner step. Check-ins and the lister steps run from the rentals job once deployed; an Admin can change the check-in settings on Staff > Check-ins.
