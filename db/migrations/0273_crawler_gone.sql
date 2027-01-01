-- 0273_crawler_gone: an alert when Google reads far fewer pages than before (platform REQ-155, kit 0.121.13 crawl-watch). See docs/changes/0273_crawler_gone.md.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.heal_agent_crawl(jsonb, timestamptz)'::regprocedure, $o$      from w, pth where w.slow >= 5 or (w.hits >= 20 and w.ms_sum > 3000 * w.hits)
$o$, $n$      from w, pth where w.slow >= 5 or (w.hits >= 20 and w.ms_sum > 3000 * w.hits)
    union all
    select jsonb_build_object('key', 'crawler_gone', 'title', 'Google reads far fewer pages than before',
             'detail', format('%s pages in the last 7 days, and %s in the best of the three weeks before. Search Console, Settings, Crawl stats says why.', g.now7, g.best), 'state', 'gone', 'paths', '[]'::jsonb)
      from (select coalesce(sum(hits) filter (where wk = 0), 0) now7, coalesce(max(hits) filter (where wk > 0), 0) best
              from (select floor(extract(epoch from p_now - minute) / 604800)::int wk, sum(hits) hits from app.crawler_minute
                     where engine = 'google' and minute > p_now - interval '28 days' group by 1) k) g
     where g.best >= 700 and g.now7 * 5 < g.best
$n$);

update app.schema_marker set version = 273, applied_at = now();
