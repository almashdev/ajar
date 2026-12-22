-- REQ-112 Lens (0118, kit 0.46.0): Marketing watches a live visitor, Support may not, a signed-in member keeps clicks only, browser roles reach nothing.
select test.suite('lens');
insert into app.staff (id, email, name, role) values
  ('00000000-0000-4000-8000-0000000001e1', 'lens-mkt@example.test', 'Lena Marketing', 'marketing'),
  ('00000000-0000-4000-8000-0000000001e2', 'lens-sup@example.test', 'Omar Support', 'support');
set role service_role;
select app.lens_ingest('{"sid": "10000000-0000-4000-8000-0000000001e1", "pv": "20000000-0000-4000-8000-0000000001e1", "visitor": "vkey-lens-0001", "path": "/cars-for-rent", "dev": "phone", "vw": 390, "vh": 800, "dh": 2400, "start": true, "channel": "perplexity", "grp": "ai", "clicks": [{"k": "d", "x": 300, "y": 900, "sel": "div.card"}]}');
select app.lens_ingest('{"sid": "10000000-0000-4000-8000-0000000001e2", "pv": "20000000-0000-4000-8000-0000000001e2", "visitor": "vkey-lens-0002", "signed_in": true, "path": "/cars-for-rent", "dev": "phone", "z": "H4sIADBHJmsC/7PJKMnNsbNJyk+ptLMpsPPItNEvsLPRh/D1wZIAgWAo9CMAAAA="}');
select test.eq('Marketing sees the AI visit in the overview', (select (x ->> 'sessions')::int from jsonb_array_elements(app.lens_read('00000000-0000-4000-8000-0000000001e1', 'aal2', 'lens_overview', '{}') -> 'channels') x where x ->> 'channel' = 'perplexity'), 1);
select test.eq('Marketing may watch a live visitor', (app.lens_do('00000000-0000-4000-8000-0000000001e1', 'aal2', 'lens_watch', '{"session": "10000000-0000-4000-8000-0000000001e1"}') ->> 'ok')::boolean, true);
select test.throws('Support has no Lens', $$select app.lens_read('00000000-0000-4000-8000-0000000001e2', 'aal2', 'lens_live', '{}')$$, 'You do not have access');
select test.throws('a signed-in member is never watched', $$select app.lens_do('00000000-0000-4000-8000-0000000001e1', 'aal2', 'lens_watch', '{"session": "10000000-0000-4000-8000-0000000001e2"}')$$, 'signed in');
reset role;
select test.eq('a signed-in member has no page copy', (select count(*) from app.lens_recording where session_id = '10000000-0000-4000-8000-0000000001e2'), 0::bigint);
select test.eq('the watch is in the audit log', (select count(*) from app.audit_log where action = 'lens_watch'), 1::bigint);
select test.eq('browser roles cannot call the recorder', has_function_privilege('anon', 'app.lens_ingest(jsonb)', 'execute'), false);
select test.throws('Marketing without the second step has no Lens', $$select app.lens_read('00000000-0000-4000-8000-0000000001e1', 'aal1', 'lens_overview', '{}')$$, 'second step');
