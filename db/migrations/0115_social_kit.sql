-- 0115: The social plan moves to the kit (almash REQ-008, REQ-078: "Don't rebuild a feature everywhere it has to be
-- used."). 0074 built it here; the same rules now live once in @almash/kit sql/social-plan.sql.tmpl (kit 0.43.0), copied
-- below unchanged, and Ajar only configures it: its settings (app.social_config), its four themes from the live
-- categories, places and pages (app.social_compose), Marketing's task and email notice and the audit row
-- (app.social_after), and who decided. Every row of app.social_post is copied to app.social_plan_post with its id,
-- state and link; nothing is lost. The kit adds a format and a time on each post and "write it again".
-- Backward compatible with the 0114 image: the gateway name social_generate and the door names social and
-- social_decide keep their names and answer the same shape.
-- To drop one release later: table app.social_post and function app.social_post_guard() (not read or written any more).

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- from @almash/kit sql/social-plan.sql.tmpl (kit 0.43.0, almash REQ-008, REQ-078): the monthly social content plan with
-- an approval queue, built once for every brand. On and after the plan day the daily job writes next month's posts for
-- each channel (a pillar, a format, the caption with its hashtags, the time and the page it links to). Staff edit, write
-- again, approve or set aside each draft. Nothing is marked posted that was not approved first: a trigger holds the rule
-- for every writer. Apply after alerts.sql.tmpl (app.todo).
--
-- The brand configures it, never forks it. Five hooks keep the same signatures and are replaced in the brand's migration:
--   app.social_config()                     the brand's settings as jsonb (on, channels, per_channel, plan_day,
--                                           post_time, hashtags, hashtag_channels, video_channels, role, path)
--   app.social_compose(seed, channel, month) one post's words (pillar, format, caption, path). The default rotates over
--                                           the rows of app.social_topic, which the brand seeds in its own voice.
--   app.social_actor()                      the signed-in staff id (default none)
--   app.social_who(staff uuid)              the name shown beside a decision (default none)
--   app.social_after(event, p)              'ready' (month, count), 'decided' (id, do, month), 'cleared' (month): the
--                                           brand's To do, notice, live update and audit. The default writes and closes
--                                           one app.todo per month. Its jsonb answer is merged into social_generate's.
-- A replaced hook keeps the grants below (create or replace keeps them). A brand whose web app reaches the database only
-- through its door may revoke the lot from service_role, as its security test pins.
-- Calls: app.social_generate(p) and app.social_plan_job() (tick), app.social_plan(p) (staff read),
-- app.social_decide(p) (staff do: save, regenerate, approve, reject, posted, approve_all) and app.social_approvals()
-- (the hub's approvals feed: add it to app.internal_approvals and route 'social_post' in app.internal_approval_decide).

create table app.social_topic (
  id       bigint generated always as identity primary key,
  pillar   text not null check (length(pillar) between 3 and 80),
  format   text not null default 'photo' check (format in ('photo', 'carousel', 'video')),
  caption  text not null check (length(caption) between 10 and 2000),
  path     text check (path ~ '^(/[A-Za-z0-9/_?=&.-]*|https://[^ ]+)$' and length(path) <= 300),
  sort     integer not null default 0,
  active   boolean not null default true
);

create table app.social_plan_post (
  id          uuid primary key default gen_random_uuid(),
  month       date not null check (extract(day from month) = 1),
  channel     text not null check (channel ~ '^[a-z]{1,20}$'),
  day         date not null,
  post_time   time not null default '18:00',
  seed        integer not null default 0,
  pillar      text not null check (length(pillar) between 3 and 80),
  format      text not null check (format in ('photo', 'carousel', 'video')),
  caption     text not null check (length(caption) between 10 and 2200),
  path        text check (path ~ '^(/[A-Za-z0-9/_?=&.-]*|https://[^ ]+)$' and length(path) <= 300),
  status      text not null default 'draft' check (status in ('draft', 'approved', 'rejected', 'posted')),
  decided_by  uuid,
  decided_at  timestamptz,
  posted_at   timestamptz,
  posted_url  text check (posted_url ~ '^https://' and length(posted_url) <= 300),
  created_at  timestamptz not null default now(),
  unique (month, channel, day),
  check (date_trunc('month', day)::date = month)
);
create index social_plan_post_status on app.social_plan_post (status, day);
alter table app.social_topic enable row level security;
alter table app.social_plan_post enable row level security;
revoke all on app.social_topic, app.social_plan_post from public, anon, authenticated;
revoke all on sequence app.social_topic_id_seq from public, anon, authenticated;

-- nothing is marked posted that was not approved first, whoever writes the row
create function app.social_plan_guard() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if new.status = 'posted' and old.status is distinct from 'posted' and old.status is distinct from 'approved' then
    raise exception 'Approve this post before it is marked as posted.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger social_plan_guard before update on app.social_plan_post for each row execute function app.social_plan_guard();

-- ------------------------------------------------------------------ hooks (the brand replaces these, same signatures)
create function app.social_config() returns jsonb language sql stable set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('on', true, 'channels', jsonb_build_array('instagram', 'facebook'), 'per_channel', 12, 'plan_day', 20,
    'post_time', '18:00', 'hashtags', '', 'hashtag_channels', jsonb_build_array('instagram', 'tiktok'), 'video_channels', jsonb_build_array('tiktok'),
    'role', 'admin', 'path', '/staff/social') $$;

create function app.social_actor() returns uuid language sql stable set search_path = pg_catalog, pg_temp as $$ select null::uuid $$;
create function app.social_who(p_staff uuid) returns text language sql stable set search_path = pg_catalog, pg_temp as $$ select null::text $$;

-- one post's words from a seed: the default rotates over the brand's topics; {month} and {year} name the plan month
create function app.social_compose(p_seed integer, p_channel text, p_month date) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_n integer; t record;
begin
  select count(*) into v_n from app.social_topic where active;
  if v_n = 0 then raise exception 'Add a social topic first.' using errcode = 'P0001'; end if;
  select * into t from app.social_topic where active order by sort, id offset (abs(p_seed) + extract(month from p_month)::integer) % v_n limit 1;
  return jsonb_build_object('pillar', t.pillar, 'format', t.format, 'path', t.path,
    'caption', replace(replace(t.caption, '{month}', to_char(p_month, 'FMMonth')), '{year}', to_char(p_month, 'YYYY')));
end $$;

create function app.social_after(p_event text, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_month date := (p ->> 'month')::date;
begin
  if p_event = 'ready' and not exists (select 1 from app.todo t where t.source = 'social:' || v_month and t.done_at is null) then
    insert into app.todo (title, due, priority, source)
    values ('Approve the social plan for ' || to_char(v_month, 'FMMonth YYYY') || ' (' || (p ->> 'count') || ' posts)', v_month - 3, 2, 'social:' || v_month);
  elsif p_event = 'cleared' then
    update app.todo set done_at = now() where source = 'social:' || v_month and done_at is null;
  end if;
  return '{}'::jsonb;
end $$;

-- ------------------------------------------------------------------ rules (the brand never replaces these)
-- the channel's rules on a composed post: video channels post video, hashtag channels end with the hashtags
create function app.social_dress(x jsonb, p_channel text, c jsonb) returns jsonb language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare v_tags text := btrim(coalesce(c ->> 'hashtags', '')); v_cap text := btrim(x ->> 'caption');
begin
  if coalesce(c -> 'hashtag_channels', '[]'::jsonb) ? p_channel and v_tags <> '' and position(v_tags in v_cap) = 0 then v_cap := v_cap || E'\n\n' || left(v_tags, 300); end if;
  return jsonb_build_object('pillar', left(x ->> 'pillar', 80), 'path', nullif(x ->> 'path', ''), 'caption', left(v_cap, 2200),
    'format', case when coalesce(c -> 'video_channels', '[]'::jsonb) ? p_channel then 'video' else coalesce(x ->> 'format', 'photo') end);
end $$;

-- Writes one month's drafts for every channel that has none, spread evenly over the month. Without p.month it writes
-- next month, and only on or after the plan day.
create function app.social_generate(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare c jsonb := app.social_config(); v_today date := (now() at time zone 'America/Toronto')::date; v_month date;
  v_n integer := least(greatest(coalesce((c ->> 'per_channel')::integer, 12), 1), 31); v_days integer; v_time time; ch text; i integer; v_made integer := 0; x jsonb;
begin
  begin v_month := date_trunc('month', nullif(p ->> 'month', '')::date)::date;
  exception when others then raise exception 'Choose a month.' using errcode = 'P0001'; end;
  if v_month is null then
    if extract(day from v_today) < least(greatest(coalesce((c ->> 'plan_day')::integer, 20), 1), 28) then return jsonb_build_object('created', 0); end if;
    v_month := (date_trunc('month', v_today) + interval '1 month')::date;
  end if;
  if not coalesce((c ->> 'on')::boolean, true) then return jsonb_build_object('created', 0, 'month', v_month); end if;
  begin v_time := coalesce(c ->> 'post_time', '18:00')::time; exception when others then v_time := '18:00'; end;
  v_days := extract(day from (v_month + interval '1 month - 1 day'))::integer;
  for ch in select distinct btrim(lower(e)) from jsonb_array_elements_text(coalesce(c -> 'channels', '[]'::jsonb)) e where btrim(lower(e)) ~ '^[a-z]{1,20}$' loop
    continue when exists (select 1 from app.social_plan_post s where s.month = v_month and s.channel = ch);
    for i in 0 .. v_n - 1 loop
      x := app.social_dress(app.social_compose(i, ch, v_month), ch, c);
      insert into app.social_plan_post (month, channel, day, post_time, seed, pillar, format, caption, path)
      values (v_month, ch, v_month + least((i * v_days) / v_n, v_days - 1), v_time, i, x ->> 'pillar', x ->> 'format', x ->> 'caption', x ->> 'path')
      on conflict do nothing;
      if found then v_made := v_made + 1; end if;
    end loop;
  end loop;
  if v_made > 0 then
    return jsonb_build_object('created', v_made, 'month', v_month) || coalesce(app.social_after('ready', jsonb_build_object('month', v_month, 'count', v_made)), '{}'::jsonb);
  end if;
  return jsonb_build_object('created', 0, 'month', v_month);
end $$;

create function app.social_plan_job() returns jsonb language sql security definer set search_path = pg_catalog, pg_temp as $$ select app.social_generate('{}'::jsonb) $$;

-- the staff page: one month (asked, else the first with drafts, else the latest), its counts and format mix, its posts
create function app.social_plan(p jsonb) returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_month date; v_now date := date_trunc('month', now() at time zone 'America/Toronto')::date;
begin
  begin v_month := date_trunc('month', nullif(p ->> 'month', '')::date)::date; exception when others then v_month := null; end;
  v_month := coalesce(v_month, (select min(s.month) from app.social_plan_post s where s.month >= v_now and s.status = 'draft'),
    (select max(s.month) from app.social_plan_post s), v_now);
  return jsonb_build_object('month', v_month,
    'months', (select coalesce(jsonb_agg(m order by m desc), '[]'::jsonb) from (select distinct s.month m from app.social_plan_post s) z),
    'counts', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select s.status, count(*) n from app.social_plan_post s where s.month = v_month group by 1) z),
    'formats', (select coalesce(jsonb_object_agg(format, n), '{}'::jsonb) from (select s.format, count(*) n from app.social_plan_post s where s.month = v_month group by 1) z),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'channel', s.channel, 'day', s.day, 'time', to_char(s.post_time, 'HH24:MI'), 'pillar', s.pillar,
        'theme', s.pillar, 'format', s.format, 'caption', s.caption, 'path', s.path, 'status', s.status, 'by', app.social_who(s.decided_by), 'decided_at', s.decided_at,
        'posted_at', s.posted_at, 'posted_url', s.posted_url) order by s.day, s.channel), '[]'::jsonb) from app.social_plan_post s where s.month = v_month));
