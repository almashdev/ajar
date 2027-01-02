-- 0285 One inbox (REQ-150): one conversation a person over chat, emails and forms; a typed address opens no account; each role sees and answers
-- what it may; the answer comes back to the same conversation; what renters and listers write to each other stays on their rental.
select test.suite('one inbox');
insert into app.staff (id, email, name, role, active) select test.id('ib:' || r), 'ib-' || r || '@example.test', initcap(r) || ' Inbox', r, true from unnest(array['support', 'trust_safety', 'finance', 'marketing']) r;
insert into app.staff (id, email, name, role, active) values (test.id('ib:admin'), 'ib-admin@example.test', 'Ada Inbox', 'admin', true), (test.id('ib:market2'), 'ib-market2@example.test', 'Max Inbox', 'marketing', true);
create function pg_temp.d(p_who text, p_call text, p_name text, p jsonb default '{}') returns jsonb language sql as $$ select app.door(test.id('ib:' || p_who), 'aal2', p_call, p_name, p) $$;
create function pg_temp.say(p_who text, p_call text, p_name text, p jsonb) returns text language plpgsql as $$ begin return pg_temp.d(p_who, p_call, p_name, p)::text; exception when others then return sqlerrm; end $$;
create function pg_temp.find(p_who text, p_q text) returns text language sql as $$
  select coalesce(string_agg(concat_ws('|', r ->> 'name', case when (r ->> 'waits')::boolean then 'waits' end, r ->> 'guess'), ', ' order by o), '') from jsonb_array_elements(pg_temp.d(p_who, 'staff_read', 'inbox', jsonb_build_object('tab', 'all', 'q', p_q)) -> 'rows') with ordinality x(r, o) $$;
create function pg_temp.all_of(p_q text) returns text language sql as $$ select string_agg(w || ':' || pg_temp.find(w, p_q), ' ' order by o) from unnest(array['support', 'trust_safety', 'finance', 'marketing']) with ordinality x(w, o) $$;
create function pg_temp.th(p_who text, p_c text) returns jsonb language sql as $$ select pg_temp.d(p_who, 'staff_read', 'inbox', jsonb_build_object('what', 'thread', 'c', p_c)) $$;
create function pg_temp.lines(p_who text, p_c text) returns text language sql as $$ select string_agg(l ->> 'body', ' / ' order by o) from jsonb_array_elements(pg_temp.th(p_who, p_c) -> 'lines') with ordinality x(l, o) $$;
create function pg_temp.ways(p_who text, p_c text) returns text language sql as $$ select coalesce(string_agg(w ->> 'channel', ' ' order by w ->> 'channel'), '') from jsonb_array_elements(pg_temp.th(p_who, p_c) -> 'ways') w $$;
create function pg_temp.mail(p_id text, p_from text, p_words text, p_more jsonb default '{}') returns text language sql as $$
  select app.inbox_mail_in(jsonb_build_object('message_id', p_id, 'from', p_from, 'to', 'hello@ajar.rent', 'subject', 'Re: Ibis', 'body', p_words || ' (old words)', 'words', p_words, 'received_at', now()) || p_more) $$;
create function pg_temp.lead(p_id text) returns text language sql as $$ select lead_id::text from app.inbound_mail where message_id = p_id $$;
create function pg_temp.send(p_who text, p_id text, p_body text) returns text language sql as $$
  select pg_temp.say(p_who, 'staff_do', 'lead_email', jsonb_build_object('id', p_id, 'subject', 'Re: Ibis', 'body', p_body, 'html', '<p>x</p>', 'text', p_body)) $$;
