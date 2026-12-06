# 0096 Crawler watch (REQ-074, CarmaCars REQ-785)

Owner, Dec 6: "Monitoring google bigquery is very important so that u can make sure that the Google bots r never hitting server errors so that their bot traffic for our sites increases"

Search Console's BigQuery export holds only clicks and impressions, and the Crawl stats report has no API, so what Googlebot met comes from the server. `almash heal` (every minute) reads Caddy's access log, keeps the answers to Googlebot and Bingbot whose address passes reverse and forward DNS, counts them per minute and calls `app.heal_agent_crawl` as the role heal_agent (kit 0.4.11, `sql/crawl-watch.sql.tmpl`, `infra/lib/crawl.sh` in the almash repo).

- `app.crawler_minute` keeps 35 days. The problems of the last 10 minutes join the agent's report: `crawler_down` (3 or more answers 502 to 504, fix: restart the website), `crawler_slow` (fix: end idle database connections), `crawler_app_error` (a page's own 5xx, escalated once with the pages).
- Admin > Self-healing shows "Search engine crawlers (24 hours)" (kit `heal` UI) from `app.heal_status`.
- The server role reaches nothing new directly: the agent calls the one function, the Admin reads inside the door.
- Test: `db/tests/99_crawl_watch.sql`. Needs the almash repo's `almash heal` with crawl.sh on the server (bootstrap) to fill it.
