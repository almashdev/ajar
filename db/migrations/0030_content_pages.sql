-- R2 content (YP-17): Admin writes custom pages, blog posts and FAQ answers, and edits the header and footer links, all
-- in the database. A page or post goes live at its publish time with a meta title and description (a page without a
-- description cannot be published), lands in the sitemap and is sent to IndexNow by the next tick.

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

create table app.content (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('page', 'post', 'faq')),
  slug             text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  title            text not null check (length(btrim(title)) between 3 and 140),
  body             text not null default '' check (length(body) <= 40000),
  meta_title       text check (meta_title is null or length(meta_title) between 20 and 60),
  meta_description text check (meta_description is null or length(meta_description) between 70 and 160),
  image_key        text check (image_key is null or image_key ~ '^listing/[a-z0-9/_.-]+$|^shop/[a-z0-9/_.-]+$'),
  status           text not null default 'draft' check (status in ('draft', 'published')),
  publish_at       timestamptz,
  sort             integer not null default 100,
  indexnow_at      timestamptz,
  created_by       uuid references app.staff (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (kind, slug),
  -- a page or a post goes out only with its search snippet; an FAQ answer needs its answer
  check (status = 'draft' or (kind = 'faq' and length(btrim(body)) >= 10) or (kind <> 'faq' and meta_description is not null and meta_title is not null and length(btrim(body)) >= 40))
);
create index content_created_by on app.content (created_by);
create index content_live on app.content (kind, publish_at desc) where status = 'published';
create trigger content_touch before update on app.content for each row execute function app.touch_updated();
create table app.nav_link (
  id     uuid primary key default gen_random_uuid(),
  area   text not null check (area in ('header', 'footer')),
  label  text not null check (length(btrim(label)) between 2 and 40),
  href   text not null check (href ~ '^/[a-z0-9/_-]*$' or href ~ '^https://[a-z0-9.-]+(/[A-Za-z0-9/_.-]*)?$'),
  sort   integer not null default 100,
  active boolean not null default true
);

create function app.content_path(c app.content) returns text language sql immutable as $$
  select case c.kind when 'post' then '/blog/' || c.slug when 'page' then '/pages/' || c.slug else '/faq' end $$;
create function app.content_live(c app.content) returns boolean language sql stable as $$ select c.status = 'published' and coalesce(c.publish_at, c.created_at) <= now() $$;
create function app.api_content_get(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('kind', c.kind, 'slug', c.slug, 'title', c.title, 'body', c.body, 'meta_title', c.meta_title, 'meta_description', c.meta_description, 'image', c.image_key,
      'published_at', coalesce(c.publish_at, c.created_at), 'updated_at', c.updated_at, 'path', app.content_path(c))
    from app.content c where c.kind = p ->> 'kind' and c.slug = p ->> 'slug' and app.content_live(c) $$;
create function app.api_content_list(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'title', c.title, 'summary', coalesce(c.meta_description, left(c.body, 160)), 'body', case when c.kind = 'faq' then c.body end, 'image', c.image_key,
      'published_at', coalesce(c.publish_at, c.created_at), 'updated_at', c.updated_at, 'path', app.content_path(c)) order by case when c.kind = 'faq' then c.sort end, coalesce(c.publish_at, c.created_at) desc), '[]'::jsonb)
    from app.content c where c.kind = p ->> 'kind' and app.content_live(c) $$;
create function app.api_content_pages(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('path', app.content_path(c), 'lastmod', c.updated_at) order by c.kind, c.slug), '[]'::jsonb) from app.content c where c.kind <> 'faq' and app.content_live(c) $$;
-- The tick: pages and posts whose publish time came are sent to IndexNow once (the blog index with them).
create function app.api_tick_content(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.content c set indexnow_at = now() where c.indexnow_at is null and app.content_live(c) returning app.content_path(c) as path, c.kind),
  q as (insert into app.indexnow_queue (path) select path from u union select '/blog' from u where kind = 'post' returning 1)
  select jsonb_build_object('queued', (select count(*) from q)) $$;
-- Every page reads the header and footer links with the boot.
select pg_temp.patch_fn('app.api_site_boot(jsonb)'::regprocedure, $o$    'sig', (select coalesce(max(version), 0) from app.live_topic where topic = 'listings')) $o$,
  $n$    'nav', (select coalesce(jsonb_agg(jsonb_build_object('area', area, 'label', label, 'href', href) order by area, sort, label), '[]'::jsonb) from app.nav_link where active),
    'sig', (select coalesce(max(version), 0) from app.live_topic where topic = 'listings')) $n$);

-- Admin
create function app.d_content(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'slug', c.slug, 'title', c.title, 'status', c.status, 'publish_at', c.publish_at, 'updated_at', c.updated_at,
        'live', app.content_live(c), 'path', app.content_path(c)) order by c.updated_at desc), '[]'::jsonb) from app.content c where p ->> 'kind' is null or c.kind = p ->> 'kind'),
    'one', (select to_jsonb(c) from app.content c where c.id = app.uuid_of(p, 'id')),
    'nav', (select coalesce(jsonb_agg(to_jsonb(n) order by n.area, n.sort, n.label), '[]'::jsonb) from app.nav_link n)) $$;
