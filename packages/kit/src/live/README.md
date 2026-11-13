# @almash/kit/live
Live updates by polling (no websockets): `poller` slows to once a minute when idle and stops in hidden tabs; `LiveTopics` keeps a version per topic (production: `app.live_topic`, `app.live_bump`). A write bumps its topics; a screen sends the versions it has and refetches only what changed.