-- the email of ours that went out for this id gets the number the mail service gives it
create function pg_temp.sent(p_id text, p_n text) returns void language sql as $$ update app.notification_outbox set message_id = '0100019a-ibis-' || p_n where id = (select outbox_id from app.lead_email_sent where lead_id = p_id order by id desc limit 1) $$;
create function pg_temp.re(p_n text) returns jsonb language sql as $$ select jsonb_build_object('in_reply_to', '<0100019a-ibis-' || p_n || '@us-east-2.amazonses.com>') $$;
create function pg_temp.a(p text) returns text language sql as $$ select test.id('ib:' || p)::text $$;
insert into app.account (id, email, name, phone, email_verified_at, lister_status, lister_type) values
  (test.id('ib:lil'), 'ib-lil@example.test', 'Lil Ibis', '+14165550151', now(), 'approved', 'individual'), (test.id('ib:ray'), 'ib-ray@example.test', 'Ray Ibis', '+14165550152', now(), 'none', null);
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
  select test.id('ib:item'), test.id('ib:lil'), 'published', 'ib-tile-cutter', 'Ibis tile cutter', 'tools', (select id from app.place limit 1), 'good', 'A tile cutter for floor and wall tiles up to 60 cm.', 2500, now() - interval '9 days';
insert into app.rent_request (id, number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, answered_at, created_at) values
  (test.id('ib:rent'), 'AJ-770273', test.id('ib:item'), test.id('ib:ray'), test.id('ib:lil'), current_date + 20, current_date + 21, 'accepted', 2500, 5000, now(), now() - interval '2 days');

-- ---- a form: a typed address opens no account
insert into app.lead (id, name, email, message, source, owner_id, account_id, created_at) values
  (test.id('ib:l1'), 'Somebody', 'ib-ray@example.test', 'Ibis form one', 'website', null, test.id('ib:ray'), now() - interval '3 hours'), (test.id('ib:l2'), 'Mo Form', 'ib-mo@example.test', 'Ibis form two', 'website', test.id('ib:marketing'), null, now() - interval '2 hours');
insert into app.lead (name, email, message, source) values ('Una Sent', 'ib-una@example.test', 'Ibis unsent', 'unfinished_form');
select test.eq('the address of a member is suggested, and only Support reads it', pg_temp.all_of('ibis form one'), 'support:Somebody|waits|Ray Ibis trust_safety: finance: marketing:');
select test.eq('Marketing reads its own lead, another seller does not', pg_temp.all_of('ibis form two') || ' ' || pg_temp.find('market2', 'ibis form two'), 'support:Mo Form|waits trust_safety: finance: marketing:Mo Form|waits ');
select test.eq('a form nobody sent is no message', pg_temp.find('admin', 'ibis unsent'), '');
select test.eq('Marketing finds no member to link to', pg_temp.d('marketing', 'staff_read', 'inbox', '{"what": "find", "q": "ray ibis"}'), '[]'::jsonb);
select test.eq('and cannot link its lead to one', pg_temp.say('marketing', 'staff_do', 'inbox_do', jsonb_build_object('do', 'link', 'c', 'lead:' || pg_temp.a('l2'), 'to', pg_temp.a('ray'))), 'Choose a customer or a lead from the list.');

