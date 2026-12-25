-- 0138 REQ-031: what the seven parts of the December work need together. The new desks get their roles at the database, the
-- renter sees the pickup address once the rental is booked, a saved phone number clears its check, three phone alerts that
-- were missing, and a book page with no listing behind it stays out of search engines.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. the desks added next to 0132 (e-Transfers, gift cards, lead emails, shop notes, wanted requests, item pages, pages to refresh)
insert into app.door_role (name, roles) values
  ('etransfers', '{finance}'), ('etransfer_record', '{finance}'), ('gift_cards', '{finance}'), ('gift_card_void', '{finance}'),
  ('lead_email', '{support,marketing}'), ('shop_note_do', '{support,marketing}'), ('wanted_close', '{support,marketing}'),
  ('item_pages', '{marketing}'), ('item_page_set', '{marketing}'), ('item_model_set', '{marketing}'), ('page_refresh', '{marketing}'), ('page_refresh_do', '{marketing}');

-- 2. the pickup address for the renter of a booked rental, and the phone check
select pg_temp.patch_fn('app.api_request_view(jsonb)'::regprocedure, $o$'cancel', case when v_role$o$,
  $n$'pickup', case when v_role = 'renter' then (select jsonb_build_object('address', l.pickup_address, 'postal', l.pickup_postal) from app.rent_request q join app.listing l on l.id = q.listing_id where q.id = v_id and q.status in ('confirmed', 'active', 'returned') and q.handoff = 'pickup') end,
    'cancel', case when v_role$n$);
select pg_temp.patch_fn('app.api_data_checks(jsonb)'::regprocedure, $o$coalesce(btrim(a.lister_answers ->> f.key), '') = ''$o$,
  $n$coalesce(btrim(a.lister_answers ->> f.key), '') = '' and not (f.key = 'phone' and a.phone is not null)$n$);

-- 3. phone alerts: an offer, a question, a payout sent
create function app.push_on_request_more() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v_title text := (select title from app.listing where id = new.listing_id); v_url text := '/account/requests/' || new.id; v_tag text := 'request-' || new.number;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status = 'offered' then perform app.push_notify(new.renter_id, null, 'offers', 'You have an offer', v_title || ': the lister made you an offer. Open it to answer.', v_url, v_tag);
  elsif new.status = 'needs_info' then perform app.push_notify(new.renter_id, null, 'offers', 'The lister has a question', v_title || ': answer it to keep your request moving.', v_url, v_tag);
  end if;
  return new;
end $$;
create trigger rent_request_push_more after update of status on app.rent_request for each row execute function app.push_on_request_more();
create function app.push_on_payout() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.push_notify(new.party_id, null, 'payouts', 'Your payout is on its way', 'Payout ' || new.reference || ' was sent.', '/account/payouts', 'payout-' || new.reference);
  return new;
end $$;
create trigger payout_push after update of status on app.payout for each row when (new.status = 'sent' and old.status is distinct from 'sent') execute function app.push_on_payout();
revoke all on function app.push_on_request_more(), app.push_on_payout() from public, anon, authenticated, service_role;

-- 4. a book's page says little beyond its title: it counts no facts, so the page and the sitemap (both read this function)
-- leave it out of search engines. The rows and the pages stay for people.
create or replace function app.seo_fact_count(i app.seo_item) returns integer language sql stable set search_path = app, pg_temp as $$
  select case when i.kind = 'book' then 0 else coalesce((select sum(case when jsonb_typeof(e.v) = 'array' then jsonb_array_length(e.v) when jsonb_typeof(e.v) = 'null' or e.v = '""'::jsonb then 0 else 1 end)::integer
    from jsonb_each(i.facts) e(k, v) where e.k not in ('wikidata_id', 'sitelinks', 'released', 'group')), 0) + (i.buy_cents is not null)::integer + 1 end $$;

update app.schema_marker set version = 138, applied_at = now();
