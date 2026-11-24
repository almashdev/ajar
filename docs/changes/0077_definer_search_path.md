# 0077 Definer search_path

Migration `db/migrations/0077_definer_search_path.sql`, DB test `db/tests/99_definer_search_path.sql`. From CarmaCars release 49 (the rule that every security definer function ends its `search_path` with `pg_temp`).

**What.** Every security definer function in `app` and `public` that this role owns now ends its `search_path` with `pg_temp`. An empty path (`''`) became `pg_catalog, pg_temp` (same lookup, all names in those functions are schema-qualified); a path of named schemas got `pg_temp` last. Extension functions are left alone. No behaviour change, no grants change. A new definer function must set `search_path = ..., pg_temp` itself; the DB test fails otherwise.
