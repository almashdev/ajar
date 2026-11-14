-- User guides and the staff training academy (kit/learn, kit 0.1.5). After platform.sql.tmpl. Brand neutral.
--
-- GUIDES: one guide per portal (staff, admin, a customer portal...), each a list of sections. The text lives in the
-- repository (docs/guides/src/*.md, built to docs/guides/content/*.json) and reaches the database only through a
-- generated content migration that calls app.learn_seed: the repository is the source of truth, so a guide is never
-- edited here.
-- ACADEMY: paths per staff role, each an ordered list of sections; a section has lessons (scenes read in order) and a
-- quiz of at least 5 questions. A quiz passes at the pass mark (8000 basis points, 80%, by default); a passed section
-- opens the next one on the path; retries are kept. Optional gate (off by default): on, a staff member who has not
-- passed every path of their role opens only the academy and the guide. An Admin edits sections, lessons and questions
-- in the portal (the edit is kept when the next content migration runs) and sees everyone's progress.
--
-- Placeholders (filled by `almash-learn sql` from learn.config.json):
--   app.staff   the staff table, with id uuid, name text and role text (app.staff from platform.sql.tmpl)
--   s.active  a condition on alias s: the staff member may sign in (s.active)
--   (s.owner or s.role = 'admin')   a condition on alias s: an administrator ((s.owner or s.role = 'admin'))
-- The server role reads the tables (unless learn.config.json sets sql.tableSelect false); every write goes through a function below. Answers to quiz questions never leave
-- the database except to an administrator.

create table app.learn_setting (
  id         boolean primary key default true check (id),
  pass_bps   integer not null default 8000 check (pass_bps between 5000 and 10000),
  gate       boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references app.staff (id) on delete set null
);
create index learn_setting_updated_by on app.learn_setting (updated_by);
insert into app.learn_setting (id) values (true);

create table app.guide (
  portal   text primary key check (portal ~ '^[a-z][a-z0-9_-]{1,39}$'),
  title    text not null check (length(btrim(title)) between 1 and 120),
  blurb    text not null default '' check (length(blurb) <= 400),
  audience text[] not null default '{staff}',
  sort     integer not null default 0,
  seeded_at timestamptz not null default now()
);
comment on table app.guide is 'A user guide per portal (kit learn). audience: staff roles that read it, staff for every staff member, public for anyone.';

create table app.guide_section (
  id      uuid primary key default gen_random_uuid(),
  portal  text not null references app.guide (portal) on delete cascade,
  sort    integer not null,
  slug    text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,60}$'),
  kind    text not null default 'chapter' check (kind in ('start', 'chapter', 'reference')),
  title   text not null check (length(btrim(title)) between 1 and 120),
  blurb   text not null default '' check (length(blurb) <= 400),
  body_md text not null default '' check (length(body_md) <= 200000),
  html    text not null default '',
  unique (portal, slug),
  unique (portal, sort)
);

create table app.academy_path (
  code  text primary key check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  title text not null check (length(btrim(title)) between 1 and 100),
  blurb text not null default '' check (length(blurb) <= 400),
  roles text[] not null default '{}',
  sort  integer not null default 0
);
comment on table app.academy_path is 'An academy path (kit learn): the staff roles that take it and, in app.academy_path_section, its sections in order.';

create table app.academy_section (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  title      text not null check (length(btrim(title)) between 1 and 100),
  blurb      text not null default '' check (length(blurb) <= 400),
  seeded_at  timestamptz not null default now(),
  edited_at  timestamptz,
  edited_by  uuid references app.staff (id) on delete set null
);
create index academy_section_edited_by on app.academy_section (edited_by);
comment on column app.academy_section.edited_by is 'Set when an Admin edits the section in the portal: the next content migration then keeps its lessons and questions.';

create table app.academy_path_section (
  path_code  text not null references app.academy_path (code) on delete cascade,
  section_id uuid not null references app.academy_section (id) on delete cascade,
  sort       integer not null,
  primary key (path_code, section_id),
  unique (path_code, sort)
);
create index academy_path_section_section on app.academy_path_section (section_id);

create table app.academy_lesson (
  id         uuid primary key default gen_random_uuid(),
  section_id uuid not null references app.academy_section (id) on delete cascade,
  sort       integer not null,
  title      text not null check (length(btrim(title)) between 1 and 100),
  scenes     jsonb not null default '[]'::jsonb check (jsonb_typeof(scenes) = 'array'),
  unique (section_id, sort)
);
comment on column app.academy_lesson.scenes is 'Scenes in order, each {caption, say?, points?: [text], image?: {src, alt}}.';

create table app.academy_question (
  id         uuid primary key default gen_random_uuid(),
  section_id uuid not null references app.academy_section (id) on delete cascade,
  sort       integer not null,
  prompt     text not null check (length(btrim(prompt)) between 1 and 400),
  options    jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6),
  answer     integer not null check (answer >= 0),
  explain    text not null default '' check (length(explain) <= 600),
  unique (section_id, sort),
  check (answer < jsonb_array_length(options))
);

create table app.academy_lesson_view (
  staff_id  uuid not null references app.staff (id) on delete cascade,
  lesson_id uuid not null references app.academy_lesson (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (staff_id, lesson_id)
);
create index academy_lesson_view_lesson on app.academy_lesson_view (lesson_id);

create table app.academy_attempt (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references app.staff (id) on delete cascade,
  section_id uuid not null references app.academy_section (id) on delete cascade,
  correct    integer not null check (correct >= 0),
  total      integer not null check (total > 0 and correct <= total),
  score_bps  integer not null check (score_bps between 0 and 10000),
  passed     boolean not null,
  answers    jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index academy_attempt_staff on app.academy_attempt (staff_id, section_id, created_at desc);
create index academy_attempt_section on app.academy_attempt (section_id);

-- ------------------------------------------------------------------------------------------------ who is asking
create function app.learn_role(p_staff uuid) returns text
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v text;
begin
  select s.role into v from app.staff s where s.id = p_staff and s.active;
  if v is null then raise exception 'Sign in again to continue.' using errcode = '42501'; end if;
  return v;
end $$;

create function app.learn_is_admin(p_staff uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce((select (s.owner or s.role = 'admin') from app.staff s where s.id = p_staff and s.active), false)
$$;

-- The status of every section on the paths of one person: passed, open (the first not yet passed of a path) or locked.
create function app.learn_status(p_staff uuid) returns table (path_code text, section_id uuid, sort integer, status text, best_bps integer)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  with best as (
    select a.section_id, max(a.score_bps) as best_bps, bool_or(a.passed) as passed
      from app.academy_attempt a where a.staff_id = p_staff group by a.section_id
  ), ordered as (
    select ps.path_code, ps.section_id, ps.sort, coalesce(b.passed, false) as passed, b.best_bps,
           bool_and(coalesce(b.passed, false)) over (partition by ps.path_code order by ps.sort rows between unbounded preceding and 1 preceding) as before_passed
      from app.academy_path_section ps left join best b on b.section_id = ps.section_id
  )
  select o.path_code, o.section_id, o.sort,
         case when o.passed then 'passed' when coalesce(o.before_passed, true) or app.learn_is_admin(p_staff) then 'open' else 'locked' end,
         o.best_bps
    from ordered o
$$;

-- ------------------------------------------------------------------------------------------------ reads
-- The guides a staff member reads: their role's, every staff guide, and all of them for an administrator.
create function app.learn_guides(p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_role text := app.learn_role(p_staff); v_admin boolean := app.learn_is_admin(p_staff);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('portal', g.portal, 'title', g.title, 'blurb', g.blurb, 'sections',
             coalesce((select jsonb_agg(jsonb_build_object('slug', s.slug, 'kind', s.kind, 'title', s.title, 'blurb', s.blurb, 'html', s.html) order by s.sort)
                         from app.guide_section s where s.portal = g.portal), '[]'::jsonb)) order by g.sort, g.portal)
      from app.guide g
     where v_admin or g.audience && array['staff', v_role]), '[]'::jsonb);
end $$;

-- A guide anyone may read (audience public), for a customer portal's help page. Null when there is none.
create function app.learn_guide_public(p_portal text) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('portal', g.portal, 'title', g.title, 'blurb', g.blurb, 'sections',
           coalesce((select jsonb_agg(jsonb_build_object('slug', s.slug, 'kind', s.kind, 'title', s.title, 'blurb', s.blurb, 'html', s.html) order by s.sort)
                       from app.guide_section s where s.portal = g.portal), '[]'::jsonb))
    from app.guide g where g.portal = p_portal and 'public' = any (g.audience)
$$;

-- The academy home of one person: their paths with each section's status, the pass mark and the gate.
create function app.learn_home(p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_role text := app.learn_role(p_staff); v_admin boolean := app.learn_is_admin(p_staff); v_set app.learn_setting;
begin
  select * into v_set from app.learn_setting where id;
  return jsonb_build_object('pass_bps', v_set.pass_bps, 'gate', v_set.gate, 'admin', v_admin, 'role', v_role,
    'paths', coalesce((
      select jsonb_agg(jsonb_build_object('code', p.code, 'title', p.title, 'blurb', p.blurb, 'mine', v_role = any (p.roles),
               'sections', coalesce((
                 select jsonb_agg(jsonb_build_object('slug', s.slug, 'title', s.title, 'blurb', s.blurb, 'status', st.status, 'best_bps', st.best_bps,
                          'lessons', (select count(*) from app.academy_lesson l where l.section_id = s.id),
                          'questions', (select count(*) from app.academy_question q where q.section_id = s.id)) order by st.sort)
                   from app.learn_status(p_staff) st join app.academy_section s on s.id = st.section_id
                  where st.path_code = p.code), '[]'::jsonb)) order by p.sort, p.code)
        from app.academy_path p
       where v_admin or v_role = any (p.roles)), '[]'::jsonb));
end $$;

-- The status of one section for one person: passed or open on any of their paths wins; locked otherwise.
create function app.learn_section_status(p_staff uuid, p_section uuid) returns text
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select case when app.learn_is_admin(p_staff) then coalesce(min(st.status) filter (where st.status = 'passed'), 'open')
              else coalesce(min(st.status) filter (where st.status = 'passed'), min(st.status) filter (where st.status = 'open'), 'locked') end
    from app.learn_status(p_staff) st join app.academy_path p on p.code = st.path_code
   where st.section_id = p_section and (app.learn_is_admin(p_staff) or app.learn_role(p_staff) = any (p.roles))
$$;

-- One section to study: its lessons and the quiz without the answers. A locked section is refused.
create function app.learn_section(p_staff uuid, p_slug text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_sec app.academy_section; v_status text; v_pass integer;
begin
  perform app.learn_role(p_staff);
  select * into v_sec from app.academy_section where slug = p_slug;
  if v_sec.id is null then raise exception 'That section does not exist.' using errcode = 'P0001'; end if;
  v_status := app.learn_section_status(p_staff, v_sec.id);
  if v_status = 'locked' then raise exception 'This section opens once you pass the one before it.' using errcode = 'P0001'; end if;
  select pass_bps into v_pass from app.learn_setting where id;
  return jsonb_build_object('slug', v_sec.slug, 'title', v_sec.title, 'blurb', v_sec.blurb, 'status', v_status, 'pass_bps', v_pass,
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'title', l.title, 'scenes', l.scenes,
                 'seen', exists (select 1 from app.academy_lesson_view v where v.staff_id = p_staff and v.lesson_id = l.id)) order by l.sort)
                 from app.academy_lesson l where l.section_id = v_sec.id), '[]'::jsonb),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'prompt', q.prompt, 'options', q.options) order by q.sort)
                 from app.academy_question q where q.section_id = v_sec.id), '[]'::jsonb),
    'last', (select jsonb_build_object('score_bps', a.score_bps, 'passed', a.passed, 'at', a.created_at, 'correct', a.correct, 'total', a.total,
                      'results', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'right', (a.answers ->> (q.n - 1)::integer)::integer = q.answer, 'explain', q.explain) order by q.n), '[]'::jsonb)
                                    from (select x.*, row_number() over (order by x.sort) as n from app.academy_question x where x.section_id = v_sec.id) q))
               from app.academy_attempt a where a.staff_id = p_staff and a.section_id = v_sec.id order by a.created_at desc limit 1));
end $$;

-- The gate: on, and the person is not an administrator, and some section of their role's paths is not passed yet.
create function app.learn_gate(p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare v_gate boolean; v_role text := app.learn_role(p_staff);
begin
  select gate into v_gate from app.learn_setting where id;
  return jsonb_build_object('gate', v_gate, 'blocked', v_gate and not app.learn_is_admin(p_staff) and exists (
    select 1 from app.academy_path p join app.academy_path_section ps on ps.path_code = p.code
     where v_role = any (p.roles)
       and not exists (select 1 from app.academy_attempt a where a.staff_id = p_staff and a.section_id = ps.section_id and a.passed)));
end $$;

-- ------------------------------------------------------------------------------------------------ the learner's writes
create function app.learn_lesson_seen(p_staff uuid, p_lesson uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_section uuid;
begin
  perform app.learn_role(p_staff);
  select section_id into v_section from app.academy_lesson where id = p_lesson;
  if v_section is null then raise exception 'That lesson does not exist.' using errcode = 'P0001'; end if;
  if app.learn_section_status(p_staff, v_section) = 'locked' then raise exception 'This section opens once you pass the one before it.' using errcode = 'P0001'; end if;
  insert into app.academy_lesson_view (staff_id, lesson_id) values (p_staff, p_lesson) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- A quiz attempt: p_answers is {"answers": [the chosen option of each question, in the quiz's order]} (an object, so every
-- driver sends it as jsonb). Graded here, never by the browser.
create function app.learn_attempt(p_staff uuid, p_slug text, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_sec app.academy_section; v_total integer; v_correct integer; v_pass integer; v_bps integer; v_results jsonb; v_ans jsonb := p_answers -> 'answers';
begin
  perform app.learn_role(p_staff);
  select * into v_sec from app.academy_section where slug = p_slug;
  if v_sec.id is null then raise exception 'That section does not exist.' using errcode = 'P0001'; end if;
  if app.learn_section_status(p_staff, v_sec.id) = 'locked' then raise exception 'This section opens once you pass the one before it.' using errcode = 'P0001'; end if;
  select count(*) into v_total from app.academy_question where section_id = v_sec.id;
  if v_total = 0 then raise exception 'This section has no quiz yet.' using errcode = 'P0001'; end if;
  if jsonb_typeof(v_ans) is distinct from 'array' or jsonb_array_length(v_ans) <> v_total
     or exists (select 1 from jsonb_array_elements(v_ans) e where jsonb_typeof(e) <> 'number') then
    raise exception 'Answer every question, then send your answers.' using errcode = 'P0001';
  end if;
  with q as (select q.id, q.answer, q.explain, row_number() over (order by q.sort) - 1 as i from app.academy_question q where q.section_id = v_sec.id)
  select count(*) filter (where (v_ans ->> q.i::integer)::integer = q.answer),
         jsonb_agg(jsonb_build_object('id', q.id, 'right', (v_ans ->> q.i::integer)::integer = q.answer, 'explain', q.explain) order by q.i)
    into v_correct, v_results from q;
  select pass_bps into v_pass from app.learn_setting where id;
  v_bps := (v_correct * 10000) / v_total;
  insert into app.academy_attempt (staff_id, section_id, correct, total, score_bps, passed, answers)
  values (p_staff, v_sec.id, v_correct, v_total, v_bps, v_bps >= v_pass, v_ans);
  return jsonb_build_object('correct', v_correct, 'total', v_total, 'score_bps', v_bps, 'pass_bps', v_pass, 'passed', v_bps >= v_pass, 'results', v_results);
end $$;

-- ------------------------------------------------------------------------------------------------ administrators
create function app.learn_admin(p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not app.learn_is_admin(p_staff) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'settings', (select jsonb_build_object('pass_bps', pass_bps, 'gate', gate, 'updated_at', updated_at) from app.learn_setting where id),
    'paths', coalesce((select jsonb_agg(jsonb_build_object('code', p.code, 'title', p.title, 'blurb', p.blurb, 'roles', to_jsonb(p.roles),
               'sections', coalesce((select jsonb_agg(s.slug order by ps.sort) from app.academy_path_section ps join app.academy_section s on s.id = ps.section_id where ps.path_code = p.code), '[]'::jsonb)) order by p.sort, p.code)
               from app.academy_path p), '[]'::jsonb),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('slug', s.slug, 'title', s.title, 'blurb', s.blurb, 'edited', s.edited_at is not null, 'edited_at', s.edited_at,
               'lessons', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'sort', l.sort, 'title', l.title, 'scenes', l.scenes) order by l.sort) from app.academy_lesson l where l.section_id = s.id), '[]'::jsonb),
               'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'sort', q.sort, 'prompt', q.prompt, 'options', q.options, 'answer', q.answer, 'explain', q.explain) order by q.sort) from app.academy_question q where q.section_id = s.id), '[]'::jsonb)) order by s.slug)
               from app.academy_section s where exists (select 1 from app.academy_path_section ps where ps.section_id = s.id)), '[]'::jsonb),
    'progress', coalesce((select jsonb_agg(r order by r ->> 'name') from (
               select jsonb_build_object('staff_id', s.id, 'name', s.name, 'role', s.role,
                        'total', (select count(distinct ps.section_id) from app.academy_path p join app.academy_path_section ps on ps.path_code = p.code where s.role = any (p.roles)),
                        'passed', (select count(distinct ps.section_id) from app.academy_path p join app.academy_path_section ps on ps.path_code = p.code
                                    where s.role = any (p.roles) and exists (select 1 from app.academy_attempt a where a.staff_id = s.id and a.section_id = ps.section_id and a.passed)),
                        'attempts', (select count(*) from app.academy_attempt a where a.staff_id = s.id),
                        'last_at', (select max(a.created_at) from app.academy_attempt a where a.staff_id = s.id)) as r
                 from app.staff s where s.active) x), '[]'::jsonb));
end $$;

create function app.learn_check_scenes(p jsonb) returns jsonb
language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) = 0 then raise exception 'A lesson needs at least one scene.' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements(p) e where jsonb_typeof(e) <> 'object' or length(btrim(coalesce(e ->> 'caption', ''))) = 0) then
    raise exception 'Every scene needs a caption.' using errcode = 'P0001';
  end if;
  return p;
end $$;

-- One edit by an administrator: p.op is settings, section, lesson, question, question_add or question_delete.
create function app.learn_admin_save(p_staff uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_op text := p ->> 'op'; v_sec uuid; v_n integer; v_opts jsonb;
begin
  if not app.learn_is_admin(p_staff) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  if v_op = 'settings' then
    if coalesce((p ->> 'pass_bps')::integer, -1) not between 5000 and 10000 then raise exception 'The pass mark is between 50%% and 100%%.' using errcode = 'P0001'; end if;
    update app.learn_setting set pass_bps = (p ->> 'pass_bps')::integer, gate = coalesce((p ->> 'gate')::boolean, false), updated_at = now(), updated_by = p_staff where id;
    return jsonb_build_object('ok', true);
  end if;
  if v_op in ('question', 'question_add') then
    v_opts := (select coalesce(jsonb_agg(to_jsonb(btrim(e))), '[]'::jsonb) from jsonb_array_elements_text(coalesce(p -> 'options', '[]'::jsonb)) e where btrim(e) <> '');
    if jsonb_array_length(v_opts) not between 2 and 6 then raise exception 'A question has 2 to 6 options.' using errcode = 'P0001'; end if;
    if coalesce((p ->> 'answer')::integer, -1) not between 0 and jsonb_array_length(v_opts) - 1 then raise exception 'Choose which option is right.' using errcode = 'P0001'; end if;
    if length(btrim(coalesce(p ->> 'prompt', ''))) = 0 then raise exception 'Write the question.' using errcode = 'P0001'; end if;
  end if;
  case v_op
    when 'section' then
      update app.academy_section set title = btrim(p ->> 'title'), blurb = coalesce(btrim(p ->> 'blurb'), ''), edited_at = now(), edited_by = p_staff
       where slug = p ->> 'slug' returning id into v_sec;
    when 'lesson' then
      update app.academy_lesson set title = btrim(p ->> 'title'), scenes = app.learn_check_scenes(p -> 'scenes')
       where id = (p ->> 'id')::uuid returning section_id into v_sec;
    when 'question' then
      update app.academy_question set prompt = btrim(p ->> 'prompt'), options = v_opts, answer = (p ->> 'answer')::integer, explain = coalesce(btrim(p ->> 'explain'), '')
       where id = (p ->> 'id')::uuid returning section_id into v_sec;
    when 'question_add' then
      select id into v_sec from app.academy_section where slug = p ->> 'slug';
      if v_sec is not null then
        insert into app.academy_question (section_id, sort, prompt, options, answer, explain)
        values (v_sec, coalesce((select max(sort) + 1 from app.academy_question where section_id = v_sec), 0), btrim(p ->> 'prompt'), v_opts, (p ->> 'answer')::integer, coalesce(btrim(p ->> 'explain'), ''));
      end if;
    when 'question_delete' then
      select section_id into v_sec from app.academy_question where id = (p ->> 'id')::uuid;
      if v_sec is not null then
        select count(*) into v_n from app.academy_question where section_id = v_sec;
        if v_n <= 5 then raise exception 'A quiz keeps at least 5 questions: add one before you delete this one.' using errcode = 'P0001'; end if;
        delete from app.academy_question where id = (p ->> 'id')::uuid;
      end if;
    else raise exception 'Unknown change.' using errcode = 'P0001';
  end case;
  if v_sec is null then raise exception 'That item no longer exists.' using errcode = 'P0001'; end if;
  update app.academy_section set edited_at = now(), edited_by = p_staff where id = v_sec;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------------------------------------------ content migrations
-- The whole content of the repository (almash-learn migration): guides replace what is there; academy paths and their
-- order are replaced; a section an Admin edited keeps its lessons and questions, every other one takes the repository's.
create function app.learn_seed(p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare g jsonb; s jsonb; v_sec uuid; v_kept text[] := '{}'; v_i integer;
begin
  delete from app.guide where portal not in (select x ->> 'portal' from jsonb_array_elements(coalesce(p -> 'guides', '[]'::jsonb)) x);
  for g in select * from jsonb_array_elements(coalesce(p -> 'guides', '[]'::jsonb)) loop
    insert into app.guide (portal, title, blurb, audience, sort, seeded_at)
    values (g ->> 'portal', g ->> 'title', coalesce(g ->> 'blurb', ''), array(select jsonb_array_elements_text(coalesce(g -> 'audience', '["staff"]'::jsonb))), coalesce((g ->> 'sort')::integer, 0), now())
    on conflict (portal) do update set title = excluded.title, blurb = excluded.blurb, audience = excluded.audience, sort = excluded.sort, seeded_at = now();
    delete from app.guide_section where portal = g ->> 'portal';
    insert into app.guide_section (portal, sort, slug, kind, title, blurb, body_md, html)
    select g ->> 'portal', (x.n - 1)::integer, x.e ->> 'slug', coalesce(x.e ->> 'kind', 'chapter'), x.e ->> 'title', coalesce(x.e ->> 'blurb', ''), coalesce(x.e ->> 'body_md', ''), coalesce(x.e ->> 'html', '')
      from jsonb_array_elements(coalesce(g -> 'sections', '[]'::jsonb)) with ordinality x(e, n);
  end loop;

  for s in select * from jsonb_array_elements(coalesce(p #> '{academy,sections}', '[]'::jsonb)) loop
    if jsonb_array_length(coalesce(s -> 'questions', '[]'::jsonb)) < 5 then
      raise exception 'Academy section % has fewer than 5 questions.', s ->> 'slug' using errcode = 'P0001';
    end if;
    insert into app.academy_section (slug, title, blurb, seeded_at) values (s ->> 'slug', s ->> 'title', coalesce(s ->> 'blurb', ''), now())
    on conflict (slug) do update set seeded_at = now(),
      title = case when app.academy_section.edited_at is null then excluded.title else app.academy_section.title end,
      blurb = case when app.academy_section.edited_at is null then excluded.blurb else app.academy_section.blurb end
    returning id into v_sec;
    if (select edited_at from app.academy_section where id = v_sec) is not null then v_kept := v_kept || (s ->> 'slug'); continue; end if;
    v_i := 0;
    delete from app.academy_lesson where section_id = v_sec and sort >= jsonb_array_length(coalesce(s -> 'lessons', '[]'::jsonb));
    insert into app.academy_lesson (section_id, sort, title, scenes)
    select v_sec, (x.n - 1)::integer, x.e ->> 'title', app.learn_check_scenes(coalesce(x.e -> 'scenes', '[]'::jsonb))
      from jsonb_array_elements(coalesce(s -> 'lessons', '[]'::jsonb)) with ordinality x(e, n)
    on conflict (section_id, sort) do update set title = excluded.title, scenes = excluded.scenes;
    delete from app.academy_question where section_id = v_sec and sort >= jsonb_array_length(s -> 'questions');
    insert into app.academy_question (section_id, sort, prompt, options, answer, explain)
    select v_sec, (x.n - 1)::integer, x.e ->> 'prompt', x.e -> 'options', (x.e ->> 'answer')::integer, coalesce(x.e ->> 'explain', '')
      from jsonb_array_elements(s -> 'questions') with ordinality x(e, n)
    on conflict (section_id, sort) do update set prompt = excluded.prompt, options = excluded.options, answer = excluded.answer, explain = excluded.explain;
  end loop;

  delete from app.academy_path where code not in (select x ->> 'code' from jsonb_array_elements(coalesce(p #> '{academy,paths}', '[]'::jsonb)) x);
  for g in select * from jsonb_array_elements(coalesce(p #> '{academy,paths}', '[]'::jsonb)) loop
    insert into app.academy_path (code, title, blurb, roles, sort)
    values (g ->> 'code', g ->> 'title', coalesce(g ->> 'blurb', ''), array(select jsonb_array_elements_text(coalesce(g -> 'roles', '[]'::jsonb))), coalesce((g ->> 'sort')::integer, 0))
    on conflict (code) do update set title = excluded.title, blurb = excluded.blurb, roles = excluded.roles, sort = excluded.sort;
    delete from app.academy_path_section where path_code = g ->> 'code';
    insert into app.academy_path_section (path_code, section_id, sort)
    select g ->> 'code', sec.id, (x.n - 1)::integer
      from jsonb_array_elements_text(coalesce(g -> 'sections', '[]'::jsonb)) with ordinality x(slug, n)
      join app.academy_section sec on sec.slug = x.slug;
  end loop;
  return jsonb_build_object('guides', (select count(*) from app.guide), 'sections', (select count(*) from app.academy_section), 'kept_edited', to_jsonb(v_kept));
end $$;

-- ------------------------------------------------------------------------------------------------ grants
do $$
declare t text;
begin
  foreach t in array array['learn_setting', 'guide', 'guide_section', 'academy_path', 'academy_section', 'academy_path_section', 'academy_lesson', 'academy_question', 'academy_lesson_view', 'academy_attempt'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', t);
  end loop;
end $$;
revoke all on function app.learn_role(uuid), app.learn_is_admin(uuid), app.learn_status(uuid), app.learn_guides(uuid), app.learn_guide_public(text), app.learn_home(uuid),
  app.learn_section_status(uuid, uuid), app.learn_section(uuid, text), app.learn_gate(uuid), app.learn_lesson_seen(uuid, uuid), app.learn_attempt(uuid, text, jsonb),
  app.learn_admin(uuid), app.learn_check_scenes(jsonb), app.learn_admin_save(uuid, jsonb), app.learn_seed(jsonb) from public, anon, authenticated;
grant execute on function app.learn_role(uuid), app.learn_is_admin(uuid), app.learn_status(uuid), app.learn_guides(uuid), app.learn_guide_public(text), app.learn_home(uuid),
  app.learn_section_status(uuid, uuid), app.learn_section(uuid, text), app.learn_gate(uuid), app.learn_lesson_seen(uuid, uuid), app.learn_attempt(uuid, text, jsonb),
  app.learn_admin(uuid), app.learn_check_scenes(jsonb), app.learn_admin_save(uuid, jsonb), app.learn_seed(jsonb) to service_role;

-- The one entry to the learn functions for the server role (app.learn(name, arguments)): the app.learn_* functions
-- lose their direct grant, as every other function of this database is reached through a pinned entry.
create function app.learn(p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  case p_name
    when 'learn_guides' then return app.learn_guides((p ->> 'p_staff')::uuid);
    when 'learn_guide_public' then return app.learn_guide_public(p ->> 'p_portal');
    when 'learn_home' then return app.learn_home((p ->> 'p_staff')::uuid);
    when 'learn_section' then return app.learn_section((p ->> 'p_staff')::uuid, p ->> 'p_slug');
    when 'learn_attempt' then return app.learn_attempt((p ->> 'p_staff')::uuid, p ->> 'p_slug', p -> 'p_answers');
    when 'learn_lesson_seen' then return app.learn_lesson_seen((p ->> 'p_staff')::uuid, (p ->> 'p_lesson')::uuid);
    when 'learn_gate' then return app.learn_gate((p ->> 'p_staff')::uuid);
    when 'learn_is_admin' then return to_jsonb(app.learn_is_admin((p ->> 'p_staff')::uuid));
    when 'learn_admin' then return app.learn_admin((p ->> 'p_staff')::uuid);
    when 'learn_admin_save' then return app.learn_admin_save((p ->> 'p_staff')::uuid, p -> 'p');
    else raise exception 'That action is not available.' using errcode = '42883';
  end case;
end $$;
revoke all on function app.learn(text, jsonb) from public, anon, authenticated;
grant execute on function app.learn(text, jsonb) to service_role;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like 'learn\_%' loop
    execute format('revoke execute on function %s from service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 23, applied_at = now();
