select test.suite('99 definer search_path');
-- Reference platform release 49: a security definer function's search_path always ends with pg_temp, so a session's temporary objects
-- can never shadow ours. A new definer function that forgets it fails here.
select test.eq('no security definer function in app or public lacks a search_path ending in pg_temp',
  (select coalesce(string_agg(p.oid::regprocedure::text, ', '), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prosecdef and n.nspname in ('app', 'public') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and not exists (select 1 from unnest(p.proconfig) c where c ~ '^search_path=.*pg_temp"?$')), '');
select test.ok('there are definer functions to check', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prosecdef and n.nspname in ('app', 'public')) > 0);
