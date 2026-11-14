-- kit learn: guides by audience, academy paths per role, sections open in order, quizzes graded here, the gate, Admin edits.
select test.suite('kit learn');
select test.mk_staff('LearnAdmin', 'admin'), test.mk_staff('LearnSales', 'sales'), test.mk_staff('LearnCrew', 'crew');

create temp table lq (n int primary key, prompt text);
insert into lq select n, 'Question ' || n from generate_series(1, 5) n;
create function pg_temp.quiz() returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('prompt', prompt, 'options', '["Right", "Wrong"]'::jsonb, 'answer', 0, 'explain', 'Because.') order by n) from lq $$;

select test.throws('a section with fewer than 5 questions is refused', $$select app.learn_seed(jsonb_build_object('academy', jsonb_build_object('sections',
  jsonb_build_array(jsonb_build_object('slug', 'short', 'title', 'Short', 'lessons', '[]'::jsonb, 'questions', '[]'::jsonb)))))$$, 'fewer than 5');

select test.eq('the seed loads guides and sections', app.learn_seed(jsonb_build_object(
  'guides', jsonb_build_array(
    jsonb_build_object('portal', 'staff', 'title', 'Staff guide', 'audience', '["staff"]'::jsonb, 'sections', '[{"slug": "start", "kind": "start", "title": "Start", "body_md": "Press **Save**.", "html": "<p>Press <b>Save</b>.</p>"}]'::jsonb),
    jsonb_build_object('portal', 'admin', 'title', 'Admin guide', 'audience', '["admin"]'::jsonb, 'sections', '[]'::jsonb),
    jsonb_build_object('portal', 'customer', 'title', 'Customer guide', 'audience', '["public"]'::jsonb, 'sections', '[]'::jsonb)),
  'academy', jsonb_build_object(
    'paths', '[{"code": "sales", "title": "Sales", "roles": ["sales"], "sections": ["one", "two"]}]'::jsonb,
    'sections', jsonb_build_array(
      jsonb_build_object('slug', 'one', 'title', 'One', 'lessons', '[{"title": "First", "scenes": [{"caption": "Hello"}]}]'::jsonb, 'questions', pg_temp.quiz()),
      jsonb_build_object('slug', 'two', 'title', 'Two', 'lessons', '[]'::jsonb, 'questions', pg_temp.quiz()))))) ->> 'guides', '3');

select test.eq('a staff member reads the staff guide only', (select string_agg(x ->> 'portal', ',') from jsonb_array_elements(app.learn_guides(test.id('staff:LearnSales'))) x), 'staff');
select test.eq('an administrator reads every guide', jsonb_array_length(app.learn_guides(test.id('staff:LearnAdmin'))), 3);
select test.eq('a public guide is readable without a staff member', app.learn_guide_public('customer') ->> 'title', 'Customer guide');
select test.eq('a staff guide is not public', app.learn_guide_public('staff'), null::jsonb);
select test.throws('an unknown person reads nothing', $$select app.learn_guides(gen_random_uuid())$$, 'Sign in again');