end $$;

create function app.social_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare s app.social_plan_post; v_do text := coalesce(p ->> 'do', ''); x jsonb; v_seed integer; v_url text := nullif(btrim(coalesce(p ->> 'url', '')), ''); c jsonb;
begin
  begin select * into s from app.social_plan_post where id = (p ->> 'id')::uuid for update; exception when invalid_text_representation then s := null; end;
  if s.id is null then raise exception 'That post was not found.' using errcode = 'P0001'; end if;
  if v_do = 'save' then
    if s.status = 'posted' then raise exception 'This post is already out.' using errcode = 'P0001'; end if;
    if length(btrim(coalesce(p ->> 'caption', ''))) < 10 then raise exception 'Write the caption (at least a sentence).' using errcode = 'P0001'; end if;
    update app.social_plan_post set caption = left(btrim(p ->> 'caption'), 2200), status = 'draft', decided_by = null, decided_at = null where id = s.id;
  elsif v_do = 'regenerate' then
    if s.status not in ('draft', 'rejected') then raise exception 'Only a draft or a post set aside can be written again.' using errcode = 'P0001'; end if;
    c := app.social_config();
    -- the next seed whose words differ, so writing again always changes the post and keeps its day and channel
    for i in 1 .. 50 loop
      v_seed := s.seed + i;
      x := app.social_dress(app.social_compose(v_seed, s.channel, s.month), s.channel, c);
      exit when x ->> 'caption' is distinct from s.caption;
    end loop;
    update app.social_plan_post set seed = v_seed, pillar = x ->> 'pillar', format = x ->> 'format', caption = x ->> 'caption', path = x ->> 'path',
      status = 'draft', decided_by = null, decided_at = null where id = s.id;
  elsif v_do in ('approve', 'reject') then
    if s.status = 'posted' then raise exception 'This post is already out.' using errcode = 'P0001'; end if;
    update app.social_plan_post set status = case v_do when 'approve' then 'approved' else 'rejected' end, decided_by = app.social_actor(), decided_at = now() where id = s.id;
  elsif v_do = 'posted' then
    if s.status = 'posted' then raise exception 'This post is already marked as posted.' using errcode = 'P0001'; end if;
    if v_url is not null and (v_url !~ '^https://' or length(v_url) > 300) then raise exception 'Paste the full post address, starting with https://.' using errcode = 'P0001'; end if;
    update app.social_plan_post set status = 'posted', posted_at = now(), posted_url = v_url where id = s.id;
  elsif v_do = 'approve_all' then
    update app.social_plan_post set status = 'approved', decided_by = app.social_actor(), decided_at = now() where month = s.month and status = 'draft';
  else raise exception 'That action is not available.' using errcode = 'P0001';
  end if;
  perform app.social_after('decided', jsonb_build_object('id', s.id, 'do', v_do, 'month', s.month, 'channel', s.channel, 'day', s.day));
  if not exists (select 1 from app.social_plan_post x2 where x2.month = s.month and x2.status = 'draft') then
    perform app.social_after('cleared', jsonb_build_object('month', s.month));
  end if;
  return jsonb_build_object('id', s.id, 'do', v_do);
