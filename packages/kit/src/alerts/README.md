# @almash/kit/alerts
Alert tiers (urgent, normal, digest), `routeAlert` (urgent always pushes; normal is held in quiet hours or focus), the feed ordering, collapse of repeats, and the owner's to-do ordering.
Wire up: sql/alerts.sql.tmpl, an `alert_rule` row per rule, the staff Alerts page, a push channel (FCM or web push) for `push` routes.
