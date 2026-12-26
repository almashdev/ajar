-- 0207: one search for the desk and each person's sort of each list (almash REQ-112; reference platform REQ-1053 and REQ-1336).
-- The first part is @almash/kit sql/list-sorts.sql.tmpl as it is.
-- The sort each person chose for each list (kit list, REQ-112; reference platform REQ-1336). Apply after platform.sql.tmpl.
-- No placeholders. p_person is the id of the signed-in person, which the server reads from the session, never from the browser.
create table app.list_sort (
  person text not null check (char_length(person) between 1 and 80),
  list   text not null check (list ~ '^[a-z0-9-]{2,60}$'),
  sort   text not null check (sort in ('newest', 'oldest', 'az', 'usual')),
  at     timestamptz not null default now(),
  primary key (person, list)
);
alter table app.list_sort enable row level security;
revoke all on app.list_sort from public, anon, authenticated, service_role;
grant select on app.list_sort to service_role;

create function app.list_sorts(p_person text) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_object_agg(list, sort), '{}'::jsonb) from app.list_sort where person = p_person $$;

-- At most 300 lists a person: a new one past that takes the place of the oldest.
create function app.list_sort_save(p_person text, p_list text, p_sort text) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  insert into app.list_sort (person, list, sort) values (p_person, p_list, p_sort)
    on conflict (person, list) do update set sort = excluded.sort, at = now();
  delete from app.list_sort where person = p_person and list in
    (select list from app.list_sort where person = p_person order by at desc, list offset 300);
end $$;

revoke all on function app.list_sorts(text), app.list_sort_save(text, text, text) from public, anon, authenticated;
grant execute on function app.list_sorts(text), app.list_sort_save(text, text, text) to service_role;

-- ================================================================ one search
-- Is this desk open to the person asking (the door's two rules: the role, and what an Admin turned off for one person)?
create function app.desk_open(p_name text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select (current_setting('app.staff_role', true) = 'admin' or not exists (select 1 from app.door_role r where r.name = p_name and not current_setting('app.staff_role', true) = any (r.roles)))
     and not exists (select 1 from app.door_area d join app.staff_permission x on x.area = d.area and x.staff_id = app.me() and x.level = 'none' where d.name = p_name) $$;

-- A rental, an account, a lead, a listing, a claim or a sale by its number, a name, an email address or the end of a phone number: at most
-- six of each, newest first, and only from the desks this person opens.
create function app.d_desk_search(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_q text := left(btrim(coalesce(p ->> 'q', '')), 60); v_like text; v_digits text; v jsonb := '[]'::jsonb;
begin
  if length(v_q) < 2 then return v; end if;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_digits := case when v_q ~ '^[0-9 ()+.-]+$' and length(regexp_replace(v_q, '\D', '', 'g')) >= 4 then '%' || regexp_replace(v_q, '\D', '', 'g') end;
  if app.desk_open('requests') then
    v := v || coalesce((select jsonb_agg(jsonb_build_object('kind', 'rental', 'title', x.number || ', ' || x.title, 'detail', x.renter || ' from ' || x.lister, 'status', x.status, 'url', '/staff/requests/' || x.id) order by x.created_at desc)
      from (select r.id, r.number, r.status, r.created_at, l.title, a.name as renter, b.name as lister from app.rent_request r join app.listing l on l.id = r.listing_id join app.account a on a.id = r.renter_id join app.account b on b.id = r.lister_id
        where r.number ilike v_like or l.title ilike v_like or a.name ilike v_like or b.name ilike v_like or a.email ilike v_like or b.email ilike v_like or a.phone like v_digits or b.phone like v_digits order by r.created_at desc limit 6) x), '[]'::jsonb);
  end if;
  if app.desk_open('accounts') then
    v := v || coalesce((select jsonb_agg(jsonb_build_object('kind', 'account', 'title', x.name, 'detail', x.email, 'url', '/staff/accounts/' || x.id) order by x.created_at desc)
      from (select * from app.account a where a.deleted_at is null and (a.name ilike v_like or a.email ilike v_like or a.phone like v_digits) order by a.created_at desc limit 6) x), '[]'::jsonb);
  end if;
  if app.desk_open('leads') then
    v := v || coalesce((select jsonb_agg(jsonb_build_object('kind', 'lead', 'title', coalesce(nullif(x.name, ''), x.email, x.phone, 'No name'), 'detail', left(coalesce(x.message, x.path), 90), 'status', x.status, 'url', '/staff/leads/' || x.id) order by x.created_at desc)
      from (select * from app.lead l where l.status not in ('spam', 'merged') and app.lead_seen(l.owner_id) and (l.name ilike v_like or l.email ilike v_like or l.phone like v_digits) order by l.created_at desc limit 6) x), '[]'::jsonb);
  end if;
  if app.desk_open('claims') then
    v := v || coalesce((select jsonb_agg(jsonb_build_object('kind', 'claim', 'title', x.number || ', ' || x.title, 'detail', 'Rental ' || x.rental, 'status', x.status, 'url', '/staff/claims/' || x.id) order by x.created_at desc)
      from (select c.id, c.number, c.status, c.created_at, r.number as rental, l.title from app.claim c join app.rent_request r on r.id = c.request_id join app.listing l on l.id = r.listing_id join app.account a on a.id = r.renter_id join app.account b on b.id = r.lister_id
        where c.number ilike v_like or r.number ilike v_like or a.name ilike v_like or b.name ilike v_like order by c.created_at desc limit 6) x), '[]'::jsonb);
  end if;
  if app.desk_open('listings') then
    v := v || coalesce((select jsonb_agg(jsonb_build_object('kind', 'listing', 'title', x.title, 'detail', x.name, 'status', x.status, 'url', case when x.status = 'published' then '/listing/' || x.slug else '/staff/listings?status=' || x.status || '#l-' || x.id end) order by x.updated_at desc)
      from (select l.id, l.title, l.slug, l.status, l.updated_at, a.name from app.listing l join app.account a on a.id = l.account_id where l.title ilike v_like order by l.updated_at desc limit 6) x), '[]'::jsonb);
  end if;
  return v;
end $$;
revoke all on function app.desk_open(text), app.d_desk_search(jsonb) from public, anon, authenticated;
grant execute on function app.desk_open(text), app.d_desk_search(jsonb) to service_role;
insert into app.door_allow (call, name) values ('staff_read', 'desk_search');
update app.schema_marker set version = 207, applied_at = now();