end $$;

-- the drafts as items of the hub's approvals feed (hub-bridge.sql.tmpl shape), decided in the hub as 'social_post:<id>'
create function app.social_approvals() returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(jsonb_agg(x order by x ->> 'raised_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('id', 'social_post:' || s.id, 'kind', 'social_post', 'title', initcap(s.channel) || ' post for ' || to_char(s.day, 'FMMon FMDD'),
             'detail', left(s.caption, 280), 'amount_cents', null, 'currency', null, 'money', false, 'decide', 'hub',
             'role', coalesce(app.social_config() ->> 'role', 'admin'), 'requested_by', 'Social plan',
             'url', coalesce(app.social_config() ->> 'path', '/staff/social') || '?month=' || s.month,
             'raised_at', s.created_at, 'due_at', (s.day + s.post_time) at time zone 'America/Toronto') x
      from app.social_plan_post s where s.status = 'draft' order by s.day limit 100) q $$;

revoke all on function app.social_plan_guard(), app.social_config(), app.social_actor(), app.social_who(uuid), app.social_compose(integer, text, date),
  app.social_after(text, jsonb), app.social_dress(jsonb, text, jsonb), app.social_generate(jsonb), app.social_plan_job(), app.social_plan(jsonb),
  app.social_decide(jsonb), app.social_approvals() from public, anon, authenticated;
