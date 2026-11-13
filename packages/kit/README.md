# @almash/kit

The shared library every Almash business app depends on (spec section 9), as a git dependency: `"@almash/kit": "github:almashdev/almash#kit"` (path `packages/kit`). Import from module paths, for example `@almash/kit/sso`.

Each module has a README listing what a business must wire up. SQL templates are in `src/sql/*.tmpl` (copy into migrations), CI templates in `src/ci/` (`ci.yml`, `seo-check.yml`). Command line tools: `almash-contract-test`, `almash-check-migrations`, `almash-check-text`, `almash-seo-audit`.

Order for a new business: platform.sql.tmpl, door.sql.tmpl, signals.sql.tmpl, alerts.sql.tmpl, telephony.sql.tmpl, then the business's own tables. Develop with `npm run typecheck` and `npm test` (Node 22, no build step).
