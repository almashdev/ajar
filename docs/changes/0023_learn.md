# 0023 Guides, academy and investor deck (kit 0.1.5)

Release: kit 0.1.5. Migrations `db/migrations/0023_learn.sql` and `0024_learn_content.sql` (see `0024_learn_content.md`). The server role reaches them only through the one entry `app.learn`; no table grant.

**What.** Kit 0.1.5 guides, academy and investor deck (`@almash/kit/learn`). `db/migrations/0023_learn.sql` is the kit's `learn.sql.tmpl` filled from `learn.config.json`: the guide tables (one guide per portal, its sections and their HTML), the academy (paths per staff role, sections, lessons, quiz questions, lessons read, quiz attempts, the pass mark and the gate setting) and the `app.learn_*` functions every read and write goes through. Quizzes are graded in the database; answers reach only an administrator. `db/migrations/0024_learn_content.sql` is the first generated content migration (`npm run learn:migration`): empty scaffolding, one placeholder chapter per guide; the placeholder academy section stays out of the database until it has real lessons and 5 questions.

**Pages.** Guide and Academy for every staff role; Academy setup (pass mark, gate, lessons and questions, everyone's progress) and Investor deck for Admins. The gate is off by default.

**How content is added.** docs/kit/guides-academy-deck.md in the platform repository. Each later content migration gets its own change record.
