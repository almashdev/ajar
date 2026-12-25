-- 0192 platform REQ-112: photos are sent behind the person, many at once.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzz_uploads.sql.
-- From here to the next numbered part: @almash/kit sql/uploads.sql.tmpl.
-- Uploads sent in the background (kit uploads): what was already stored for a key the device made, so a retry stores nothing
-- twice. After platform. One table behind the server role; storeOnce in @almash/kit/uploads/server calls the functions.
--   upload_claim(owner, place, key)          {"state":"new","try":n}, {"state":"busy"} or {"state":"done","answer":{...}}
--   upload_done(owner, place, key, answer)   keeps the answer; the first one kept wins and is given back
--   upload_release(owner, place, key, try)   the try failed: the next one starts clean
-- Owner is the account's id. A device keeps a file for 7 days, so a key is kept for 14. A try with no answer after 5 minutes
-- (the server stopped) may be taken over.
create table app.upload_receipt (
  owner      text not null check (length(owner) between 1 and 160 and owner !~ '[@[:space:]]'),
  place      text not null check (place ~ '^[a-z0-9][a-z0-9_-]{0,59}$'),
  key        uuid not null,
  tries      int not null default 1,
  claimed_at timestamptz not null default now(),
  answer     jsonb check (pg_column_size(answer) <= 8192),
  created_at timestamptz not null default now(),
  primary key (owner, place, key)
);
create index upload_receipt_created on app.upload_receipt (created_at);
alter table app.upload_receipt enable row level security;
revoke all on app.upload_receipt from public, anon, authenticated, service_role;
grant select on app.upload_receipt to service_role;

create function app.upload_claim(p_owner text, p_place text, p_key uuid) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare r app.upload_receipt;
begin
  delete from app.upload_receipt where created_at < now() - interval '14 days';
  insert into app.upload_receipt as u (owner, place, key) values (p_owner, p_place, p_key)
    on conflict (owner, place, key) do update set tries = u.tries + 1, claimed_at = now()
      where u.answer is null and u.claimed_at < now() - interval '5 minutes'
    returning * into r;
  if found then return jsonb_build_object('state', 'new', 'try', r.tries); end if;
  select * into r from app.upload_receipt where owner = p_owner and place = p_place and key = p_key;
  if r.answer is null then return jsonb_build_object('state', 'busy'); end if;
  return jsonb_build_object('state', 'done', 'answer', r.answer);
end $$;
create function app.upload_done(p_owner text, p_place text, p_key uuid, p_answer jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v jsonb;
begin
  update app.upload_receipt set answer = coalesce(answer, p_answer) where owner = p_owner and place = p_place and key = p_key returning answer into v;
  return coalesce(v, p_answer);
end $$;
create function app.upload_release(p_owner text, p_place text, p_key uuid, p_try int) returns void language sql security definer set search_path = pg_catalog, pg_temp as $$
  delete from app.upload_receipt where owner = p_owner and place = p_place and key = p_key and answer is null and tries = p_try
$$;
revoke all on function app.upload_claim(text, text, uuid), app.upload_done(text, text, uuid, jsonb), app.upload_release(text, text, uuid, int) from public, anon, authenticated;
grant execute on function app.upload_claim(text, text, uuid), app.upload_done(text, text, uuid, jsonb), app.upload_release(text, text, uuid, int) to service_role;

-- ------------------------------------------------------------------ 1. this site's own part
create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- Is this stored file on a record already? A try whose answer was lost after the save is not a second save, and not a refusal.
create function app.upload_known(p_key text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select case split_part(p_key, '/', 1)
    when 'listing' then exists (select from app.listing_photo where storage_key = p_key or original_key = p_key)
    when 'attach' then exists (select from app.listing_attachment where storage_key = p_key)
    when 'handover' then exists (select from app.handover_photo where storage_key = p_key)
    when 'checkin' then exists (select from app.checkin_photo where storage_key = p_key)
    when 'evidence' then exists (select from app.claim_evidence where storage_key = p_key)
    when 'catalog' then exists (select from app.catalog_photo where storage_key = p_key)
    when 'id' then exists (select from app.id_check where p_key in (front_key, selfie_key))
    when 'shop' then exists (select from app.shop where p_key in (logo_key, banner_key))
    else false end $$;
revoke all on function app.upload_known(text) from public, anon, authenticated;
grant execute on function app.upload_known(text) to service_role;

-- Three photos go up at once, so they can arrive in another order. `picked` (when it was picked, from the device) puts a photo
-- before those picked later; a cover the lister chooses ends that for the listing. An older app sends no `picked`: last, as before.
alter table app.listing_photo add column picked bigint;
select pg_temp.patch_fn('app.api_photo_add(jsonb)'::regprocedure, 'declare l app.listing; n integer; v uuid;', 'declare l app.listing; n integer; v uuid; v_sort integer; v_picked bigint := case when p ->> ''picked'' ~ ''^[0-9]{1,15}$'' then (p ->> ''picked'')::bigint end;');
select pg_temp.patch_fn('app.api_photo_add(jsonb)'::regprocedure,
  $o$  insert into app.listing_photo (listing_id, sort, storage_key, content_type, bytes, alt) values (l.id, n, p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer, '') returning id into v;$o$,
  $n$  select min(sort) into v_sort from app.listing_photo where listing_id = l.id and picked > v_picked;
  if v_sort is null then select coalesce(max(sort) + 1, 0) into v_sort from app.listing_photo where listing_id = l.id;
  else update app.listing_photo set sort = sort + 1 where listing_id = l.id and sort >= v_sort; end if;
  insert into app.listing_photo (listing_id, sort, storage_key, content_type, bytes, alt, picked) values (l.id, v_sort, p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer, '', v_picked) returning id into v;$n$);
select pg_temp.patch_fn('app.api_photo_update(jsonb)'::regprocedure,
  $o$  update app.listing set updated_at = now() where id = v_listing;$o$,
  $n$  if p ? 'sort' then update app.listing_photo set picked = null where listing_id = v_listing and picked is not null; end if;
  update app.listing set updated_at = now() where id = v_listing;$n$);

update app.schema_marker set version = 192, applied_at = now();
