-- Reference platform release 49 (the notice functions get pg_temp): every security definer function ends its search_path with
-- pg_temp. Without it a session could put a temporary table or function named like one of ours first in the lookup, and a
-- definer function runs with its owner's rights. Functions that used an empty path ('') now read `pg_catalog, pg_temp`
-- (the same lookup: everything they use is already schema-qualified); a path of named schemas gets pg_temp last.
-- Only app and public, only functions this role owns, never an extension's. Migrations are history: the earlier ones are
-- not edited; this one brings the live and a fresh database to the same state. A later definer function takes its own
-- `set search_path = ..., pg_temp` (the check is db/tests/99_definer_search_path.sql).

do $$
declare r record; v_sp text; v_new text;
begin
  for r in
    select p.oid::regprocedure as sig, (select substr(c, 13) from unnest(p.proconfig) c where c like 'search_path=%') as sp
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.prosecdef and n.nspname in ('app', 'public') and pg_has_role(current_user, p.proowner, 'member')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    v_sp := btrim(coalesce(r.sp, ''));
    if v_sp ~* '(^|,)\s*pg_temp\s*$' then continue; end if;
    if v_sp in ('', '""') then v_new := 'pg_catalog, pg_temp';
    else v_new := btrim(regexp_replace(v_sp, '(^|,)\s*pg_temp\s*(?=,|$)', '', 'gi'), ' ,') || ', pg_temp';
    end if;
    execute format('alter function %s set search_path = %s', r.sig, v_new);
  end loop;
end $$;

update app.schema_marker set version = 77, applied_at = now();
