# Ajar knowledge base

Read this first in every new session. Updated at the end of each release.

## State

- R1 built and checked locally on 2026-11-13 (schema marker 0014, kit 0.1.1). Not deployed: GitHub and the server are not connected yet. Release notes: `docs/releases/r1.md`. Owner steps: `docs/handoff/OWNER_STEPS.md`.
- R1A (apps) and R2 (bookable, paid rentals) built and checked locally on 2026-11-15 (schema marker 0031, kit 0.1.7). Release notes: `docs/releases/r1a.md`, `docs/releases/r2.md` (with the defaults to confirm and what moved to R3 and R4).
- R3 parity (14 parts) and the R48 port built and checked locally by 2026-11-20 (schema marker 0076): ledger package `packages/ledger` (the one other brands port), charges by category with evidence and the dispute kit, the every-brand list, mobile API `/api/m/v1`, the Expo app `apps/ajar-native`, the security audit (`docs/security/audit-2026-11.md`). Release note `docs/releases/r48.md`.
- Go-live: `docs/handoff/GO_LIVE.md`. The production build and end to end run in GitHub CI (the shared build machine does not run them). Not deployed.
- Next: run CI on `almash-rebuild`, then the owner clicks in GO_LIVE, then the deploy; after that the next release in `docs/handoff/BUILD_PLAN.md`. Kit findings: `docs/handoff/SHARED_TODO_AJAR.md`.
- No earlier Ajar site or data existed (the repository held only a one-line README), so migrations start at `0001_platform` and there is nothing to cut over and no URL to redirect.

## Hosting (owner rule 2026-11-13)

Next.js standalone in the `ajar` container on the Almash server behind Caddy. No Vercel, no Cloudflare Workers. Details: `docs/hosting/README.md`.

## Map

