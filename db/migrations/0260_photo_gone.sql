-- 0260 (almash REQ-149, REQ-031): a photo that is no longer on the shop's website is forgotten, and a later read does not bring it back.
-- The server tells what the website really answered (src/server/shop-photo.ts). Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_photo_gone.sql
create table app.photo_bad (
  url text primary key check (length(url) <= 600),
  gone smallint not null default 0, refused smallint not null default 0,
  first_at timestamptz not null default now(), last_at timestamptz not null default now(),
  dropped_at timestamptz
);
comment on table app.photo_bad is 'Addresses of shop photos that gave no picture: how often, and when we stopped using them. A good answer clears the row';
alter table app.photo_bad enable row level security;
revoke all on app.photo_bad from public, anon, authenticated;
grant select on app.photo_bad to service_role;

-- "gone" (404 or 410) twice, or no picture six times over three days; one count in six hours, so one bad evening is one count.
-- After 60 days an address may try again: a website can bring a photo back.
create function app.api_source_photo_answer(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_url text := p ->> 'url'; v_answer text := p ->> 'answer'; r app.photo_bad; v_n integer := 0;
begin
  if v_url is null or length(v_url) > 600 or v_answer is null or v_answer not in ('ok', 'gone', 'refused') then return jsonb_build_object('dropped', 0); end if;
  delete from app.photo_bad where dropped_at < now() - interval '60 days' or (dropped_at is null and last_at < now() - interval '60 days');
  if v_answer = 'ok' then delete from app.photo_bad where url = v_url; return jsonb_build_object('dropped', 0); end if;
  insert into app.photo_bad as b (url, gone, refused) values (v_url, (v_answer = 'gone')::int, (v_answer = 'refused')::int)
    on conflict (url) do update set gone = b.gone + excluded.gone, refused = b.refused + excluded.refused, last_at = now()
      where b.dropped_at is null and b.last_at < now() - interval '6 hours'
    returning * into r;
  if r.gone >= 2 or (r.gone + r.refused >= 6 and r.first_at < now() - interval '3 days') then
    update app.photo_bad set dropped_at = now() where url = v_url;
    update app.source_item set photos = array_remove(photos, v_url), photo_url = case when array_remove(photos, v_url) = '{}' then null else photo_url end where photos @> array[v_url];
    get diagnostics v_n = row_count;
  end if;
  return jsonb_build_object('dropped', v_n);
end $$;
revoke all on function app.api_source_photo_answer(jsonb) from public, anon, authenticated;
grant execute on function app.api_source_photo_answer(jsonb) to service_role;
insert into app.api_allow (name) values ('source_photo_answer');

-- whatever saves an item's photos, an address we stopped using stays out
create function app.source_item_photos_kept() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if exists (select 1 from app.photo_bad b where b.url = any (new.photos) and b.dropped_at is not null) then
    new.photos := array(select u.url from unnest(new.photos) with ordinality u(url, n) where not exists (select 1 from app.photo_bad b where b.url = u.url and b.dropped_at is not null) order by u.n);
    if new.photos = '{}' then new.photo_url := null; end if;
  end if;
  return new;
end $$;
revoke all on function app.source_item_photos_kept() from public, anon, authenticated, service_role;
create trigger source_item_photos_kept before insert or update of photos on app.source_item for each row when (new.photos <> '{}') execute function app.source_item_photos_kept();

update app.schema_marker set version = 260, applied_at = now();
