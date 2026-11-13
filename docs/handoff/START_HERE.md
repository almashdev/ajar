# START HERE

You are this business's Claude Code project (owner: the owner; he talks to you here). Use Opus unless he says otherwise. Be mindful of usage: read only what you need, at most 3 helpers with short reports, one combined CI run per release, cheaper model for routine work. Work on branch `rebuild` (main is the old live site; never push unfinished work to main).

Read first, in order: docs/handoff/SESSION_BRIEF.md (owner rules, hosting, careers contract, kit versions), docs/handoff/CLAUDE.md, docs/handoff/BUILD_PLAN.md (status per row), docs/handoff/EXISTING.md, docs/handoff/OPEN_QUESTIONS.md, docs/handoff/SEO_PAGES.md, docs/releases/*, the knowledge base file if present, and docs/security-hotfix/README.md.

State: the last commit "WIP: work saved when the builder was stopped" holds unchecked work from a helper that was cut off mid-task. Review it, keep what is sound, fix or finish the rest, and run the full local checks before anything else.

Owner rules (non-negotiable):
- Hosting is the CarmaCars setup: the Almash OVH server (Next.js standalone in a per-business container behind Caddy), Cloudflare for DNS/proxy, self-hosted Supabase/Postgres, SES for transactional email, Resend free tier for marketing only, the shared Quo phone line through the hub. NEVER Vercel (the old sites are on Vercel only until they move to the server; then the Vercel project is deleted). No Cloudflare Workers hosting.
- GitHub is the source of truth for code and database (numbered migrations).
- Every email in this business's own branding. All merch is CarmaCars (never build merch here).
- Shared phone line: rings everyone, staff greet with their own name, callers routed by which business's database they exist in, one thread per number, STOP covers all businesses, never per-rep numbers, no "this call may be recorded" notice.
- Lead-capture prize games (copy CarmaCars' games). Careers sync to almash.ca/careers via the fixed feed contract in SESSION_BRIEF.md; no pay figures in the repo.
- iOS and Android apps for every business (Capacitor, copied from CarmaCars), per the plan's apps release.
- Never invent reviews, testimonials, stats or prices; flag unverified claims. No long dashes in user-facing copy.
- Re-vendor packages/kit from github.com/almashdev/almash branch `platform` (kit 0.1.3: fail-closed rate limits, grants, jsonb fix, SES/Resend routing by category, payments, esign, places) and apply its upgrade templates as new migrations.
- Never print or commit secrets; never ask the owner to paste secrets in chat.
- The CarmaCars source to copy patterns from is github.com/carmacars/carmacars (read only; never put this business's data there).

Live-site security: docs/security-hotfix/ holds patches for the CURRENT live site (0001 security, 0002 hosting move). First job: verify 0001 applies cleanly on main, run its checks, and push it to main so the live site is fixed now; list in your report the owner-only steps from that README. 0002 waits for the server.

Server: the Almash OVH server is not bought yet (the owner said he'd buy it tonight). Prepare everything to deploy to it; don't block on it.

Then build: finish the current release, then the next ones, one at a time with release notes and full checks before each push.

## This business

Ajar (ajar.rent; formerly EJAR) is a P2P rental marketplace. The name: Arabic root ʾ-j-r (إيجار = rent) and English "ajar" (a door slightly open); keep the "The name" section on the site. Match every Yo!Rent publicly advertised feature (docs/handoff/YORENT_PARITY.md). Payments/Connect come from kit/payments (Stripe, fake mode for tests, live fails closed). Port CarmaCars' prize games. All 444 Ontario places from kit places.