grant select, insert, update on app.social_topic, app.social_plan_post to service_role;
grant usage on sequence app.social_topic_id_seq to service_role;
grant execute on function app.social_config(), app.social_actor(), app.social_who(uuid), app.social_compose(integer, text, date), app.social_after(text, jsonb), app.social_dress(jsonb, text, jsonb),
  app.social_generate(jsonb), app.social_plan_job(), app.social_plan(jsonb), app.social_decide(jsonb), app.social_approvals() to service_role;

-- ------------------------------------------------------------------ Ajar configures the kit
alter table app.social_plan_post add constraint social_plan_post_decided_by_fkey foreign key (decided_by) references app.staff (id) on delete set null;
create index social_plan_post_staff on app.social_plan_post (decided_by);

create or replace function app.social_config() returns jsonb language sql stable set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('social_on'), 'channels', coalesce(app.setting('social_channels'), '[]'::jsonb),
    'per_channel', coalesce(app.setting_int('social_posts_per_channel'), 12), 'plan_day', 20, 'post_time', '18:00',
    'hashtags', '#rentdontbuy #sharingeconomy #ajar', 'hashtag_channels', '["instagram", "tiktok"]'::jsonb, 'video_channels', '["tiktok"]'::jsonb,
    'role', 'marketing', 'path', '/staff/social') $$;

