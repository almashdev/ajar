# 0088: site errors, self-healing and the Admin's quiet inbox

Ported from CarmaCars release 50 (`4701_r50_site_errors`, `4800_r50_self_heal`, `4801_r50_self_heal_guides`, `5051_r50_admin_email_quiet`, `5052_r50_crash_todo_groups`, `5063_r50_admin_now_cap`) through the kit 0.2.0 templates `sql/site-errors.sql.tmpl`, `sql/self-heal.sql.tmpl` and `sql/admin-email-quiet.sql.tmpl`, as they are (round 5 of the port, REQ-003).

## What it does

- **Site errors**: the server's own request errors (`src/instrumentation.ts`, Next's onRequestError, kit `serverErrorRow`; not-found and redirect signals left out) are kept 30 days, at most 300 an hour, one To do per error signature; the To do closes after 24 quiet hours (tick job `crash_sweep`).
- **Self-healing**: every minute the tick reports each job's result (`heal_tick_report`), runs again once a job a fix asked for, then runs the engine (`job_heal`, kit `tickWithHeal`). What no fix clears is escalated once: one alert to each Admin, one top To do and a bug report. Money is never fixed automatically; here that also covers the card jobs (extensions, instalments, plans).
- **Admin > Self-healing** (`/admin/self-healing`, in the Admin menu, area Settings): what needs you, what is being fixed, what was fixed this week, the fix library and the server's last report. Admins only.
- **The Admin's quiet inbox**: a staff email to an Admin goes at once only for the kinds set to "at once" (disputes, declined cards, failed monthly payments, refunds to approve, site health, privacy deadlines, access changes, late returns, claims, stuck orders, the morning summary), at most 3 an hour (more wait for the daily email: the kit's cap); the rest becomes one line in a daily email at 07:00 Toronto (`admin_digest`, in the Ajar theme). Each Admin sets each kind under Admin > Settings, **Emails to you**.

## Changed for Ajar

- The tick reaches six new gateway names (`app.api`: `site_error_log`, `crash_todos_sweep`, `heal_tick_report`, `job_heal`, `admin_digest_due`, `admin_digest_sent`); the Admin reaches six new door names (`self_healing`, `heal_resolve`, `heal_save_fix`, `heal_playbook_toggle`, `email_rules`, `email_rule_set`), audited by the door. The server role has no direct grant on the new tables or functions.
- `app.api_notify` now keeps the email's code in `notification_outbox.template`, so the gate knows the kind.

## Not ported, and why

- Browser crashes: Ajar has no browser error endpoint (`error.tsx` recovers in place); the server's errors are kept.
- The site_errors, site_health and search_console_issues connector tools: this build has no Admin connector.

## Security

New tables in `app` with row-level security and no browser or server-role grant; every function `security definer` with a fixed `search_path` ending in `pg_temp`; the gate is a plain trigger that calls a definer function.

## Tests

`db/tests/99_r5_self_heal.sql` (the wiring here), the kit's `sql/tests/16_site_errors.sql`, `17_self_heal.sql` and `18_admin_email_quiet.sql`, the kit unit tests, and `emails/check.mjs` (`admin_digest` in the Ajar theme).

## Guides

Admin guide: **Self-healing** and **Emails to you**.
