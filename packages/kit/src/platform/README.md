# @almash/kit/platform
`checkSchema` (schema marker vs the build), `health` and `healthResponse` (/api/health: 200 or 503, no secrets), `tick` and `due` (the one minute endpoint and its cadence rules), `LastGood` (show the previous data with "as of" when a read fails).
Wire up: `/api/health` with a database check and the schema check; `/api/tick` called every minute by the host scheduler with a shared secret, running the outbox, alerts, Search Console and phone follow-ups.