create or replace function app.social_actor() returns uuid language sql stable set search_path = app, pg_temp as $$ select app.me() $$;
create or replace function app.social_who(p_staff uuid) returns text language sql stable set search_path = app, pg_temp as $$ select st.name from app.staff st where st.id = p_staff $$;

-- The four themes of 0074: a category, a city, listers earn, and how it works or trust and safety or a pickup tip.
create or replace function app.social_compose(p_seed integer, p_channel text, p_month date) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare i integer := abs(p_seed); x jsonb; v_cats jsonb; v_places jsonb; v_theme text; v_cap text; v_path text; v_format text;
begin
  case i % 4
    when 0 then
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'examples', examples) order by sort), '[]') into v_cats from app.category where active;
      x := v_cats -> ((i / 4 + extract(month from p_month)::integer) % greatest(jsonb_array_length(v_cats), 1));
      v_theme := 'Category: ' || coalesce(x ->> 'name', 'Rent anything'); v_path := case when x is null then '/rent' else '/rent/' || (x ->> 'id') end; v_format := 'carousel';
      v_cap := 'Need it for a weekend, not forever? Rent ' || lower(coalesce(x ->> 'name', 'almost anything')) || ' from people near you' || coalesce(' (' || lower(x ->> 'examples') || ')', '') || '. Verified people, a deposit hold, photos at pickup and return.';
    when 1 then
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by population desc nulls last), '[]') into v_places from (select * from app.place where active and tier = 'single' order by population desc nulls last limit 12) z;
      x := v_places -> ((i / 4 + extract(month from p_month)::integer) % greatest(jsonb_array_length(v_places), 1));
      v_theme := 'City: ' || coalesce(x ->> 'name', 'Near you'); v_path := case when x is null then '/rent' else '/in/' || (x ->> 'id') end; v_format := 'photo';
      v_cap := coalesce(x ->> 'name', 'Your city') || ': tools, cameras, party gear and more to rent from your neighbours. See what is listed this week.';
    when 2 then
      v_theme := 'Listers: earn from what you own'; v_path := '/list-your-items'; v_format := 'photo';
      v_cap := 'That pressure washer, tent or camera sits unused most of the year. List it on Ajar in a few minutes, choose your price and your days, and get paid after each rental.';
    else
      v_theme := case (i / 4) % 3 when 0 then 'How it works' when 1 then 'Trust and safety' else 'Tips: a smooth pickup' end;
      v_path := case (i / 4) % 3 when 0 then '/how-it-works' when 1 then '/trust-and-safety' else '/guide' end; v_format := 'video';
      v_cap := case (i / 4) % 3 when 0 then 'How renting on Ajar works: find it, ask for your days, pay once the lister says yes, pick it up. The deposit hold is let go after the return.'
        when 1 then 'Both sides check the item with photos at pickup and at return, so there is a clear record if something goes wrong. That is how strangers rent with confidence.'
        else 'Pickup tip: go through the checklist together and take the photos it asks for. Two minutes at pickup saves a long talk at the return.' end;
  end case;
  return jsonb_build_object('pillar', v_theme, 'format', v_format, 'caption', v_cap, 'path', v_path);
