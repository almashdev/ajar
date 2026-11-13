# Release runbook

1. All work for the release is on `main` (or one branch merged once).
2. Run `bash scripts/check-all.sh`. Every step must pass: text and copy checks, lint, types, migration guard, unit tests, email preview test, database suite, generated types, build, end-to-end with the contract test and the SEO audit, npm audit.
3. One change record per migration in `docs/changes/`; release notes in `docs/releases/rN.md`; `docs/KNOWLEDGE_BASE.md` updated.
4. Push. On GitHub the same checks run once (one combined run per release), then the deploy job ships the image and verifies `/api/health`.
5. After the deploy: open Admin, Setup for open owner steps, and walk the release's acceptance list on the live site.