create function app.d_content_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := app.uuid_of(p, 'id'); c app.content; v_slug text := lower(btrim(coalesce(p ->> 'slug', ''))); v_status text := coalesce(nullif(p ->> 'status', ''), 'draft');
  v_at timestamptz := nullif(p ->> 'publish_at', '')::timestamptz;
begin
  if coalesce((p ->> 'remove')::boolean, false) then delete from app.content where id = v_id; return jsonb_build_object('ok', true); end if;
  if v_slug = '' then v_slug := left(trim(both '-' from regexp_replace(lower(coalesce(p ->> 'title', '')), '[^a-z0-9]+', '-', 'g')), 80); end if;
  if v_status = 'published' and coalesce(p ->> 'kind', (select kind from app.content where id = v_id)) <> 'faq' and coalesce(btrim(p ->> 'meta_description'), '') = '' then
    raise exception 'Write the meta description (70 to 160 characters) before publishing.' using errcode = 'P0001';
  end if;
  if app.has_contact(coalesce(p ->> 'body', '')) and position('ajar.rent' in coalesce(p ->> 'body', '')) = 0 then raise exception 'Keep phone numbers and emails out of the text. Link to the contact page instead.' using errcode = 'P0001'; end if;
  if v_id is null then
    insert into app.content (kind, slug, title, body, meta_title, meta_description, image_key, status, publish_at, sort, created_by)
      values (p ->> 'kind', v_slug, btrim(p ->> 'title'), coalesce(p ->> 'body', ''), nullif(btrim(p ->> 'meta_title'), ''), nullif(btrim(p ->> 'meta_description'), ''), nullif(p ->> 'image_key', ''), v_status, coalesce(v_at, now()),
              coalesce(nullif(p ->> 'sort', '')::integer, 100), app.me()) returning * into c;
  else
    update app.content set slug = v_slug, title = btrim(p ->> 'title'), body = coalesce(p ->> 'body', ''), meta_title = nullif(btrim(p ->> 'meta_title'), ''), meta_description = nullif(btrim(p ->> 'meta_description'), ''),
      image_key = nullif(p ->> 'image_key', ''), status = v_status, publish_at = coalesce(v_at, publish_at, now()), sort = coalesce(nullif(p ->> 'sort', '')::integer, sort), indexnow_at = null where id = v_id returning * into c;
    if c.id is null then raise exception 'That page was not found.' using errcode = 'P0001'; end if;
  end if;
  return jsonb_build_object('id', c.id, 'path', app.content_path(c), 'live', app.content_live(c));
exception
  when check_violation then raise exception 'Check the page: a title of 3 to 140 characters, an address of letters, numbers and dashes, a meta title of 20 to 60 characters and a description of 70 to 160 before publishing, and at least a few sentences of text.' using errcode = 'P0001';
  when unique_violation then raise exception 'Another page already uses that address. Change it.' using errcode = 'P0001';
  when invalid_text_representation or invalid_datetime_format then raise exception 'Choose the publish date and time from the picker.' using errcode = 'P0001';
end $$;
create function app.d_nav_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := app.uuid_of(p, 'id');
begin
  if coalesce((p ->> 'remove')::boolean, false) then delete from app.nav_link where id = v_id; return jsonb_build_object('ok', true); end if;
  if v_id is null then insert into app.nav_link (area, label, href, sort) values (coalesce(p ->> 'area', 'footer'), btrim(p ->> 'label'), btrim(p ->> 'href'), coalesce(nullif(p ->> 'sort', '')::integer, 100)) returning id into v_id;
  else update app.nav_link set area = coalesce(p ->> 'area', area), label = btrim(p ->> 'label'), href = btrim(p ->> 'href'), sort = coalesce(nullif(p ->> 'sort', '')::integer, sort) where id = v_id; end if;
  perform app.live_bump(array['listings']);
  return jsonb_build_object('id', v_id);
exception when check_violation then raise exception 'A link needs a label of 2 to 40 characters and an address that starts with / or https://.' using errcode = 'P0001';
end $$;

-- First answers in the FAQ that Admin can edit (the fixed ones about fees, deposits and privacy stay in the page).
insert into app.content (kind, slug, title, body, status, sort) values
  ('faq', 'cancel-a-rental', 'How do I cancel a rental?', 'Open the rental from your account and choose Cancel. Before it is confirmed nothing is charged. Once it is confirmed, the page shows what comes back to your card before you confirm: all of it when you cancel early enough, part of the rental price when it is close to pickup.', 'published', 10),
  ('faq', 'sign-the-rental-terms', 'Why do I sign the rental terms?', 'Every rental has one short agreement: Ajar''s rules for both sides and the lister''s own terms as they were when you booked. You sign it on the same page where you pay, and a signed copy is sent to you and the lister.', 'published', 20),
  ('faq', 'shop-page', 'What is a shop page?', 'Each lister can have a shop page with their name, a short introduction, the area they rent from, every item they list and their reviews. It never shows their phone, email or address.', 'published', 30);

insert into app.api_allow (name) select unnest(array['content_get', 'content_list', 'content_pages', 'tick_content']);
insert into app.door_allow (call, name) values ('admin_read', 'content'), ('admin_do', 'content_save'), ('admin_do', 'nav_set');
select app.posture(array['content', 'nav_link']);
update app.schema_marker set version = 30, applied_at = now();
