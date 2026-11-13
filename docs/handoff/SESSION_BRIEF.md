# Almash build brief (shared by every builder)

The owner wants every Almash business built now, in parallel. You are the builder for ONE business (your slug, ports and repo are in your prompt). Work fast but never ship broken code.

## Where things are (this machine)
- Your business repo (write): `/home/claude/almash/builds/<slug>.git` (bare, branch `main`, holds the existing site as imported today; ajar/piggybank start empty). Clone it to `/home/claude/almash/work/<slug>` and work there. Commit often; `git push origin main` at the end of each milestone.
  - Exception, Almash itself: your repo is `/home/claude/almash/almash.git`, branch `build/almash` (it already holds `hub/`, `packages/kit`, `infra/`, docs). The existing almash.ca site is at `/home/claude/almash/brand-repos/almash-b6fc*` (reference, import what is worth keeping into `site/`).
- Platform repo (read): `/home/claude/almash/almash.git` branch `main`: `packages/kit` (@almash/kit), `hub/`, `docs/spec/` (hub spec, `carmacars-inventory.md`), `docs/handoff/<slug>/` (YOUR pack: CLAUDE.md, FIRST_SESSION.md, BUILD_PLAN.md, SETUP.md, OPEN_QUESTIONS.md, SEO_PAGES.md, EXISTING.md if present). Clone read-only to `/home/claude/almash/work/<slug>-platform`. `git pull` it once more before you start R1 (other helpers are adding EXISTING.md and app sections right now).
- CarmaCars source to copy from (READ ONLY, never edit/commit/push): `/home/claude/almash/carmacars-ro`.
- Never touch `/home/claude/cc-r42`, `/home/claude/carmacars`, or any other business's work folder.

