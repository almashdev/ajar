# Hosting

Owner rule (2026-11-13): no Vercel and no Cloudflare Workers. Ajar runs on the Almash server.

- **App.** Next.js `output: 'standalone'` (Node 22) in the `ajar` container behind Caddy (`infra/Dockerfile`, `infra/site.caddy`). The image is built on the GitHub runner from the check job's build; nothing is built on the server. `almash deploy ajar <commit>` swaps it in; `almash rollback ajar` puts the last one back.
- **Cloudflare.** DNS and proxy only. No Workers, no Workers plan, no Cloudflare Email, no R2. Turnstile protects public forms.
- **Database.** Self-hosted Postgres with the slim Supabase set on the same server. Numbered migrations in `db/migrations`, `SCHEMA_MARKER`, row-level security on every table, generated types. The app connects as the server role and calls two functions: `app.api` (visitors, customers, the tick, the hub contract) and `app.door` (staff).
- **Customer sign-in.** Sessions live in this database (`app.account`, `app.account_session`; passwords hashed with scrypt on the server). The pack planned Supabase Auth for customers; R1 keeps sign-in in the app's own tables so it runs and is tested on plain Postgres. Moving to the auth service later is one adapter in `src/server/account.ts`.
- **Files.** The server's storage service through the kit `storage` module (S3-compatible, `STORAGE_ENDPOINT`), or a mounted folder (`STORAGE_DIR`) when no endpoint is set. Files are served only by the app at `/media/...` after a permission check.
- **Jobs.** The server's scheduler (a systemd timer) calls `POST /api/tick` every minute with `Authorization: Bearer $TICK_SECRET`. No scheduled GitHub workflows.
- **Email.** Amazon SES for transactional and staff mail, Resend as the fallback, through the outbox (`app.notification_outbox`). Open point for the kit: the owner wants marketing mail on Resend; the kit's outbox keeps marketing off Resend today (listed in the platform repo's SHARED_TODO). R1 sends no marketing mail.
- **Analytics.** The first-party beacon (`/api/track`) only.
- **CI and deploy.** `.github/workflows/ci.yml` (from the kit): one check job, then deploy over SSH with the deploy key. GitHub is the source of truth for the code and the database.

## Health

`GET /healthz` (the process answers) and `GET /api/health` (`{ok, biz, version, schema, db_schema}`; 503 when the database is unreachable or older than the build).

## Fallback

If the server is lost: restore the database from the infra backup, start the same image on any Docker host with the env file, point DNS at it. Nothing lives only on the server.
