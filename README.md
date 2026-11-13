# Ajar

ajar.rent: a peer-to-peer marketplace to rent anything from people nearby. One Next.js app (public site, account, staff and admin portals) on Postgres.

Start with `CLAUDE.md` (standing rules) and `docs/KNOWLEDGE_BASE.md` (what exists, what is next).

```
npm ci
DATABASE_URL=postgres://... bash scripts/migrate.sh      # every migration, in order
DATABASE_URL=postgres://... SESSION_SECRET=... npm run dev
PGURL_BASE=postgres://user@host:port bash scripts/check-all.sh   # the full check, same steps as CI
```
