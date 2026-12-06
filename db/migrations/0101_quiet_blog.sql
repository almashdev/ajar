-- 0101 The quiet blog at /notes (kit 0.13 blog module, sql/blog.sql.tmpl, changed for Ajar below). REQ-085.
-- Posts are public text read by the server through the gateway: three api_ functions on the allow-list, no table grant, no policy,
-- nothing for the browser roles. Starting posts come from src/features/notes/seeds.ts on the tick. Changed for Ajar: names
-- note_post / api_note_list / api_note_get / api_note_save, each taking and returning jsonb like the rest of the gateway.

create table app.note_post (
  slug         text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 80),
  title        text not null check (length(title) between 10 and 120),
  description  text not null check (length(description) between 40 and 200),
  body_md      text not null check (length(body_md) between 1000 and 20000),
  topic_id     text not null,
  persona_id   text not null,
  tags         text[] not null default '{}',
  status       text not null default 'draft' check (status in ('draft', 'published')),
  links        text[] not null default '{}',
  source       text not null check (source in ('seed', 'pipeline')),
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (status = 'draft' or published_at is not null)
);
create index note_post_published on app.note_post (published_at desc) where status = 'published';
alter table app.note_post enable row level security;
revoke all on app.note_post from public, anon, authenticated, service_role;
comment on table app.note_post is 'REQ-085: the quiet blog at /notes. Written by app.api_note_save only.';

-- every post (the website filters by status; a draft is an unpublished post)
create function app.api_note_list(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(n) order by n.published_at desc nulls last, n.slug), '[]'::jsonb) from app.note_post n $$;
create function app.api_note_get(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select to_jsonb(n) from app.note_post n where n.slug = p ->> 'slug' $$;
create function app.api_note_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.note_post as b (slug, title, description, body_md, topic_id, persona_id, tags, status, links, source, published_at)
  values (p ->> 'slug', p ->> 'title', p ->> 'description', p ->> 'body_md', p ->> 'topic_id', p ->> 'persona_id',
          coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'tags', '[]'::jsonb))), '{}'),
          coalesce(p ->> 'status', 'draft'),
          coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'links', '[]'::jsonb))), '{}'),
          p ->> 'source', (p ->> 'published_at')::timestamptz)
  on conflict (slug) do update set title = excluded.title, description = excluded.description, body_md = excluded.body_md, tags = excluded.tags,
    status = excluded.status, links = excluded.links, published_at = coalesce(b.published_at, excluded.published_at), updated_at = now();
  return jsonb_build_object('slug', p ->> 'slug');
end $$;
do $$
declare f text;
begin
  foreach f in array array['app.api_note_list(jsonb)', 'app.api_note_get(jsonb)', 'app.api_note_save(jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
insert into app.api_allow (name) values ('note_list'), ('note_get'), ('note_save');

update app.schema_marker set version = 101, applied_at = now();
