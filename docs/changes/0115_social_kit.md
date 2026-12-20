# 0115: The social plan runs on the kit (almash REQ-008, REQ-078)

**Why.** Owner rule (Dec 6): "Don't rebuild a feature everywhere it has to be used." The monthly social plan was built separately in each brand. It now lives once in `@almash/kit` (kit 0.43.0, `sql/social-plan.sql.tmpl` and `@almash/kit/social`), and Ajar only configures it.

**What.** The kit template is copied unchanged into 0115. Ajar sets its hooks: `app.social_config` (the 0074 settings, Marketing, `/staff/social`, hashtags on Instagram and TikTok), `app.social_compose` (the four themes of 0074 from the live categories, places and pages), `app.social_actor`, `app.social_who`, and `app.social_after` (Marketing's task, the `staff_social_plan_ready` notice, and the audit row of each decision). Every row of `app.social_post` is copied to `app.social_plan_post` with its id, state, decision and link. This was checked on a 0114 database with draft, approved and posted rows.

**New for Ajar.** Each post has a format (photo, carousel or video; TikTok is always video) and a time, and staff can **Write it again**.

**Hub.** `app.internal_approvals` reads the kit's drafts (`app.social_approvals()`). They are decided as before through `staff_do social_decide`.

**Backward compatible.** The gateway name `social_generate` and the door names `social` and `social_decide` keep their names and shape, so the 0114 image works against this schema. **Drop in the next release:** table `app.social_post` and function `app.social_post_guard()`.

Tests: `db/tests/99_r48_every_brand.sql` (social plan), `db/tests/99_hub_bridge.sql`. Schema marker 0115.