end $$;

-- Marketing's task and the email notice the minute job sends (as in 0074), the audit row of every decision
create or replace function app.social_after(p_event text, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_month date := (p ->> 'month')::date;
begin
  if p_event = 'ready' then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('The social plan for ' || to_char(v_month, 'FMMonth YYYY') || ' is ready: approve or edit ' || (p ->> 'count') || ' posts', 2, 'system', 'social_plan', 'marketing', '/staff/social?month=' || v_month, 'social:' || v_month)
      on conflict (subject) where done_at is null do nothing;
    return jsonb_build_object('notices', jsonb_build_array(jsonb_build_object('code', 'staff_social_plan_ready', 'to', coalesce(nullif(app.staff_emails('marketing'), '[]'::jsonb), app.staff_emails('admin')),
      'data', jsonb_build_object('month', to_char(v_month, 'FMMonth YYYY'), 'month_date', v_month, 'count', (p ->> 'count')::integer))));
  elsif p_event = 'decided' then
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'social.' || (p ->> 'do'), p ->> 'id', jsonb_build_object('channel', p ->> 'channel', 'day', p ->> 'day'));
  elsif p_event = 'cleared' then
    update app.todo set done_at = now() where subject = 'social:' || v_month and done_at is null;
  end if;
  return '{}'::jsonb;
end $$;

-- every post of 0074, with its id, state, decision and link
insert into app.social_plan_post (id, month, channel, day, post_time, seed, pillar, format, caption, path, status, decided_by, decided_at, posted_at, posted_url, created_at)
select id, month, channel, day, '18:00', 0, theme, 'photo', caption, path, status, decided_by, decided_at, posted_at, posted_url, created_at from app.social_post
on conflict do nothing;
do $$ begin
  if (select count(*) from app.social_post) <> (select count(*) from app.social_plan_post p where exists (select 1 from app.social_post o where o.id = p.id)) then
    raise exception 'a social post of 0074 was not copied';
  end if;
end $$;

-- the gateway and door names of 0074 answer through the kit, with the same shape
create or replace function app.api_social_generate(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('notices', '[]'::jsonb) || app.social_generate(p) $$;
create or replace function app.d_social(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'marketing');
  return app.social_plan(p);
end $$;
create or replace function app.d_social_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'marketing');
  return jsonb_build_object('ok', true) || app.social_decide(p);
end $$;

-- the hub's approvals feed reads the kit's drafts (decided as before through staff_do social_decide)
select pg_temp.patch_fn('app.internal_approvals()'::regprocedure,
  $old$    select jsonb_build_object('id', 'social_post:' || s.id, 'kind', 'social_post', 'title', initcap(s.channel) || ' post for ' || to_char(s.day, 'FMMon FMDD'),
             'detail', left(s.caption, 280), 'amount_cents', null, 'currency', null, 'money', false, 'decide', 'hub', 'role', 'marketing', 'requested_by', 'Monthly plan',
             'url', '/staff/social', 'raised_at', s.created_at, 'due_at', (s.day::timestamp at time zone 'America/Toronto'))
      from app.social_post s where s.status = 'draft'$old$,
  $new$    select x from jsonb_array_elements(app.social_approvals()) x$new$);

-- the server reaches the plan only through the gateway and the door
revoke all on app.social_topic, app.social_plan_post from service_role;
revoke all on sequence app.social_topic_id_seq from service_role;
revoke all on function app.social_plan_guard(), app.social_config(), app.social_actor(), app.social_who(uuid), app.social_compose(integer, text, date),
  app.social_after(text, jsonb), app.social_dress(jsonb, text, jsonb), app.social_generate(jsonb), app.social_plan_job(), app.social_plan(jsonb),
  app.social_decide(jsonb), app.social_approvals() from public, anon, authenticated, service_role;
update app.schema_marker set version = 115, applied_at = now();
