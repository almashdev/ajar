# 0037_lister_plans: Free, Plus and Pro for listers

Migration `db/migrations/0037_lister_plans.sql`, DB test `db/tests/99_plans.sql`. New build (YP-23).

| Part | What changed |
| --- | --- |
| Plans | `app.lister_package` (defaults to confirm: Free 10 listings; Plus $19 a month, 50 listings, 2 points off, 7 featured days; Pro $49 a month, no limit, 4 points off, 21 featured days); `app.lister_plan` |
| Effects | the listing limit on new listings (a trigger; existing listings are never touched), the commission discount in `app.commission_bps_for` from the next quote, featured days used from the plan |
| Lapse | a failed renewal keeps the plan for the grace days, then Free; every listing stays live |
| Pages | `/account/plan`; `/staff/plans` with the monthly total; Admin edits the plans (Free stays free) and gives one by hand |