select test.eq('sales sees the sales path, first section open, second locked',
  (select string_agg(s ->> 'status', ',') from jsonb_array_elements(app.learn_home(test.id('staff:LearnSales')) #> '{paths,0,sections}') s), 'open,locked');
select test.eq('crew has no path', jsonb_array_length(app.learn_home(test.id('staff:LearnCrew')) -> 'paths'), 0);
select test.throws('a locked section cannot be opened', $$select app.learn_section(test.id('staff:LearnSales'), 'two')$$, 'opens once you pass');
select test.ok('the quiz has no answers in it', app.learn_section(test.id('staff:LearnSales'), 'one') #> '{questions,0,answer}' is null);
select test.throws('every question must be answered', $$select app.learn_attempt(test.id('staff:LearnSales'), 'one', '{"answers": [0, 0]}')$$, 'Answer every question');

update app.learn_setting set gate = true;
select test.eq('the gate holds a person who has not passed', app.learn_gate(test.id('staff:LearnSales')) ->> 'blocked', 'true');
select test.eq('the gate never holds an administrator', app.learn_gate(test.id('staff:LearnAdmin')) ->> 'blocked', 'false');
select test.eq('3 of 5 is 60%: not passed', app.learn_attempt(test.id('staff:LearnSales'), 'one', '{"answers": [0, 0, 0, 1, 1]}') ->> 'passed', 'false');
select test.eq('4 of 5 is 80%: passed', app.learn_attempt(test.id('staff:LearnSales'), 'one', '{"answers": [0, 0, 0, 0, 1]}') ->> 'score_bps', '8000');
select test.eq('retries are kept', (select count(*) from app.academy_attempt where staff_id = test.id('staff:LearnSales')), 2::bigint);
select test.eq('passing opens the next section', (select string_agg(s ->> 'status', ',') from jsonb_array_elements(app.learn_home(test.id('staff:LearnSales')) #> '{paths,0,sections}') s), 'passed,open');
select test.lives('a lesson is marked seen', $$select app.learn_lesson_seen(test.id('staff:LearnSales'), (select id from app.academy_lesson limit 1))$$);
select test.eq('all five right passes the second', app.learn_attempt(test.id('staff:LearnSales'), 'two', '{"answers": [0, 0, 0, 0, 0]}') ->> 'passed', 'true');
select test.eq('every section passed: the gate lets the person through', app.learn_gate(test.id('staff:LearnSales')) ->> 'blocked', 'false');
update app.learn_setting set gate = false;

select test.throws('only an administrator edits', $$select app.learn_admin_save(test.id('staff:LearnSales'), '{"op": "settings", "pass_bps": 9000}')$$, 'administrators');
select test.throws('only an administrator reads the answers', $$select app.learn_admin(test.id('staff:LearnSales'))$$, 'administrators');
select test.throws('the pass mark stays between 50% and 100%', $$select app.learn_admin_save(test.id('staff:LearnAdmin'), '{"op": "settings", "pass_bps": 4000}')$$, 'between 50%');
select test.lives('an administrator sets the pass mark', $$select app.learn_admin_save(test.id('staff:LearnAdmin'), '{"op": "settings", "pass_bps": 9000, "gate": false}')$$);
select test.throws('a quiz keeps at least 5 questions', $$select app.learn_admin_save(test.id('staff:LearnAdmin'), jsonb_build_object('op', 'question_delete', 'id', (select id from app.academy_question order by sort limit 1)))$$, 'at least 5');
select test.lives('an administrator edits a question', $$select app.learn_admin_save(test.id('staff:LearnAdmin'), jsonb_build_object('op', 'question', 'id',
  (select q.id from app.academy_question q join app.academy_section s on s.id = q.section_id where s.slug = 'one' and q.sort = 0), 'prompt', 'Edited', 'options', '["A", "B", "C"]'::jsonb, 'answer', 2))$$);
select test.throws('the right option must be one of the options', $$select app.learn_admin_save(test.id('staff:LearnAdmin'), jsonb_build_object('op', 'question', 'id',
  (select id from app.academy_question limit 1), 'prompt', 'X', 'options', '["A", "B"]'::jsonb, 'answer', 5))$$, 'Choose which option');
select test.eq('the next content migration keeps an edited section', app.learn_seed(jsonb_build_object('academy', jsonb_build_object(
  'paths', '[{"code": "sales", "title": "Sales", "roles": ["sales"], "sections": ["one", "two"]}]'::jsonb,
  'sections', jsonb_build_array(jsonb_build_object('slug', 'one', 'title', 'One', 'lessons', '[]'::jsonb, 'questions', pg_temp.quiz()),
                                jsonb_build_object('slug', 'two', 'title', 'Two again', 'lessons', '[]'::jsonb, 'questions', pg_temp.quiz()))))) ->> 'kept_edited', '["one"]');
select test.eq('the edit survived', (select q.prompt from app.academy_question q join app.academy_section s on s.id = q.section_id where s.slug = 'one' and q.sort = 0), 'Edited');
select test.eq('a section nobody edited took the new text', (select title from app.academy_section where slug = 'two'), 'Two again');
select test.eq('guides not in the content are removed', (select count(*) from app.guide), 0::bigint);
select test.eq('Admin progress lists the person and what they passed', (select x ->> 'passed' from jsonb_array_elements(app.learn_admin(test.id('staff:LearnAdmin')) -> 'progress') x where x ->> 'name' = 'LearnSales'), '2');

set role service_role;
select test.throws('the server role cannot write an attempt directly', $$insert into app.academy_attempt (staff_id, section_id, correct, total, score_bps, passed) values (gen_random_uuid(), gen_random_uuid(), 1, 1, 10000, true)$$, 'permission denied');
reset role;
