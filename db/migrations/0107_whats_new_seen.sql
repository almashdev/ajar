-- 0107 REQ-055 (Almash): "What's new" pop-up for staff, once per person and release (from BuyBack 0074 and TokenRocket 0055).
-- The database keeps only who has seen which release; the words live in code (src/features/whats-new/notes.ts). The kit whatsnew module draws the pop-up.
create table app.staff_release_seen (
  staff_id uuid not null references app.staff (id) on delete cascade,
  release  text not null check (release ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
  seen_at  timestamptz not null default now(),
  primary key (staff_id, release)
);
alter table app.staff_release_seen enable row level security;
revoke all on app.staff_release_seen from public, anon, authenticated, service_role;

create function app.d_release_seen(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('seen', coalesce((select jsonb_agg(release order by release) from app.staff_release_seen where staff_id = app.me()), '[]'::jsonb))
$$;
create function app.d_release_seen_mark(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if coalesce(p ->> 'release', '') !~ '^[a-z0-9][a-z0-9_-]{0,31}$' then raise exception 'That release name is not valid.' using errcode = 'P0001'; end if;
  insert into app.staff_release_seen (staff_id, release) values (app.me(), p ->> 'release') on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.d_release_seen(jsonb), app.d_release_seen_mark(jsonb) from public, anon, authenticated;
grant execute on function app.d_release_seen(jsonb), app.d_release_seen_mark(jsonb) to service_role;
insert into app.door_allow (call, name) values ('staff_read', 'release_seen'), ('staff_do', 'release_seen_mark');
update app.schema_marker set version = 107, applied_at = now();
