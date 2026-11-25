# 0086 check-ins and lister steps (round 4)

From CarmaCars 4000 to 4002 (monthly check-in visits) and 4510 to 4513 (the owner pipeline, here for listers), through the kit templates `sql/checkins.sql.tmpl` and `sql/steps.sql.tmpl` (kit 0.1.8).

- Check-ins: a rental of 28 days or more (confirmed or active) gets a check-in about every 30 days. The renter picks a time on the rental page (`checkin_view`, `checkin_pick`); the lister looks the item over with them, adds at least two photos (`/api/upload?kind=checkin`, served only to both sides and staff through `media_access`) and answers the checklist (`checkin_complete`). A No or damage gives Trust and safety a To do. Emails `renter_checkin_due`, `renter_checkin_followup`, `renter_checkin_booked`, `lister_checkin_booked`, `lister_checkin_today` in the Ajar theme. Staff: `/staff/checkins` (Support, Trust and safety; Admin settings).
- Lister steps: one pipeline per listing (lister profile, profile approved, listing details, photos, sent for review, live). Emails `lister_step_your_turn`, `lister_step_nudge`; To dos for Trust and safety, Support on a stall. Board `/staff/onboarding` (nudge, call script, Admin override); the lister's track on the listing page. Both run from the rentals job.
- Tests: `db/tests/99_r4_checkins_lister_steps.sql`.
