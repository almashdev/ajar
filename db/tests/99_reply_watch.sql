-- REQ-108: a visitor's chat message with no reply in 10 minutes opens one To do; a staff reply closes it.
select test.suite('reply watch');
insert into app.chat_conversation (id) values ('00000000-0000-4000-8000-00000000c108');
insert into app.chat_message (conversation_id, sender, body, at) values ('00000000-0000-4000-8000-00000000c108', 'visitor', 'Is the drill free on Friday?', now() - interval '15 minutes');
select test.eq('the late chat message opens a To do', app.reply_watch(), 1);
select test.eq('it opens only one', app.reply_watch(), 0);
insert into app.chat_message (conversation_id, sender, body) values ('00000000-0000-4000-8000-00000000c108', 'staff', 'Yes, it is.');
select test.eq('a staff reply closes it', (select replied_by from app.reply_event where ref = '00000000-0000-4000-8000-00000000c108'), 'person');
select test.eq('the matrix shows the chat row', (select x ->> 'label' from jsonb_array_elements(app.reply_channel_matrix()) x where x ->> 'channel' = 'chat'), 'Live chat');
-- 0190: an automatic answer, then a tap on "Talk to a person": the chat waits again from the tap, for the team and for the Support agent
insert into app.chat_conversation (id, token) values ('00000000-0000-4000-8000-00000000c190', 'reply-watch-190');
insert into app.chat_message (conversation_id, sender, body, at) values ('00000000-0000-4000-8000-00000000c190', 'visitor', 'How do deposits work?', now() - interval '30 minutes'), ('00000000-0000-4000-8000-00000000c190', 'ai', 'The lister sets the deposit.', now() - interval '29 minutes'), ('00000000-0000-4000-8000-00000000c190', 'visitor', 'Thanks', now() - interval '28 minutes');
select test.eq('the automatic answer closed the chat', (select replied_by from app.reply_event where ref = '00000000-0000-4000-8000-00000000c190'), 'assistant');
select app.chat_handoff('reply-watch-190', 'asked for a person');
select test.eq('the tap opens it again', (select replied_at is null and received_at > now() - interval '1 minute' from app.reply_event where ref = '00000000-0000-4000-8000-00000000c190'), true);
select app.reply_watch(now() + interval '9 minutes');
select test.eq('no To do in the first minutes', (select count(*)::integer from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-00000000c190'), 0);
select app.reply_watch(now() + interval '11 minutes');
select test.eq('a To do after ten', (select count(*)::integer from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-00000000c190' and done_at is null), 1);
select test.eq('and the Support agent has it on its list', (select count(*)::integer from app._agent_inbox('support', now() + interval '11 minutes') where ref like 'chat:00000000-0000-4000-8000-00000000c190%'), 1);
