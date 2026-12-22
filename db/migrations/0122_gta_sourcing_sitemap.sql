-- 0122 REQ-030 (Almash REQ-105): the business import is on for the Greater Toronto Area only, with no email to a business.
-- Owner decision Dec 22 ("1 yes", to "Can I turn it on for Toronto-area businesses, with no emails sent to them yet?").
-- Also: the sitemap counts its files without counting every page the grammar could answer (that took longer than the
-- database allows, so /sitemap.xml answered 503).

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ------------------------------------------------------------------ the import: GTA only, on
insert into app.setting (key, value, label, grp) values
  ('sourcing_gta_only', 'true', 'Rental businesses: import the Greater Toronto Area only', 'sourcing') on conflict (key) do nothing;
select pg_temp.patch_fn('app.source_region_due(jsonb)'::regprocedure, 'where r.next_run_at <= now() and pl.lat is not null',
  'where r.next_run_at <= now() and pl.lat is not null and (pl.gta or not coalesce(app.setting_bool(''sourcing_gta_only''), true))');
-- The search is a circle around each place, so it reaches past the edge (Hamilton from Burlington): a business whose
-- nearest place is outside the GTA is left out while the limit is on.
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$    if v_name is null or v_name = '' or t ? 'network' then continue; end if;$o$,
  $n$    if v_name is null or v_name = '' or t ? 'network' then continue; end if;
    if pl.gta and coalesce(app.setting_bool('sourcing_gta_only'), true) and coalesce((select not x.gta from app.place x where x.active and x.lat is not null
        order by app.geo_km(x.lat, x.lng, coalesce((e ->> 'lat')::numeric, (e #>> '{center,lat}')::numeric), coalesce((e ->> 'lon')::numeric, (e #>> '{center,lon}')::numeric)) nulls last limit 1), false) then continue; end if;$n$);
update app.setting set value = 'true', updated_at = now() where key = 'sourcing_on';

-- ------------------------------------------------------------------ no email to a business
-- An unclaimed account signs in with its placeholder address only. The business's own address stays on source_business
-- until it claims the account, so no other email job can reach it and the business can still sign up by itself.
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure,
  $o$values (case when v_email is not null and not exists (select 1 from app.account a where a.email = v_email) then v_email
                   else 'b-' || substr(md5(v_src || v_ref), 1, 16) || '@sourced.ajar.rent' end, $o$,
  $n$values ('b-' || substr(md5(v_src || v_ref), 1, 16) || '@sourced.ajar.rent', $n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure,
  $o$      -- a business that now shows an email signs in with it (while unclaimed, and only when no member has it)
      if b.email is not null and b.claimed_at is null then
        update app.account a set email = b.email where a.id = b.account_id and app.is_placeholder_email(a.email)
          and not exists (select 1 from app.account x where x.email = b.email);
      end if;
$o$, '');
select pg_temp.patch_fn('app.source_claim(jsonb)'::regprocedure,
  $o$  update app.account set email_verified_at = coalesce(email_verified_at, now()) where id = b.account_id;$o$,
  $n$  update app.account set email = case when app.is_placeholder_email(email) then b.email else email end, email_verified_at = coalesce(email_verified_at, now()) where id = b.account_id;$n$);

-- the claim belongs to the inbox the link was sent to, not to an address the open map shows later
select pg_temp.patch_fn('app.source_claim(jsonb)'::regprocedure, $o$  select a.id into v_member from app.account a where a.email = b.email$o$,
  $n$  b.email := coalesce((select m.to_email from app.source_claim_mail m where m.business_id = b.id), b.email);
  select a.id into v_member from app.account a where a.email = b.email$n$);
-- any account imported before this rule goes to its placeholder too
update app.account a set email = 'b-' || substr(md5(b.source || b.source_ref), 1, 16) || '@sourced.ajar.rent' from app.source_business b
 where b.account_id = a.id and b.claimed_at is null and a.password_hash is null and not app.is_placeholder_email(a.email);

-- mail to a placeholder address is never sent (the domain has no inbox, so each one would bounce)
create or replace function app.notification_outbox_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'queued' and (app.is_placeholder_email(lower(new.to_address)) or not app.email_may_send(new.to_address, new.category)) then new.status := 'suppressed'; end if;
  return new;
end $$;

-- ------------------------------------------------------------------ a request to a business that has not joined
-- Nobody at the business sees it yet, so Support gets a To do while the chase is off (the chase makes its own at its end).
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure,
  $o$  perform app.live_bump(array['leads']);$o$,
  $n$  if b.claimed_at is null and not coalesce(app.setting_bool('chase_on'), false) then
    insert into app.todo (title, priority, source, kind, role, url, subject)
    values (left('A renter asked for ' || i.title || ' from ' || b.name || ', which has not joined Ajar. Help the renter', 200), 2, 'request', 'lead_chase', 'support', '/staff/sourcing', 'ask:' || v.id)
    on conflict do nothing;
  end if;
  perform app.live_bump(array['leads']);$n$);
select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, $o$'business', b.name,$o$,
  $n$'business', b.name, 'joined', b.claimed_at is not null, 'chase', coalesce(app.setting_bool('chase_on'), false),$n$);

-- ------------------------------------------------------------------ the sitemap
-- kind 'files': what the sitemap index needs, and nothing else. kind 'count' (reports) keeps the size of the whole grammar.
select pg_temp.patch_fn('app.api_seo_sitemap(jsonb)'::regprocedure, $o$elsif p ->> 'kind' = 'count' then$o$, $n$elsif p ->> 'kind' in ('count', 'files') then$n$);
select pg_temp.patch_fn('app.api_seo_sitemap(jsonb)'::regprocedure,
  $o$      'addressable', (app.seo_addressable() ->> 'total')::bigint, 'parts', app.seo_addressable());$o$,
  $n$      'addressable', 0) || case when p ->> 'kind' = 'files' then '{}'::jsonb else (select jsonb_build_object('addressable', (x.a ->> 'total')::bigint, 'parts', x.a) from (select app.seo_addressable() a offset 0) x) end;$n$);

update app.schema_marker set version = 122, applied_at = now();
