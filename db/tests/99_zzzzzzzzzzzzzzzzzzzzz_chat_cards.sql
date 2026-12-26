-- REQ-136: the chat shows items as cards; a visitor likes one, turns one down and takes it back; only what this chat was shown counts.
select test.suite('chat cards');
select app.chat_open('{"vid": "00000000-0000-4000-8000-0000000136e1", "page": "/"}') ->> 'token' as tok \gset
select app.chat_open('{"vid": "00000000-0000-4000-8000-0000000136e2", "page": "/"}') ->> 'token' as other \gset
select app.chat_ai_reply(:'tok', '{"body": "I found two.", "meta": {"ui": {"cards": [{"id": "one", "name": "Item one"}, {"id": "two", "name": "Item two"}]}}}');
select test.eq('the visitor reads the cards', (select x #>> '{ui,cards,1,name}' from jsonb_array_elements(app.chat_poll(:'tok', 0) -> 'messages') x where x -> 'ui' ->> 'cards' is not null), 'Item two');
select test.eq('a like and a no are kept', app.chat_taste_set(:'tok', '{"item": "one", "liked": true}') ->> 'liked' || (app.chat_taste_set(:'tok', '{"item": "two", "liked": false}') ->> 'passed'), '["one"]["two"]');
select test.eq('another chat was not shown them', app.chat_taste_set(:'other', '{"item": "one", "liked": true}') ->> 'error', 'item');
select test.eq('the assistant hears both', (app.chat_visitor_message(:'tok', 'what else?') -> 'tastes')::text, '{"liked": ["one"], "passed": ["two"]}');
select test.eq('taken back', app.chat_taste_set(:'tok', '{"item": "two", "liked": null}') ->> 'passed', '[]');
select test.eq('no browser role calls it', has_function_privilege('anon', 'app.chat_taste_set(text, jsonb)', 'execute') or has_function_privilege('authenticated', 'app.chat_taste_set(text, jsonb)', 'execute'), false);
