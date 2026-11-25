# 0082 Report a bug and Guide me

- What: the kit's `sql/bug-report.sql.tmpl` and `sql/guide-me.sql.tmpl` as they are (staff table `app.staff`, Admin `s.owner or s.role = 'admin'`); members are person kind `member` (one account rents and lists). New reports are listed in the hub's Admin inbox (`app.internal_approvals`, kind `bug_report`; `app.internal_approval_decide` approve = triaged, decline = won't fix).
- Screens: Report a bug and Guide me in the staff header (`features/guide-me/Help.tsx`; the button is copied above an open pop-up and is a left-edge tab under 48rem), `/staff/bug-reports`, `/api/bug-report` (pictures in kit storage under `bug-reports/<id>/`), `/api/guide-me` (staff, or `?as=member`), Guide me on the member's account page.
- Step files: `src/features/guide-me/flows/*.json`, checked by `src/features/guide-me/flows.test.ts`; coverage in `docs/guide-me-coverage.md`.
- Tests: `db/tests/99_bug_report.sql`, `db/tests/99_guide_me.sql` (the kit's tests, browser roles checked by their grants).