-- ---- an email becomes a lead and is one conversation; the answer and the answer to it stay in it
select test.eq('an email from nobody we can prove', pg_temp.mail('<ib1>', 'ib-ray@example.test', 'Ibis mail one'), 'filed');
select test.eq('is suggested too', pg_temp.all_of('ibis mail one'), 'support:ib-ray@example.test|waits|Ray Ibis trust_safety: finance: marketing:');
select test.eq('its words stand there once, without the note for the desk', pg_temp.lines('support', 'lead:' || pg_temp.lead('<ib1>')), 'Ibis mail one');
select pg_temp.d('support', 'staff_do', 'inbox_do', jsonb_build_object('do', 'link', 'c', 'lead:' || pg_temp.lead('<ib1>'), 'to', pg_temp.a('ray')));
select test.eq('linked by a person: Trust and Safety reads it on the member, Finance not without money', pg_temp.all_of('ibis mail one'), 'support:Ray Ibis|waits trust_safety:Ray Ibis|waits finance: marketing:');
select test.eq('in the log once, with who did it', (select count(*) from app.audit_log where actor = test.id('ib:support')::text and (action = 'inbox.link' or action = 'staff_do' and subject = 'inbox_do')), 1::bigint);
select test.eq('with the rental beside it, in words', pg_temp.th('trust_safety', pg_temp.a('ray')) #> '{card,records,0}', jsonb_build_object('label', 'AJ-770273', 'status', 'waiting for payment', 'url', '/staff/requests/' || pg_temp.a('rent')));
update app.rent_request set paid_at = now() where id = test.id('ib:rent');
select test.eq('Finance reads it once money was paid, and only reads', pg_temp.find('finance', 'ibis mail one') || pg_temp.ways('finance', pg_temp.a('ray')) || ' ' || pg_temp.say('finance', 'staff_do', 'inbox_do', jsonb_build_object('do', 'done', 'c', pg_temp.a('ray'))), 'Ray Ibis|waits Your role cannot do this.');
select test.eq('their own number may stand in the answer, another one not', pg_temp.send('trust_safety', pg_temp.lead('<ib1>'), 'Shall we call 416-555-0199?') || pg_temp.send('trust_safety', 'inbox:' || pg_temp.a('ray'), 'Ibis: shall we call 416-555-0152?'), 'Leave out the phone number 416-555-0199. Customers reach us on our own line.' || '{"ok": true, "first": true}');
select test.eq('nobody waits, the lead was reached and is not theirs to lose', (pg_temp.th('support', pg_temp.a('ray')) ->> 'waits') || (select status || coalesce(owner_id::text, '') from app.lead where id::text = pg_temp.lead('<ib1>')) || (select count(*) from app.todo where subject = 'lead:' || pg_temp.lead('<ib1>') and done_at is null), 'falsecontacted0');
select test.eq('Trust and Safety emails no lead of nobody', pg_temp.send('trust_safety', pg_temp.a('l2'), 'Ibis, hello.'), 'That lead was not found.');
select pg_temp.sent('inbox:' || pg_temp.a('ray'), '000000');
select pg_temp.mail('<ib2>', 'ib-ray@example.test', 'Ibis answers the page', pg_temp.re('000000'));
select test.ok('the answer comes back to the same conversation, in order', pg_temp.lines('support', pg_temp.a('ray')) like '%Ibis mail one%416-555-0152?%Ibis answers the page' and pg_temp.find('support', 'ibis answers the page') = 'Ray Ibis|waits');
select test.eq('No answer needed', (pg_temp.d('support', 'staff_do', 'inbox_do', jsonb_build_object('do', 'done', 'c', pg_temp.a('ray'))) ->> 'ok') || (pg_temp.th('support', pg_temp.a('ray')) ->> 'waits'), 'truefalse');
select test.eq('a pitch of a stranger waits for nobody', pg_temp.mail('<ib3>', 'ib-pitch@example.test', 'We sell ibis links', '{"why": "pitch"}') || ' ' || pg_temp.find('admin', 'ibis links'), 'set aside ib-pitch@example.test');

-- ---- a lead of Marketing: the answer to its email is its own, also when it became a lead of nobody
select test.eq('Marketing answers its lead', pg_temp.ways('marketing', 'lead:' || pg_temp.a('l2')) || (pg_temp.send('marketing', pg_temp.a('l2'), 'Ibis, shall we help?')::jsonb ->> 'ok'), 'emailtrue');
select pg_temp.sent(pg_temp.a('l2'), '000001');
select pg_temp.mail('<ib4>', 'ib-mo@example.test', 'Ibis yes please', pg_temp.re('000001'));
update app.lead set owner_id = null where id::text = pg_temp.lead('<ib4>');
select test.eq('the answer is with the lead, for its seller', pg_temp.all_of('ibis yes please') || ' ' || pg_temp.find('market2', 'ibis yes please'), 'support:Mo Form|waits trust_safety: finance: marketing:Mo Form|waits ');
select pg_temp.send('marketing', pg_temp.a('l2'), 'Ibis, here you are.');
select test.eq('answered once: nobody else answers it again', (select status from app.lead where id::text = pg_temp.lead('<ib4>')) || (pg_temp.th('marketing', 'lead:' || pg_temp.a('l2')) ->> 'waits'), 'contactedfalse');
select pg_temp.d('support', 'staff_do', 'inbox_do', jsonb_build_object('do', 'link', 'c', 'lead:' || pg_temp.a('l2'), 'to', pg_temp.a('lil')));
select test.eq('linked to a member, Marketing reads the name and no more', pg_temp.th('marketing', 'lead:' || pg_temp.a('l2')) -> 'card', '{"label": "Lil Ibis"}'::jsonb);
select test.eq('and no history of that member', (select string_agg(distinct r ->> 'kind', ' ') from jsonb_array_elements(pg_temp.d('marketing', 'staff_read', 'inbox', jsonb_build_object('what', 'history', 'c', 'lead:' || pg_temp.a('l2'))) -> 'rows') r), 'message');

-- ---- the website chat
insert into app.chat_conversation (id, name, email, status, lead_ref, created_at, last_message_at) values (test.id('ib:chat'), 'Cher Chat', 'ib-cher@example.test', 'waiting', pg_temp.a('l3'), now() - interval '20 minutes', now() - interval '5 minutes');
insert into app.chat_message (conversation_id, sender, body, at) values (test.id('ib:chat'), 'visitor', 'Ibis in the chat?', now() - interval '6 minutes');
insert into app.lead (id, name, email, message, source, created_at) values (test.id('ib:l3'), 'Cher Chat', 'ib-cher@example.test', 'Chat lead of ibis', 'chat', now() - interval '4 minutes');
select test.eq('a chat and the lead left in it are one', pg_temp.find('support', 'cher chat') || '/' || pg_temp.lines('support', 'chat:' || pg_temp.a('chat')), 'Cher Chat|waits/Ibis in the chat? / Chat lead of ibis');
select pg_temp.d('support', 'staff_do', 'inbox_do', jsonb_build_object('do', 'reply', 'c', 'chat:' || pg_temp.a('chat'), 'channel', 'chat', 'id', pg_temp.a('chat'), 'body', 'Yes, ibis.'));
select test.eq('answered in the chat: the lead was reached', (select status || (owner_id = test.id('ib:support')) from app.lead where id = test.id('ib:l3')) || (pg_temp.th('support', 'chat:' || pg_temp.a('chat')) ->> 'waits'), 'contactedtruefalse');
select pg_temp.d('support', 'staff_do', 'inbox_do', jsonb_build_object('do', 'link', 'c', 'lead:' || pg_temp.a('l3'), 'to', pg_temp.a('ray'))), pg_temp.d('trust_safety', 'staff_do', 'inbox_do', jsonb_build_object('do', 'take', 'c', pg_temp.a('ray')));
select test.ok('Trust and Safety reads it on the member, but the chat is answered from Live chat', pg_temp.lines('trust_safety', pg_temp.a('ray')) like '%Yes, ibis.%' and pg_temp.ways('trust_safety', pg_temp.a('ray')) = 'email' and pg_temp.ways('support', pg_temp.a('ray')) = 'chat email');

-- ---- No answer needed: who may not answer the chat cannot say it, and then nobody is asked for an answer any more
insert into app.chat_conversation (id, name, email, status, created_at, last_message_at) values (test.id('ib:chat2'), 'Dana Chat', 'ib-dana@example.test', 'waiting', now() - interval '20 minutes', now());
insert into app.chat_message (conversation_id, sender, body, at) values (test.id('ib:chat2'), 'visitor', 'Ibis, is this free?', now());
select pg_temp.d('support', 'staff_do', 'inbox_do', jsonb_build_object('do', 'link', 'c', 'chat:' || pg_temp.a('chat2'), 'to', pg_temp.a('lil')));
create function pg_temp.agent_has(p_ref text) returns bigint language sql as $$ select count(*) from app._agent_inbox('support', now() + interval '2 hours') i where i.ref like p_ref || '@%' $$;
select test.eq('Trust and Safety reads the chat of a member, and cannot say that it needs no answer', pg_temp.ways('trust_safety', pg_temp.a('lil')) || ' ' || pg_temp.say('trust_safety', 'staff_do', 'inbox_do', jsonb_build_object('do', 'done', 'c', pg_temp.a('lil'))) || ' ' || (pg_temp.th('support', pg_temp.a('lil')) ->> 'waits') || pg_temp.agent_has('chat:' || pg_temp.a('chat2')),
  'email You can read this conversation, not answer it. true1');
select pg_temp.d('support', 'staff_do', 'inbox_do', jsonb_build_object('do', 'done', 'c', pg_temp.a('lil')));
select test.eq('Support can: no agent, no reminder and no live chat waits', (pg_temp.th('support', pg_temp.a('lil')) ->> 'waits') || pg_temp.agent_has('chat:' || pg_temp.a('chat2')) || (select status from app.chat_conversation where id = test.id('ib:chat2'))
  || (select count(*) from app.reply_event where channel = 'chat' and ref = pg_temp.a('chat2') and replied_at is null), 'false0closed0');
-- a lead: take, give back, no answer needed
insert into app.lead (id, name, email, message, source, form, created_at) values (test.id('ib:l5'), 'Nia Nothing', 'ib-nia@example.test', 'Ibis, nothing to ask.', 'website', 'contact', now() - interval '3 hours');
select app.lead_todo(test.id('ib:l5'), 'Contact a new lead: Nia');
create function pg_temp.l5() returns text language sql as $$ select concat_ws('|', l.status, (select s.name from app.staff s where s.id = l.owner_id), 'todo ' || (select count(*) from app.todo where subject = 'lead:' || l.id and done_at is null), 'unanswered ' || (select count(*) from jsonb_array_elements(pg_temp.d('support', 'staff_read', 'unanswered')) u where u ->> 'id' = l.id::text), 'agent ' || pg_temp.agent_has('lead:' || l.id)) from app.lead l where l.id = test.id('ib:l5') $$;
create function pg_temp.l5_do(p_who text, p_do text) returns text language sql as $$ select pg_temp.say(p_who, 'staff_do', 'inbox_do', jsonb_build_object('do', p_do, 'c', 'lead:' || pg_temp.a('l5'))) $$;
select test.eq('a new lead is on Unanswered, with the agent and with its To do', pg_temp.l5(), 'new|todo 1|unanswered 1|agent 1');
select pg_temp.l5_do('support', 'take');
select test.eq('Take it takes the lead', pg_temp.l5(), 'new|Support Inbox|todo 1|unanswered 0|agent 0');
select test.eq('a lead a colleague holds is refused as on Leads', pg_temp.l5_do('admin', 'take') || (pg_temp.th('support', 'lead:' || pg_temp.a('l5')) ->> 'mine'), 'Somebody took this lead just before you.true');
select pg_temp.l5_do('support', 'release');
select test.eq('Give back frees it', pg_temp.l5(), 'new|todo 1|unanswered 1|agent 1');
select pg_temp.l5_do('support', 'done');
select test.eq('No answer needed: nowhere any more, and nobody was in touch', pg_temp.l5() || (select last_contact_at is null from app.lead where id = test.id('ib:l5')) || (pg_temp.th('support', 'lead:' || pg_temp.a('l5')) ->> 'waits') || (select count(*) from app.lead_followups() f where f::text like '%' || pg_temp.a('l5') || '%'), 'contacted|todo 0|unanswered 0|agent 0truefalse0');
update app.lead set owner_id = test.id('ib:admin') where owner_id is null and status in ('new', 'contacted') and id <> test.id('ib:l5');
select test.eq('and Take the next lead does not give it', pg_temp.say('support', 'staff_do', 'lead_take', '{}'), 'No lead is waiting. Well done.');
select pg_temp.l5_do('support', 'undone');
select test.eq('taken back: it waits again', pg_temp.l5() || (pg_temp.th('support', 'lead:' || pg_temp.a('l5')) ->> 'waits'), 'new|todo 0|unanswered 1|agent 1true');

-- ---- what renters and listers write to each other
insert into app.rent_request_message (request_id, from_role, body, staff_only, at) values (test.id('ib:rent'), 'lister', 'Ibis gate code 4411', false, now() - interval '2 minutes'), (test.id('ib:rent'), 'renter', 'Ibis at nine?', false, now() - interval '1 minute'), (test.id('ib:rent'), 'staff', 'Ibis only for staff', true, now());
select test.eq('is no conversation with us', pg_temp.find('admin', 'ibis gate code') || pg_temp.find('admin', 'ibis at nine'), '');
create function pg_temp.hist(p_who text, p_person text, p_only text default null) returns text language sql as $$ select coalesce(string_agg(concat_ws(' ', r ->> 'title', r ->> 'detail'), ' / ' order by o), '') from jsonb_array_elements(pg_temp.d(p_who, 'staff_read', 'inbox', jsonb_strip_nulls(jsonb_build_object('what', 'history', 'person', p_person, 'only', p_only))) -> 'rows') with ordinality x(r, o) $$;
select test.ok('the history of a member has their own words, not those of the other side and no staff note', pg_temp.hist('trust_safety', pg_temp.a('ray'), 'work') like '%Ibis at nine?%AJ-770273: requested%' and pg_temp.hist('admin', pg_temp.a('ray')) !~ 'gate code|only for staff' and pg_temp.hist('finance', pg_temp.a('lil'), 'work') like '%gate code%');
select test.eq('only the messages', split_part(pg_temp.hist('support', pg_temp.a('ray'), 'message'), ' / ', 1), 'Yes, ibis.');
select test.eq('they are on the page of messages', (select j ->> 'last_body' from jsonb_array_elements(pg_temp.d('trust_safety', 'staff_read', 'messages')) j where j ->> 'number' = 'AJ-770273'), 'Ibis at nine?');
insert into app.staff_permission (staff_id, area, level) values (test.id('ib:trust_safety'), 'rentals', 'none'), (test.id('ib:support'), 'rentals', 'read');
select test.ok('no rentals for who may not open them', pg_temp.hist('trust_safety', pg_temp.a('ray')) !~ 'AJ-770273' and pg_temp.th('trust_safety', pg_temp.a('ray')) #> '{card,records}' = '[]');
select test.eq('and no chat for who may only look at it', pg_temp.ways('support', pg_temp.a('ray')), 'email');
update app.staff_permission set area = 'users' where staff_id in (test.id('ib:trust_safety'), test.id('ib:support'));
select test.eq('people turned off: no inbox; only to look: no answer', pg_temp.say('trust_safety', 'staff_read', 'inbox', '{}') || ' ' || pg_temp.ways('support', pg_temp.a('ray')) || pg_temp.say('support', 'staff_do', 'inbox_do', '{"do": "take"}'), 'Your access to users is turned off. Ask an Admin if you need it. You can see users but not change it. Ask an Admin if you need to.');
delete from app.staff_permission where staff_id in (test.id('ib:trust_safety'), test.id('ib:support'));

-- ---- set aside: the bank and codes are for Admin; Support has the list without their words, and passes a customer on, once
select pg_temp.mail('<ib6>', 'ib-bank@example.test', 'Ibis bank statement', '{"why": "bank"}'), pg_temp.mail('<ib7>', 'ib-lost@example.test', 'Ibis newsletter idea', '{"why": "pitch"}');
create function pg_temp.aside(p_who text) returns text language sql as $$ select string_agg(concat_ws('|', r ->> 'why', nullif(r ->> 'body', '')), ', ' order by r ->> 'why') from jsonb_array_elements(pg_temp.d(p_who, 'staff_read', 'mail_aside') -> 'rows') r where r ->> 'from' in ('ib-bank@example.test', 'ib-lost@example.test') $$;
create function pg_temp.customer(p_who text, p_id text) returns text language sql as $$ select pg_temp.say(p_who, 'staff_do', 'mail_customer', jsonb_build_object('id', (select id from app.inbound_mail where message_id = p_id))) $$;
select test.eq('only an Admin reads them in the inbox', pg_temp.find('admin', 'ibis bank') || ' ' || pg_temp.all_of('ibis bank') || ' ' || pg_temp.say('support', 'staff_read', 'inbox', jsonb_build_object('what', 'thread', 'c', (select conv from app.inbound_mail where message_id = '<ib6>'))),
  'ib-bank@example.test support: trust_safety: finance: marketing: That conversation was not found.');
select test.eq('the list of Support has the reasons, and no words of the bank', pg_temp.aside('support'), 'bank, pitch|Ibis newsletter idea (old words)');
select test.eq('the other roles have no list and no button', pg_temp.say('marketing', 'staff_read', 'mail_aside', '{}') || pg_temp.customer('trust_safety', '<ib7>'), 'Your role cannot do this.Your role cannot do this.');
select pg_temp.mail('<ib8>', 'ib-code@example.test', 'Ibis words', '{"why": "code", "subject": "Ibis code 482913"}');
select test.ok('a code or the name of a payer does not stand in the subject there either', not exists (select 1 from jsonb_array_elements(pg_temp.d('support', 'staff_read', 'mail_aside') -> 'rows') r where r::text ~ '482913' or r ->> 'why' = 'bank' and r ->> 'subject' ~ 'Ibis') and exists (select 1 from jsonb_array_elements(pg_temp.d('support', 'staff_read', 'mail_aside') -> 'rows') r where r ->> 'subject' = 'A sign-in code'));
select test.eq('This is a customer: a lead with their words, in the inbox of Support, and a second press is refused', (pg_temp.customer('support', '<ib7>')::jsonb ->> 'ok') || ' ' || pg_temp.find('support', 'ibis newsletter idea') || ' ' || pg_temp.customer('support', '<ib7>'),
  'true ib-lost@example.test|waits That email is with the team already.');
select test.eq('one lead', (select count(*) from app.lead where email = 'ib-lost@example.test'), 1::bigint);
select test.eq('the bank has nobody to answer', pg_temp.customer('admin', '<ib6>'), 'Nobody can be answered at that address.');
select test.eq('in the log once', (select count(*) from app.audit_log where actor = test.id('ib:support')::text and (action = 'mail.customer' or subject = 'mail_customer')), 1::bigint);

-- ---- slow pages: one To do for Admin with the page to open, by the limits in Settings
insert into app.page_time (at, route, ms) select '2027-01-05 15:00+00', '/staff/ibis', 5000 from generate_series(1, 5);
set role service_role;
select test.eq('five slow openings are one slow page', app.slow_pages_tick('2027-01-06 12:00+00'), 1);
reset role;
select test.eq('Admin gets one To do', (select string_agg(concat_ws('|', title, role, url), ' ') from app.todo where source = 'slow_pages'), 'Slow staff pages on Jan 5: /staff/ibis 5.0 s (opened 5 times)|admin|/admin/health');
update app.setting set value = '6' where key = 'slow_page_seconds';
insert into app.page_time (at, route, ms) select '2027-01-06 15:00+00', '/staff/ibis', 5000 from generate_series(1, 5);
select test.eq('not with a limit of 6 seconds', app.slow_pages_tick('2027-01-07 12:00+00'), 0);
update app.setting set value = '4' where key = 'slow_page_seconds';
update app.todo set done_at = now() where source = 'slow_pages';

-- ---- the number in the menu is that of the list, for every role; one thread is the same alone as in the whole
select app.inbox_wait_fill();
select test.eq('the same number as the list', (select string_agg(pg_temp.d(w, 'staff_read', 'overview') ->> 'inbox_waiting', ' ' order by w) from unnest(array['admin', 'support', 'trust_safety', 'finance', 'marketing', 'market2']) w),
  (select string_agg(pg_temp.d(w, 'staff_read', 'inbox') #>> '{counts,waiting}', ' ' order by w) from unnest(array['admin', 'support', 'trust_safety', 'finance', 'marketing', 'market2']) w));
select test.eq('one thread reads as in the whole', (select count(*) from (select distinct conv, key from app._inbox_all()) c where (select array_agg(t order by t.conv, t.last_at, t.words) from app._inbox_thread(c.conv) t) is distinct from (select array_agg(a order by a.conv, a.last_at, a.words) from app._inbox_all() a where a.key = c.key)), 0::bigint);

-- ---- the first day, the days an email is kept, an account that is deleted, agents
insert into app.lead (id, name, email, message, source, created_at) values (test.id('ib:old'), 'Old Ibis', 'ib-old@example.test', 'Ibis long ago', 'website', now() - interval '30 days');
select app.inbox_start();
select test.eq('what is older than a week does not wait on the first day', pg_temp.find('admin', 'ibis long ago'), 'Old Ibis');
select pg_temp.mail('<ib5>', 'ib-keep@example.test', 'Ibis kept for a while');
update app.inbound_mail set created_at = now() - interval '181 days' where message_id in ('<ib2>', '<ib5>');
select app.inbound_mail_clean();
select test.eq('after 180 days the email is gone and its lead still says it; a part of a conversation stays', (select string_agg(message_id, ' ') from app.inbound_mail where message_id in ('<ib2>', '<ib5>')) || ' ' || pg_temp.find('support', 'ibis kept'), '<ib2> ib-keep@example.test|waits');
update app.rent_request set status = 'cancelled' where id = test.id('ib:rent');
select app.account_erase(test.id('ib:ray'));
select test.eq('a deleted account leaves no words of its emails', (select count(*) from app.inbound_mail where from_address = 'ib-ray@example.test') + (select count(*) from app.lead where email = 'ib-ray@example.test' and source = 'email') + (select count(*) from app.lead_email_sent where lead_id = 'inbox:' || pg_temp.a('ray')) + (select count(*) from app.lead where message like 'Ibis mail one%' or message like 'Ibis answers the page%'), 0::bigint);
select test.eq('and is nobody in the inbox', pg_temp.find('admin', 'ray ibis') || pg_temp.find('admin', 'ibis form one'), '');
select test.throws('an agent does not read it', format($$select app.inbox_read(%L, '{}')$$, (select staff_id from app.agent_role where staff_id is not null limit 1)), 'The inbox is for people.') where exists (select 1 from app.agent_role where staff_id is not null);
select test.eq('the hub opens the inbox by the name it knows, and the messages by theirs', (select string_agg(name || ' ' || path, ', ' order by name) from app.hub_door_allow where call = 'staff_read' and name in ('inbox', 'messages')) || (app.hub_door(test.id('ib:support'), 'staff_read', 'inbox', '{}') -> 'result' ? 'rows'), 'inbox /staff/inbox, messages /staff/messagestrue');

-- a large inbox keeps its rows (app.inbox_row) for everybody: each role reads there what it reads in a small one, whoever's look filled it
create function pg_temp.looks() returns text language sql as $$ select string_agg(w || t || (r ->> 'counts') || (select coalesce(string_agg(concat_ws(' ', x ->> 'c', x ->> 'waits', x ->> 'guess'), ',' order by o), '') from jsonb_array_elements(r -> 'rows') with ordinality y(x, o)), E'\n' order by w, t)
  from unnest(array['admin', 'support', 'trust_safety', 'finance', 'marketing']) w, unnest(array['waiting', 'all', 'aside', 'link']) t, lateral (select pg_temp.d(w, 'staff_read', 'inbox', jsonb_build_object('tab', t)) as r) z $$;
create temp table small as select pg_temp.looks() as a;
create or replace function app._inbox_big() returns integer language sql immutable set search_path = pg_catalog as $$ select 0 $$;
select app.inbox_minute();
select test.eq('a large inbox shows every role the same', pg_temp.looks(), (select a from small));
select test.ok('and it was the large one', app._inbox_ready() and exists (select 1 from app.inbox_row));
-- an email from the address of a member, first looked at by Marketing, who is shown no members
select pg_temp.mail('<ib21>', 'ib-lil@example.test', 'Ibis asks late');
select test.eq('what just came in shows at once, with who it may be for Support', pg_temp.find('marketing', 'ibis asks late') || pg_temp.find('support', 'ibis asks late'), 'ib-lil@example.test|waits|Lil Ibis');
create or replace function app._inbox_big() returns integer language sql immutable set search_path = pg_catalog as $$ select 2000 $$;
update app.inbox_sync set full_at = now() - interval '2 hours' where one;
select app.inbox_minute();
select test.eq('a small one keeps nothing', (select count(*) from app.inbox_row), 0::bigint);
