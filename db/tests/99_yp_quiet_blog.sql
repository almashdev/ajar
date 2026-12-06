-- quiet blog (migration 0101, REQ-085): posts are saved and read only by the server role; a save never moves the first publish date.
select test.suite('quiet blog');
select jsonb_build_object('slug', 't-one', 'title', 'A title long enough', 'description', 'A description that is comfortably longer than forty characters', 'body_md', repeat('word ', 250),
  'topic_id', 'x', 'persona_id', 'desk', 'tags', jsonb_build_array('a'), 'status', 'published', 'links', '[]'::jsonb, 'source', 'seed', 'published_at', '2026-12-01T15:00:00Z') as p1 \gset
select test.eq('a post is saved', app.api_note_save(:'p1'::jsonb) ->> 'slug', 't-one');
select test.eq('it is read back', app.api_note_get('{"slug":"t-one"}'::jsonb) ->> 'status', 'published');
select app.api_note_save(:'p1'::jsonb || '{"title":"A second title long enough","published_at":"2026-12-05T15:00:00Z"}'::jsonb);
select test.eq('a second save keeps the first publish date', (app.api_note_get('{"slug":"t-one"}'::jsonb) ->> 'published_at')::timestamptz, '2026-12-01T15:00:00Z'::timestamptz);
select test.eq('and takes the new title', app.api_note_get('{"slug":"t-one"}'::jsonb) ->> 'title', 'A second title long enough');
select test.ok('the list holds it', jsonb_array_length(app.api_note_list('{}'::jsonb)) >= 1);
select test.eq('an unknown slug is null', app.api_note_get('{"slug":"nope"}'::jsonb), null::jsonb);
select test.eq('the table has no browser grant', has_table_privilege('anon', 'app.note_post', 'select') or has_table_privilege('authenticated', 'app.note_post', 'select'), false);
select test.eq('no browser role can call the functions', has_function_privilege('anon', 'app.api_note_save(jsonb)', 'execute') or has_function_privilege('authenticated', 'app.api_note_list(jsonb)', 'execute'), false);
