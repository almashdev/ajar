-- REQ-141: the To do for a waiting chat holds the person's last words and opens that chat.
select test.suite('words of a waiting chat');
insert into app.chat_conversation (id) values ('00000000-0000-4000-8000-0000000141c1');
insert into app.chat_message (conversation_id, sender, body) values ('00000000-0000-4000-8000-0000000141c1', 'visitor', 'Hello'), ('00000000-0000-4000-8000-0000000141c1', 'visitor', E'Is it\n  open today?');
update app.reply_event set received_at = now() - interval '3 hours' where ref = '00000000-0000-4000-8000-0000000141c1';
select app.reply_watch();
select test.eq('it opens the chat itself', (select url from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-0000000141c1' and done_at is null), '/staff/chat?c=00000000-0000-4000-8000-0000000141c1');
select test.eq('it says what they wrote, oldest first', (select detail from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-0000000141c1' and done_at is null), 'They wrote: Hello / Is it open today?');
insert into app.chat_message (conversation_id, sender, body) values ('00000000-0000-4000-8000-0000000141c1', 'visitor', repeat('long ', 100));
select app.reply_watch();
select test.eq('a long one joins them, cut short', (select length(detail) || right(detail, 3) from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-0000000141c1' and done_at is null), '412...');
select test.eq('nothing is written again without a change', app.reply_todo_words(), 0);
select test.eq('visitors cannot call it', has_function_privilege('anon', 'app.reply_todo_words()', 'execute'), false);
