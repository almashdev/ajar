-- 0267 (almash REQ-031, REQ-105): an item leaves a shop's list only when its own page was read and no longer offers it.
-- The reader has a page budget for each website. A reading with fewer pages than the one before took every item it did not
-- reach as gone, with its price and photos (Jan 1: the camping tents of a sports shop). Now the reader says which pages answered (seen), and whether it
-- read everything (whole). An item that stands on none of them stays for 60 days after it was last seen.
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
create function app.source_unread(p jsonb, p_url text, p_read_at timestamptz) returns boolean language sql stable set search_path = app, pg_temp as $$
  select not coalesce((p ->> 'whole')::boolean, false) and p_read_at > now() - interval '60 days' and not (p_url is not null and coalesce(p -> 'seen', '[]'::jsonb) ? p_url) $$;
comment on function app.source_unread(jsonb, text, timestamptz) is 'This reading of a website says nothing about an item at this address: its page was not reached';
revoke all on function app.source_unread(jsonb, text, timestamptz) from public, anon, authenticated;
grant execute on function app.source_unread(jsonb, text, timestamptz) to service_role;
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, $o$  if v_state <> 'down' then
    update app.source_item i set photos = coalesce($o$, $n$  -- an item that is only named by an address adds nothing to what an earlier reading knows of it
  -- (the website still names it, so it was seen)
  update app.source_item i set read_at = now() where i.business_id = any (v_ids) and i.gone_at is null and i.ref in (select e ->> 'ref' from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) e where (e ->> 'unread')::boolean);
  delete from source_read r where exists (select 1 from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) e where e ->> 'ref' = r.ref and (e ->> 'unread')::boolean)
    and exists (select 1 from app.source_item i where i.ref = r.ref and i.business_id = any (v_ids) and i.gone_at is null);
  if v_state <> 'down' then
    update app.source_item i set photos = coalesce($n$);
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, $o$o.claimed_at is not null and i.has_photo;$o$,
  $n$o.claimed_at is not null and i.has_photo and (v_state <> 'ok' or exists (select 1 from source_read r where r.ref = i.ref) or not app.source_unread(p, i.url, now()));$n$);
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, 'where business_id = b.id and ref is not null and gone_at is null and read_at < now();',
  'where business_id = b.id and ref is not null and gone_at is null and read_at < now() and (v_state <> ''ok'' or not app.source_unread(p, url, read_at));');
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, $o$(v_state = 'ok' and not exists (select 1 from source_read))$o$, $n$(v_state = 'ok' and coalesce((p ->> 'whole')::boolean, false) and not exists (select 1 from source_read))$n$);
-- what the reading of January 1 took away comes back, and those websites are read again first
with back as (update app.source_item i set gone_at = null from app.source_business b
   where b.id = i.business_id and b.listed and b.claimed_at is null and b.opted_out_at is null and b.site_state = 'ok' and i.ref is not null and i.gone_at >= '2027-01-01 12:38:00+00' and app.spam_word(i.title) is null and not app.source_not_item(i.title) returning i.business_id),
  n as (select business_id, count(*) as n from back group by business_id)
update app.source_business b set site_reader = 0, site_read_at = '2026-01-01', stock_n = b.stock_n + n.n, changed_at = now() from n where n.business_id = b.id;
update app.schema_marker set version = 267, applied_at = now();