## What to do
Follow `docs/handoff/<slug>/FIRST_SESSION.md` steps 1, 2, 3 and 5, with these local changes:
- Kit: vendor `packages/kit` into your repo (copy to `packages/kit`, note the platform commit in `packages/kit/VENDORED_FROM`). Don't use a registry.
- Step 4 (SETUP): write the owner-steps list into `docs/handoff/OWNER_STEPS.md` in your repo only. Do not open browsers, create accounts or touch DNS/Cloudflare/GitHub.
- Step 5: build R1 completely (every R1 row, emails in the business's own branding, SEO pages per SEO_PAGES.md launch set with the quality gate, careers syncing to almash.ca/careers, apps section prep if R1 lists it). If R1 finishes, continue straight into R2, then R3, one release at a time, each with release notes in `docs/releases/rN.md`.
- Step 6 locally: no GitHub CI and no deploy (GitHub isn't connected yet, there is no server). Instead run the same checks locally: typecheck, lint, unit/DB tests against your own Postgres, `next build`. All must pass before each push.

## Shared machine rules (2 CPUs, 7 GB RAM, limited disk)
- Your own Postgres only: `initdb` a data dir under `/home/claude/almash/work/<slug>-pg` and run it on YOUR assigned port (use `runuser -u postgres --` if root is refused; chown the dir to postgres). Never stop, kill or reset any other Postgres. Never `pkill`/`killall` anything.
- Your dev server, if any, on YOUR assigned web port only. Stop it when done.
- Wrap every heavy command in the shared lock so builds don't run together: `flock -o /home/claude/almash/heavy2.lock <cmd>` for `npm install`/`npm ci`, `next build`, Playwright runs and full test suites.
- Use `npm ci --prefer-offline --no-audit --no-fund`. Delete `.next` caches you no longer need at the end. If disk drops under 2 GB free (`df -h /`), stop and report.

## Owner rules (non-negotiable)
- Never print or commit secrets; `.env.example` with placeholder names only. Test data uses `example.test`.
- Nothing from CarmaCars data, names, partners, prices or people goes into a business repo. No personal names in commit messages.
- Every email in this business's own branding. Merch is always CarmaCars (never build merch into another business).
- Shared phone line: rings everyone, staff greet with their own name, callers routed by which business's database they exist in, one thread per number, STOP covers all businesses. Never per-rep numbers. No "this call may be recorded" notice.
- Lead-capture prize games for every business (copy CarmaCars').
- Careers: each business's careers page syncs to the central almash.ca/careers. Salary figures never in the repo.
- Never write fake reviews or testimonials; flag unverified stats instead of inventing more.
- No long dashes in user-facing copy.
- Commit trailer on every commit:
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01YMhTSmStG6DS7r3LoaZBec

## Report (max 12 lines, no repeats)
Releases finished and pushed (commit), what passed locally, what's left in the current release, owner steps file path, defaults used, blockers.

## Careers feed contract (fixed 2026-11-13, every business uses exactly this)
- The hub at almash.ca owns all roles and applications. Each business site reads `GET https://almash.ca/api/careers/roles?business=<slug>` (env `CAREERS_FEED_URL` overrides the host) returning `{ "roles": [{ "id", "title", "business", "type", "location", "summary", "apply_url" }], "updated_at" }`. Cache 10 min; on failure show a link to https://almash.ca/careers.
- Apply buttons go to `apply_url` on almash.ca (central application + AI video interview). Business sites store no applicant data.
- PiggyBank (separate) may instead publish its own roles at `/careers/feed.json` in the same shape; the hub reads it.
- Pay figures never appear in any repo.

## Kit 0.1.1 (platform main 20435ff): re-vendor before your next push
Security fixes: rateCheck now fails closed and actually applies the DB limit (expect real 429s), service_role grants, FK indexes, audit_log locked down, contract test expects 401 `actor_required` on /actions with no actor. Copy packages/kit from platform main again, apply `src/sql/upgrade-grants.sql.tmpl` as your next migration, re-run all checks. Behaviour notes are at the top of docs/handoff/SHARED_TODO.md.

## Kit 0.1.2 (platform main 5fce534): re-vendor before your next push
jsonb args fixed (drop local workarounds); email provider chosen by category (transactional/booking/payment/account/staff/owner/order via SES, marketing via Resend only; templates must declare a category; apply `upgrade-email-routing.sql.tmpl` as your next migration); kit/payments (Stripe + fake, fails closed), kit/esign, signed storage links, booking SQL template. With RLS on, give service_role a policy or function to queue mail into notification_outbox. Notes at the top of docs/handoff/SHARED_TODO.md.

## Kit 0.1.3 (platform main d7c636c): places
`@almash/kit/places`: all 444 Ontario municipalities from the province's official list (name, slug, tier, parent, area). Population and coordinates are null: pages stay noindex via `hasFacts()` until a business adds facts from a named source. Seed with `src/sql/places.sql.tmpl`. Replace any locally seeded place lists with it.

## Owner notes (2026-11-13 afternoon)
- Zillions: the catalogue really is 900+ products because it comes from the SanMar Canada API (not connected yet). Restore the "900+ products" claim, built from the live SanMar product count once connected (show the real count; until connected keep the claim as the owner stated it).
- Work moves into one Claude Code project (session) per business on GitHub (almashdev) once the Claude GitHub app is installed there. Use Opus unless told otherwise. Be mindful of usage.
# Owner rule (2026-11-13, final): no Vercel, no Cloudflare Workers. Host on the Almash OVH server, the way CarmaCars is moving.

CORRECTION to the earlier note: do NOT target Cloudflare Workers / OpenNext. The owner chose the OVH server (CarmaCars' own plan: /home/claude/almash/carmacars-ro/docs/hosting/off-cloudflare.md, read only).
- Each site: Next.js `output: 'standalone'` (Node) in the per-business container on the Almash server behind Caddy, exactly as the original pack and `infra/` describe (`almash deploy <slug>`). Cloudflare is DNS (and proxy/cache) only; no Workers, no Workers paid plan, no Cloudflare Email.
- Database: self-hosted Supabase/Postgres on the same server, CarmaCars-style migrations, SCHEMA_MARKER, RLS, generated types.
- Files: the server's storage via the kit `storage` module (not R2, not Vercel Blob). Cron: the server's scheduler/minute tick (systemd timers or the hub tick), not vercel.json and not Worker crons.
- Email: SES for transactional/staff/booking-type mail; marketing on Resend free tier. Never Cloudflare Email.
- Analytics: first-party beacon only. Remove `@vercel/*` packages and `vercel.json` when importing an existing site.
- CI/deploy: GitHub Actions modelled on CarmaCars ci.yml checks (fast, DB slices, e2e), deploying to the server over SSH with the deploy key; GitHub is the source of truth.
- If you already added OpenNext/wrangler files in the last minutes, remove them.
