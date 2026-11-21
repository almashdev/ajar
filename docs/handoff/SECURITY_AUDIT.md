# Ajar security audit (R48)

Checked 2026-11-20 on branch `almash-rebuild` (schema 0075) against `docs/almash-port/security-checklist-reel.md`. Scope: the site, the hub contract, the mobile API (`/api/m/v1`), the native app (`apps/ajar-native`), the ledger package and the database. Each item has a test, or the reason it does not apply. Tests: `tests/lint/security.test.mjs` (lint), `db/tests/99_r48_security.sql` (DB), `src/lib/identity.test.ts` and `src/features/mobile/contract.test.ts` (unit).

## Fixed in this audit

| Item | What was wrong | Fix and test |
|---|---|---|
| 11 Spoofed IP header | Rate limits and the payment record read `X-Forwarded-For` when `CF-Connecting-IP` was missing, so a caller reaching the server around Cloudflare could pick their own rate-limit bucket | `src/lib/identity.ts` `clientIp`: `CF-Connecting-IP` only, and only a real address, else one shared "unknown" bucket. Lint fails on any read of `X-Forwarded-For`; unit test |
| 20 Unicode account takeover | Emails were lower-cased but not NFKC-normalised, so a full-width or compatibility form of an address was a different account | `foldIdentity` (NFKC, lower case) at sign-up, sign-in, sign-in links, resets, the prize claim and the app sign-in. A new account's address must be ASCII after folding, so a look-alike letter from another script cannot register a twin. Unit tests |
| 13 Weak randomness | Printed item label codes (`app.units_sync`) used Postgres `random()` | Migration 0075: bytes of `gen_random_uuid()` (a crypto source), evenly spread. DB test: no function builds a code from `random()` |

## Every item

| # | Item | Status | How it is held |
|---|---|---|---|
| 1 | HTTP/2 Rapid Reset | Server side | Cloudflare terminates HTTP/2 from the internet; the origin is Caddy 2.7.5 or later (patched Go) and Node 22. Server check in GO_LIVE: Caddy version at deploy |
| 2 | Long identifiers and bcrypt truncation | Holds | Passwords use scrypt (no 72-byte cut) and are capped at 200 characters; emails at 254, names at 80, every app input capped before use (`readSignIn`, `readSearch`). Unit tests |
| 3 | SAML signature wrapping | Not present | No SAML anywhere (lint: no XML parser). Staff sign in with the hub's EdDSA tokens |
| 4 | nOAuth email spoof | Holds | Staff are matched on the hub's `sub` (`api_staff_signin` keys on the id), never on an email claim. No customer social sign-in. Google OAuth is only for Search Console |
| 5 | Batched or aliased brute force | Holds | No GraphQL and no batch endpoint. Every server action and every mobile route has its own limit per operation (`m:<method path>`), per member when signed in. Sign-in also per email (10 in 15 minutes) |
| 6 | 2FA code replay | Holds | Staff second step is at the hub; its sign-in token is single-use by `jti` and carries the second-step age. Customer links are single-use, kind-bound and expire (DB tests) |
| 7 | ReDoS | Holds | Lint fails on nested quantifiers in any regex literal. Inputs are length-capped before any regex. Postgres regexes do not backtrack without bound |
| 8 | JWT algorithm confusion | Holds | Hub tokens: `alg` pinned to EdDSA, `typ`, `kid`, `iss`, `aud`, `exp` checked before the key (kit `sso/verify.ts`, `internal/actor.ts`). The app's `/api/m/v1` uses opaque 32-byte tokens, hashed in the database, so there is no algorithm to swap; the contract test refuses a JWT-shaped bearer |
| 9 | Request smuggling | Server side | One chain: Cloudflare, Caddy, Node. Caddy and Node both refuse a request with both `Content-Length` and `Transfer-Encoding`. Server check in GO_LIVE |
| 10 | Cache poisoning | Holds | HTML is dynamic and `no-store`; public cached files (`llms.txt`, sitemap, robots) do not vary by any header. Store sites run DNS-only (no Cloudflare cache). Caddy overwrites `X-Forwarded-Host` from the real host. Every app answer is `no-store` |
| 11 | Spoofed IP header | Fixed | See above. Server side: the Almash Caddy common block takes traffic for `ajar.rent` from Cloudflare's ranges only (GO_LIVE server check) |
| 12 | Views bypassing RLS | Holds | Both views run as the caller (`security_invoker`); no materialised view is readable by browser roles; every `SECURITY DEFINER` function pins `search_path`. DB tests, plus the pinned callable list in `02_security.sql` |
| 13 | Math.random tokens | Fixed | Session, link, app and evidence tokens use `randomBytes`; codes use `gen_random_uuid`. Lint: no `Math.random` outside the game animations (the prize is drawn in the database) |
| 14 | Timing attacks | Holds | Tick secret, Search Console state, unsubscribe links, passwords: `timingSafeEqual`. Stripe and hub signatures are verified by the kit. Tokens are looked up by hash, never compared in code |
| 15 | Padding oracle | Not present | No custom encryption; lint fails on any CBC cipher |
| 16 | Prototype pollution | Holds | No deep merge (lint). Request JSON is read field by field; the app's notification choices use a null-prototype map and refuse `__proto__`, `constructor`, `prototype` (unit test) |
| 17 | Template injection | Holds | Emails are built by functions with every value escaped (`src/emails/layout.ts` `esc`); no `eval` or `new Function` (lint) |
| 18 | XXE | Not present | No XML is parsed (lint). Sitemaps and feeds are written, never read |
| 19 | WebSocket hijack | Not present | No WebSocket, socket upgrade or event stream anywhere (searched); pages refresh through normal signed-in requests |
| 20 | Unicode normalisation | Fixed | See above |

## Native app

The token is kept in the Keychain or Keystore (this device only, readable only while unlocked), never in plain storage. The app sends no cookie; the server never reads one on `/api/m/v1`. Optional Face ID or fingerprint lock on open and on return. No camera or microphone permission in version 1. Universal links and app links are limited to `ajar.rent`.

## Left for the server (Claude, at deploy, no owner click)

Caddy version, Cloudflare-only origin for `ajar.rent`, and the request-smuggling check are confirmed on the Almash server when the env file is written (GO_LIVE, server checks).
