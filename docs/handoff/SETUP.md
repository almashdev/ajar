# Ajar setup

Everything outside the code. "Owner must click" lists only what needs the owner's own account, signature, payment, identity or password; everything else Claude does through APIs or, when no API exists, in the owner's browser (Claude says at once when the laptop or browser must be on). Each open step also shows in Admin > Today as an owner step (inventory row Owner-steps annotation) until done. Never paste a secret into chat, a commit or a doc: secrets go into the server env file (`almash secret set ajar NAME`) and the GitHub environment `production`.

Domain in this file: `ajar.rent` (see OPEN_QUESTIONS if not settled).

## Already done once for all Almash businesses (check, do not redo)

These belong to the hub phases (spec section 13). Claude checks each and only asks if one is missing.

- GitHub organisation `almashdev` with the Claude GitHub app approved; repository `almashdev/ajar` exists (the existing brand repo, moved or created there).
- The Almash server is up, `ajar` is in `infra/businesses.conf`, Cloudflare API token stored, backup keys saved.
- AWS account with SES production access; the hub's Quo API key; the uptime monitor.

## Owner must click

| # | Step | When | Exact thing to click or type |
|---|---|---|---|
| 1 | Domain on Cloudflare | Before R1 deploy | If `ajar.rent` is not yet on Cloudflare: at the registrar, change the nameservers to the two Cloudflare names Claude gives (registrar login is the owner's). Nothing to do if it is already on Cloudflare. |
| 2 | Search Console owner | R1 deploy day | Sign in to Google once in the browser Claude opens; Claude adds the Domain property `ajar.rent` (verified by a DNS TXT record Claude creates) and then the owner clicks Allow on the Admin > SEO "Connect Search Console" screen. Bing Webmaster Tools: click "Import from Google Search Console". |
| 3 | Resend fallback | R1 | If the brand has no Resend account: sign up (owner email, terms). Claude adds the domain, DNS records and the API key. |
| 4 | Stripe account | Before R2 | Create the Ajar Stripe account (legal entity, bank account, owner ID check, terms). Then sign in once in the browser Claude opens so Claude can create the restricted key and the webhook. |
| 5 | Stripe Connect platform profile | Before R2 | In the Stripe dashboard, answer the Connect platform questions (what listers are paid for, who handles disputes) and accept the Connect terms. Claude fills every field it can before the owner reviews. |
| 6 | Google Business Profile | Optional | Skip by default: an online marketplace with no storefront. |
| 7 | ID reading key (R3) | R3 | If the vision adapter needs a Google AI key: accept the terms once in the browser; Claude creates the key. |
| 8 | Social logins (R4) | R4 | Sign in to the Ajar social accounts once so Claude can connect the scheduler. |
| 9 | App stores (once for Almash) | Before R1A | Skip any step already done for another Almash brand. D-U-N-S number for Almash Corp (developer.apple.com/enroll/duns-lookup, free, up to 5 business days); Apple Developer Program as an Organization (US$99 a year, ID check, company Apple Account with two-step sign-in); Google Play Console as an Organization (US$25 once, identity check). Then create an App Store Connect API key (App Manager) and a Play service account with release rights and paste both where Claude asks. |
| 10 | Push and store review | R1A | Sign in to Google once so Claude creates the Ajar Firebase project; upload the Apple push key (APNs .p8) when Claude shows the screen; click Submit for review in App Store Connect and Play Console once Claude has uploaded builds, listing copy and screenshots. |

## Claude does

| Step | How |
|---|---|
| Database and app slot | `almash db create ajar`; env file from `.env.example`; `HUB_*`, `SSO_AUDIENCE=ajar`, `SESSION_SECRET` set; internal API key pair made with `almash secret new` and registered at the hub. |
| DNS records | Through the Cloudflare API: proxied A records for `@` and `www` to the server, `api.ajar.rent` for the slim Supabase set, SSL Full (strict), visitor location headers on, one rate limit rule on sign-in paths. |
| Turnstile | Widget for `ajar.rent` through the Cloudflare API; keys into the env file. |
| SES | Domain identity `ajar.rent` with DKIM and custom MAIL FROM `mail.ajar.rent` (records by Cloudflare API), configuration set `ajar`, IAM user allowed to send only from `ajar.rent`, SNS topic for bounces and complaints to `https://ajar.rent/api/webhooks/ses`, daily cap setting. |
| Email aliases | Cloudflare Email Routing for the desks (hello@, bookings@ or projects@, billing@, privacy@) forwarding to the owner's inbox set in settings (never written in the repo). |
| Shared phone line | Register this business at the hub (`app.brand` row, its scripts tab), confirm `customers/lookup?phone=` is reachable from the hub, add `HUB_COMMS` signing keys. No Quo key lives here. |
| Analytics | First-party beacon only (no Google Analytics, no pixels by default). Cloudflare Web Analytics may be switched on in the dashboard by API for edge totals. |
| Search | Sitemap submitted, IndexNow key file at `/<key>.txt`, URL Inspection of key pages after deploy. |
| Stripe | Restricted key (only the permissions the code uses), webhook endpoint `https://ajar.rent/api/webhooks/stripe` with its signing secret, test mode first, Stripe Tax off (taxes are computed in the database). Connect Express settings: branding, payout schedule after the return window (setting), Connect webhook endpoint for account and payout events. |
| Google OAuth client | One Google Cloud OAuth client for Search Console (and Google sign-in from its release), redirect URIs `https://ajar.rent/api/google/search-console/callback` and `https://api.ajar.rent/auth/v1/callback`. If Google requires the owner's account to accept terms, that is one click in the browser. |
| CI | `.github/workflows/ci.yml` from the kit; GitHub environment `production` with the deploy secrets. |
| Google Business Profile | Not set up by default. |
| Meta app (R3) | Messenger and Instagram webhooks for the Ajar pages. |
| Workers AI token (R3) | Cloudflare API token scoped to Workers AI for the LLM adapter, inside the free allowance. |
| Apps (R1A) | `apps/ajar` from the CarmaCars shell; icons and splash from the brand kit; `apple-app-site-association` and `assetlinks.json` served; Firebase project and FCM key on the server; signing keys and store API keys in GitHub secrets; `apps.yml` uploads to TestFlight and the Play internal track; listing text and screenshots filled by API. |