| Area | Where |
|---|---|
| Public pages | `src/app/(site)`: `/`, `/rent`, `/rent/[category]` (with category filters), `/rent/[category]/[place]`, `/in/[place]`, `/listing/[slug]`, `/shop/[handle]`, `/search` (map), `/blog`, `/blog/[slug]`, `/pages/[slug]`, `/guide`, `/about`, `/how-it-works`, `/faq`, `/contact`, `/list-your-items`, `/trust-and-safety`, `/careers`, `/terms`, `/privacy`, `/pay/[token]` (sign and pay) |
| Account | `/sign-in`, `/create-account`, `/reset-password`, `/update-password`, `/verify-email`, `/become-a-lister`, `/account`, `/account/profile`, `/account/listings/new`, `/account/listings/[id]` (details, files), `/account/requests/[id]` (+ `calendar.ics`), `/account/updates`, `/account/shop`, `/account/calendar`, `/account/payouts`, `/account/history`, `/account/documents/[id]`, `/answer/[token]`, `/unsubscribe` |
| Staff portal (all roles) | `src/app/staff`: today, requests (search, CSV), availability, book (Book it now, drafts, holds), approvals, money, listings, listers, leads, alerts, accounts (act as a member, Admin), visitors, activity, scripts, guide, academy |
| Admin | `src/app/admin`: setup, settings, lister-fields, categories, attributes, content, rental-terms, game, health, team, audit, academy, deck |
| Routes | `/api/health`, `/healthz`, `/api/tick`, `/api/track`, `/api/game`, `/api/upload`, `/api/auth/link`, `/api/unsubscribe`, `/media/[...key]`, `/sso/start`, `/sso/callback`, `/sso/logout`, `/internal/v1/*`, `/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/og`, `/indexnow-key.txt` |
| Database entry points | `app.api(name, params)` for the server (`src/lib/db/repo.ts` `api`), `app.door(...)` for staff (`door`). Both are allow-lists; adding a name is a migration and a test (`db/tests/02_security.sql` pins the count). |
| Rules | In SQL: `app.listing_submit`, `app.listing_publish`, `app.lister_apply`, `app.lister_decide`, `app.rent_request_*`, `app.game_draw`, `app.game_claim`, `app.lead_create`, `app.unsubscribe` |
| Emails | `src/emails` (brand, layout, templates), `emails/catalogue.json`, `emails/check.mjs` |
| Notices | `src/server/mail.ts` `sendEmail` goes through `app.api_notify`: the email, an account update, a text on the shared line for the codes in `texts_urgent_codes` |
| Signatures | kit esign via `src/integrations/esign`; the rental terms are agreement kind `rental_terms`; signed copies under `documents/signed/` |
| Acting as a member | `src/server/account.ts` (act-as cookie checked against the Admin's staff session), `setActAsResolver` in `src/lib/db/repo.ts` adds `_act_as`; the database guard `app.act_as_guard` audits and refuses money calls |
| Agents (REQ-050) | One for each staff role: `docs/agents` (rules, briefs, tools), `app.agent_*` tables, what waits in `app._agent_work`, Ajar's own tools in `app._agent_own_run` (0149), Ajar's rules for every call in `app._agent_before` and `app._agent_after`, and whose record is whose in `app._agent_people` (0151), `POST /api/agent`, the Agents page. A change to `docs/agents` needs a migration with the output of `node node_modules/@almash/kit/bin/agents-sql.mjs` |
| Tick jobs | `src/server/jobs/tick.ts`: upkeep, outbox, IndexNow, push, rentals, money, signals, Search Console, health, refunds, texts, signed copies, R2 upkeep (disputes, holds, content, digest) |
| Kit | Vendored at `packages/kit` (commit in `packages/kit/VENDORED_FROM`), imported by path alias `@almash/kit/*`. Never edited here. |

## Tables (schema `app`, no old prefix)

Platform: `schema_marker`, `staff`, `revoked_sessions`, `sso_jti`, `local_admin`, `audit_log`, `notification_outbox`, `email_suppression`, `rate_limit_hits`, `live_topic`, `visitor_signal`, `lead`, `lead_note`, `alert`, `alert_prefs`, `alert_rule`, `todo`, `agent_setting`, `agent_role`, `agent_tool`, `agent_item`, `agent_call`, `activity`, `brand`, `call_script`, `phone_thread`, `phone_call`, `phone_message`, `phone_note`, `contact_consent`, `gsc_*`, `idempotency`.
Ajar: `setting`, `category`, `place`, `copy`, `owner_step`, `account`, `account_session`, `account_token`, `lister_field`, `listing`, `listing_photo`, `indexnow_queue`, `rent_request`, `rent_request_message`, `game_prize`, `game_play`, `promo_code`; R2: offers, blocks, closed days, reviews, payments and payouts (kit), `agreement_version`, `sign_request`, `signature`, `document`, `pdf_job`, `staff_draft`, `refund_ask`, `account_update`, `text_outbox`, `shop`, `listing_attachment`, `category_attribute`, `listing_attribute`, `map_load`, `act_as`, `content`, `nav_link`. Views: `v_request_for_lister`, `v_request_for_renter`.

## Roles

Staff (from the hub): admin, support, trust_safety, finance, marketing. Hub role map: admin to admin, service to support, field to trust_safety, finance to finance, sales to marketing. Customers: one account, lister and renter.

## Integrations and env

Names only, in `.env.example`; what each is for is in `docs/setup.md`. Hub (SSO, careers feed), SES and Resend (email), Turnstile, IndexNow, storage.

## R1 rows

Every R1 feature in `docs/handoff/BUILD_PLAN.md` is "new" (no earlier site). What is built, and the R1 rows left for a later pass, are listed in `docs/releases/r1.md` under "What shipped" and "Not in R1".

## Defaults in use

OPEN_QUESTIONS 1 to 6 defaults, as settings. Lister profile approval on; verified email required; listing approval off (per category switch available); request answer window 48 hours; prize game on (after 3 pages or 45 seconds or exit intent, twice a day at most). R2 defaults to confirm are listed in `docs/releases/r2.md`.

## Open owner steps

See `docs/handoff/OWNER_STEPS.md` (also in Admin, Setup).
