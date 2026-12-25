-- 0178 platform REQ-129, REQ-124: a website that was read and shows nothing to rent, says no to readers, was sold or is parked,
-- keeps no items on Ajar. Before, such a read left the items of the read before it. A website that does not answer keeps them.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'if v_state = ''ok'' and exists (select 1 from source_read) then', 'if v_state <> ''down'' then');
-- what earlier reads left behind: items older than the last answer of their website, except a joined shop's
with gone as (
  update app.source_item i set gone_at = now(), photos = '{}', photo_url = null
    from app.source_business b
   where b.id = i.business_id and b.claimed_at is null and b.site_state in ('ok', 'robots', 'parked', 'moved') and i.ref is not null and i.gone_at is null and i.read_at < b.site_read_at
  returning i.business_id)
update app.source_business b set stock_n = greatest(0, b.stock_n - g.n), changed_at = now() from (select business_id, count(*)::integer as n from gone group by 1) g where b.id = g.business_id;
update app.schema_marker set version = 178, applied_at = now();
