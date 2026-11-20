# Security checklist from the owner's reel (murphmaxxing, "20 pen-test level ways a stranger hacks your vibecoded app"), Nov 20
Audit EVERY build (CarmaCars, all brands, the native apps) against each item. Fix it with a test, or document why it doesn't apply.
1. HTTP/2 Rapid Reset (CVE-2023-44487): patched nginx/Caddy/Node versions, stream limits, Cloudflare in front.
2. 52-char username / bcrypt 72-byte truncation: cap or pre-hash long passwords and keys, and check length limits on every identifier.
3. SAML bypass (signature wrapping): if any SSO/SAML exists, use strict validation; otherwise confirm none exists.
4. nOAuth email spoof: never link accounts on an unverified OAuth email claim (Microsoft/Google): match on provider sub + verified email only.
5. GraphQL aliases brute force: rate-limit per operation, not per request (also batched JSON/RPC calls).
6. 2FA code replay: one-time codes are single-use, short TTL, attempt-limited, bound to the session.
7. ReDoS regex: no catastrophic-backtracking patterns on user input (validators, search, phone/email parsing); use safe-regex lint.
8. JWT algorithm confusion: pin the algorithm (no `none`, no HS/RS swap); verify iss/aud/exp; this includes the /api/m/v1 bearer tokens.
9. Request smuggling: a consistent proxy chain (Cloudflare → nginx → node); reject ambiguous Content-Length/Transfer-Encoding.
10. Cache poisoning: don't cache responses that vary on unkeyed headers (Host, X-Forwarded-*); cache keys and Vary are correct; no user data in cached pages.
11. Spoofed IP header: trust only CF-Connecting-IP from Cloudflare IP ranges; never raw X-Forwarded-For for rate limits or audit logs.
12. Views bypass RLS: Postgres views must be `security_invoker = true` (or locked down); check every view and SECURITY DEFINER function for RLS bypass.
13. Math.random tokens: every token, code, invite or reset link uses crypto randomness (crypto.randomUUID / getRandomValues / gen_random_bytes).
14. Timing attack: constant-time comparison for secrets, webhook signatures and tokens (timingSafeEqual).
15. Padding oracle: no CBC-mode custom crypto; use AEAD (GCM/libsodium); uniform decrypt errors.
16. Prototype pollution: no unsafe deep-merge of user JSON; block __proto__/constructor keys; use Object.create(null) maps.
17. Template injection: no user input in server-side template strings or email templates evaluated as code; escape everything.
18. XXE file read: any XML parsing (SAML, sitemaps import, supplier feeds, docx/xlsx) has external entities disabled.
19. WebSocket hijack: check Origin + auth on WS/realtime upgrades; no cookie-only auth for sockets (CSWSH).
20. Unicode normalisation account takeover (the Spotify case): NFKC-normalise and casefold usernames and emails consistently at signup, login and reset; block confusable duplicates.
