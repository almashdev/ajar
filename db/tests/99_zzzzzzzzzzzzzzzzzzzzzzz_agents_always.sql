-- 0228: an agent always answers and never promises money (REQ-050). The kit's own test covers the rules; here: the fixed text really
-- goes out through this site's own tools, for each kind of wait and with nothing opened, and a person's answer closes the To do.
select test.suite('agents always answer');
-- a key and a switch for each agent; the Admin desk goes with Operations, and Sales stays off here (its own test is five_agents)
select app._agent_setup_make((select jsonb_object_agg(role, md5(role) || md5(role)) from app.agent_role where gone_to is null));
insert into app.academy_attempt (staff_id, section_id, correct, total, score_bps, passed, answers)
  select distinct r.staff_id, ps.section_id, 1, 1, 10000, true, '[]'::jsonb from app.agent_role r join app.academy_path p on r.role = any (p.roles) join app.academy_path_section ps on ps.path_code = p.code;
select app._agent_switch(role, true) from app.agent_role where gone_to is null and split_from is null;
update app.agent_role set max_per_day = 500, max_per_hour = 120 where true;
insert into app.staff (id, email, name, role, owner, active) values (test.id('aa:sup'), 'aa-support@example.test', 'Sol Support', 'support', false, true);
create function pg_temp.op(p_role text, p_op text, p_args jsonb default '{}') returns jsonb language sql as $$ select app.agent_op(md5(k) || md5(k), p_op, p_args) from (select case p_role when 'admin' then 'trust_safety' else p_role end) x(k) $$;
create function pg_temp.start(p_role text, p_ref text) returns uuid language plpgsql as $$
declare v uuid; begin
  update app.agent_setting set swept_at = null; perform pg_temp.op(p_role, 'sweep');
  update app.agent_item set status = 'running', claimed_at = now() where role = p_role and split_part(source_ref, '@', 1) = p_ref and status = 'queued' returning id into v;
  if v is null then raise exception 'no work for %', p_ref; end if;
  return v; end $$;
create function pg_temp.end_it(p_role text, p_item uuid, p_result text default 'hand_back') returns text language plpgsql as $$
declare v jsonb := pg_temp.op(p_role, 'finish', jsonb_build_object('id', p_item, 'result', p_result, 'summary', 'Checked.')); begin
  return (select v ->> 'status' || ' ' || (outcome like '%They were told%') from app.agent_item where id = p_item); end $$;
create function pg_temp.todo(p_ref text) returns bigint language sql as $$ select count(*) from app.todo where source like 'agent\_handback:%' and right(source, length(p_ref)) = p_ref and done_at is null $$;

-- each rental has its own renter: one person has one open item at a time
insert into app.account (id, email, name, email_verified_at, lister_status, lister_type) values (test.id('aa:lister'), 'aa-lister@example.test', 'Lil Lister', now(), 'approved', 'individual'), (test.id('aa:renter'), 'aa-renter@example.test', 'Rae Renter', now(), 'none', null), (test.id('aa:renter2'), 'aa-renter2@example.test', 'Rex Renter', now(), 'none', null), (test.id('aa:renter3'), 'aa-renter3@example.test', 'Rex Renter', now(), 'none', null);
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
  select test.id('aa:item'), test.id('aa:lister'), 'published', 'aa-tile-cutter', 'Tile cutter', 'tools', (select id from app.place limit 1), 'good', 'A tile cutter for floor and wall tiles up to 60 cm.', 2500, now() - interval '3 days';
insert into app.rent_request (id, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, answered_at, created_at) values
  (test.id('aa:talk'), test.id('aa:item'), test.id('aa:renter'), test.id('aa:lister'), current_date + 20, current_date + 21, 'accepted', 2500, 5000, now(), now() - interval '2 days'),
  (test.id('aa:live'), test.id('aa:item'), test.id('aa:renter2'), test.id('aa:lister'), current_date + 30, current_date + 31, 'confirmed', 2500, 5000, now(), now() - interval '2 days'),
  (test.id('aa:quiet'), test.id('aa:item'), test.id('aa:renter3'), test.id('aa:lister'), current_date + 40, current_date + 41, 'new', 2500, 5000, null, now() - interval '4 days');
insert into app.rent_request_message (request_id, from_role, body, at) values (test.id('aa:talk'), 'renter', 'Where do I sign the terms?', now() - interval '3 hours'), (test.id('aa:live'), 'lister', 'Can the renter come at 9?', now() - interval '3 hours');
insert into app.lead (id, form, source, name, email, message, created_at) values (test.id('aa:lead'), 'contact', 'website', 'Quin Question', 'aa-quin@example.test', 'Do you have trailers?', now() - interval '1 hour');
insert into app.chat_conversation (id, status, name, email, human_requested_at, visitor_seen_at) values (test.id('aa:chat'), 'waiting', 'Vi Visitor', 'aa-vi@example.test', now() - interval '20 minutes', now() - interval '15 minutes');
insert into app.chat_message (conversation_id, sender, body, at) values (test.id('aa:chat'), 'visitor', 'How do I list my drill?', now() - interval '20 minutes');

select test.eq('each kind of wait gets the fixed text, with no record opened', (select string_agg(x.k || ' ' || pg_temp.end_it(x.r, pg_temp.start(x.r, x.ref)), ', ' order by x.k) from (values
  ('chat', 'support', 'chat:' || test.id('aa:chat')), ('lead', 'support', 'lead:' || test.id('aa:lead')), ('quiet', 'support', 'request:' || test.id('aa:quiet')), ('talk', 'support', 'rental:' || test.id('aa:talk')), ('live', 'trust_safety', 'rental:' || test.id('aa:live'))) x(k, r, ref)),
  'chat handed_back true, lead handed_back true, live handed_back true, quiet handed_back true, talk handed_back true');
select test.eq('the visitor reads it in the chat', (select count(*) from app.chat_message where conversation_id = test.id('aa:chat') and sender = 'staff' and body = app._agent_hold_text()), 1::bigint);
select test.eq('each has one To do', (select string_agg(pg_temp.todo(r)::text, '' order by r) from unnest(array['chat:' || test.id('aa:chat'), 'lead:' || test.id('aa:lead'), 'request:' || test.id('aa:quiet'), 'rental:' || test.id('aa:talk'), 'rental:' || test.id('aa:live')]) r), '11111');
create temp table aa_mail as select x.m ->> 'tool' as tool, n.v ->> 'code' as code, n.v -> 'to' ->> 0 as who from jsonb_array_elements(pg_temp.op('support', 'held') -> 'mails') x(m), jsonb_array_elements(x.m #> '{answer,notices}') n(v);
select test.eq('and the site gets each email to send, to the side that waits', (select string_agg(who, ',' order by who) from aa_mail), 'aa-lister@example.test,aa-quin@example.test,aa-renter3@example.test,aa-renter@example.test,aa-vi@example.test');
-- an Admin writes the decision: the agent tells them, although the fixed text went out before (tried and taken back, so the To dos below stay)
insert into app.staff (id, email, name, role) values (test.id('aa:adm'), 'aa-admin@example.test', 'Ada Admin', 'admin');
create function pg_temp.decided(p_role text, p_kind text, p_id uuid, p_read text, p_tool text, p_key text) returns text language plpgsql as $$
declare v uuid; r jsonb; k jsonb := jsonb_build_object('id', p_id, p_key, 'Yes, we can do that. Everything you need is on our website.'); begin
  select id into v from app.agent_item where split_part(source_ref, '@', 1) = p_kind || ':' || p_id order by created_at desc limit 1;
  perform app.agent_desk_do(test.id('aa:adm'), 'answer', jsonb_build_object('id', v, 'note', 'Say yes, we can do that.'));
  update app.agent_item set status = 'running', claimed_at = now() where split_part(source_ref, '@', 1) = p_kind || ':' || p_id and status = 'queued' returning id into v;
  perform pg_temp.op(p_role, 'call', jsonb_build_object('id', v, 'tool', p_read, 'args', jsonb_build_object('id', p_id))), pg_temp.op(p_role, 'call', jsonb_build_object('id', v, 'tool', 'facts', 'args', '{}'::jsonb));
  perform pg_temp.op(p_role, 'call', jsonb_build_object('id', v, 'tool', p_tool, 'args', k));
  r := pg_temp.op(p_role, 'call', jsonb_build_object('id', v, 'tool', p_tool, 'args', k, 'confirm', true));
  raise exception using errcode = 'ZZ001', message = coalesce(r ->> 'message', case when r ? 'result' then 'sent' else r::text end);
exception when sqlstate 'ZZ001' then return sqlerrm; end $$;
select test.eq('the decision reaches them: chat', pg_temp.decided('support', 'chat', test.id('aa:chat'), 'chat', 'chat_reply', 'text'), 'sent');
select test.eq('the decision reaches them: lead', pg_temp.decided('support', 'lead', test.id('aa:lead'), 'lead', 'lead_reply', 'text'), 'sent');
-- a person answers: the To dos close
insert into app.chat_message (conversation_id, sender, staff_id, body, at) values (test.id('aa:chat'), 'staff', test.id('aa:sup'), 'Press List an item.', now() + interval '1 second');
insert into app.rent_request_message (request_id, from_role, body, author, at) values (test.id('aa:talk'), 'staff', 'On your rental page.', test.id('aa:sup'), now() + interval '1 second');
update app.lead set last_contact_at = now() + interval '1 second' where id = test.id('aa:lead');
select app._agent_handbacks_tick(now() + interval '2 seconds');
select test.eq('a person''s answer closes the To do, the others stay open', (select string_agg(pg_temp.todo(r.v)::text, '' order by r.n) from unnest(array['chat:' || test.id('aa:chat'), 'lead:' || test.id('aa:lead'), 'rental:' || test.id('aa:talk'), 'request:' || test.id('aa:quiet'), 'rental:' || test.id('aa:live')]) with ordinality r(v, n)), '00011');
-- a promise is refused, an answer goes out
insert into app.chat_message (conversation_id, sender, body, at) values (test.id('aa:chat'), 'visitor', 'And is it free to list?', now() + interval '3 seconds');
update app.chat_message set at = at - interval '1 hour' where conversation_id = test.id('aa:chat');
select pg_temp.start('support', 'chat:' || test.id('aa:chat')) as i \gset
create function pg_temp.say(p_item uuid, p_text text, p_yes boolean default false) returns jsonb language sql as $$ select pg_temp.op('support', 'call', jsonb_build_object('id', p_item, 'tool', 'chat_reply', 'args', jsonb_build_object('id', test.id('aa:chat'), 'text', p_text), 'confirm', p_yes)) $$;
select pg_temp.op('support', 'call', jsonb_build_object('id', :'i'::uuid, 'tool', 'chat', 'args', jsonb_build_object('id', test.id('aa:chat')))), pg_temp.op('support', 'call', jsonb_build_object('id', :'i'::uuid, 'tool', 'facts', 'args', '{}'::jsonb));
select test.ok('money is never promised', pg_temp.say(:'i', 'We will refund your deposit today.') ->> 'message' like 'Only a person gives money%');
select test.ok('nobody is told to wait with paying', pg_temp.say(:'i', 'Please hold off on paying for now.') ->> 'message' like 'Never tell anybody to wait%');
select test.ok('the word free is refused, with the word to use', pg_temp.say(:'i', 'Yes. Listing an item is free.') ->> 'message' like '%at no charge%');
select test.ok('our own rule goes out', pg_temp.say(:'i', 'Yes. Listing an item is at no charge. Press List an item to start.') ? 'preview');
select pg_temp.say(:'i', 'Yes. Listing an item is at no charge. Press List an item to start.', true);
select test.eq('an answer ends it', pg_temp.end_it('support', :'i', 'done'), 'done false');
select test.ok('nothing here is open to a browser', not has_table_privilege('authenticated', 'app.agent_hold_mail', 'select') and not has_function_privilege('anon', 'app._agent_hold(app.agent_item)', 'execute'));

-- "a person will reply" is no end of the work (REQ-050): it goes to that person, with a To do
select test.ok('words that leave it to a person are known: ' || x, app._agent_says_person(x)) from unnest(array['Thank you for your message. We have it, and a person on our team will reply to you.','A person will confirm it.','I have passed this to our team.','We''ll get back to you tomorrow.','I will check the colours and get back to you.','Let me confirm with the owner and get back to you.','I will ask a colleague and come back to you.','We''re going to look into this and be in touch.','I have forwarded your message to the owner.','I am checking on this and will update you.','You will hear from us soon.','A person will reply when they have checked.','Before we go further, a team member will review your file.','We will get back to you once we know more.','Someone from the team will be in touch shortly.']) x;
select test.ok('an answer is no such word: ' || x, not app._agent_says_person(x)) from unnest(array['Reply here and we will get back to you.','Any questions, just write back and someone will help you.','Our staff will never ask for your seed phrase or email you for it.','Someone at your address will have to sign, so please check the date.','We will let you know the tracking number as soon as it ships.','Your proof was sent to our team and it is approved.','The owner handed the keys to our team.','We sent the invoice to the team lead.','Once you send the file, our team will check it.','Our crew will arrive between 9 and 12.','If you need more shirts, someone will help you.','Delivery takes 5 days. We will email the tracking link.','Open your account to see the reply.','The cleaner brings all supplies.','You can change the date until the day before.']) x;
create temp table aa_left as select i.id, t.body_key from app.agent_item i join app.agent_call c on c.item_id = i.id and c.state = 'done' join app.agent_tool t on t.role = i.role and t.tool = c.tool and t.body_key is not null
  where i.source = 'inbox' and i.status = 'done' order by i.id limit 1;
update app.agent_item set finished_at = now() + interval '20 seconds' where id in (select id from aa_left);
select test.eq('an item that was answered', (select count(*) from aa_left), 1::bigint);
update app.agent_call c set args = c.args || jsonb_build_object(a.body_key, 'A person on our team will check it and write to you.') from aa_left a where c.item_id = a.id and c.state = 'done' and c.args ? a.body_key;
select test.eq('an agent that leaves it to a person hands it over', (select (app._agent_finished(i, null)).status from app.agent_item i join aa_left a on a.id = i.id), 'handed_back');
insert into app.agent_item (role, source, source_ref, kind, title, detail, priority, status, finished_at, outcome)
  select i.role, i.source, split_part(i.source_ref, '@', 1) || '@77', i.kind, i.title, 'They said thank you.', i.priority, 'done', i.finished_at + interval '1 minute', 'No answer needed.' from app.agent_item i join aa_left a on a.id = i.id;
select app._agent_handbacks_tick(now() + interval '30 minutes');
select test.eq('a thank you does not close that To do', (select count(*) from app.todo t join app.agent_item i on t.source = left('agent_handback:' || i.role || ':' || split_part(i.source_ref, '@', 1), 200) join aa_left a on a.id = i.id where t.done_at is null), 1::bigint);
select test.ok('time given in other words is refused: ' || x, app._agent_gives(x, x) is not null) from unnest(array['we will give you two free days', 'we are offering you an extra week', 'we gave you a free month', 'i can offer you 3 more days']) x;
select test.ok('and this gives nothing: ' || x, app._agent_gives(x, x) is null) from unnest(array['we offer free quotes', 'standard gives you more days to choose', 'we can offer you more colours']) x;
drop table aa_left;

-- "we have passed your question on" says it too (a real answer of Dec 26)
select test.ok('a person must act after: ' || x, app._agent_says_person(x)) from unnest(array['A late arrival at 21:00 is decided by our team, so we have passed your question on.', 'I have passed your questions along.', 'I''ve asked our team about the crib.', 'We are passing this on to the owner.', 'We''ve passed on your question.', 'Your question has been passed on to our team.', 'I have let the team know.', 'I have flagged this for our team.', 'I am checking with our team.', 'I''ve asked the owner.', 'I will pass this on.']) x;
select test.ok('nobody waits after: ' || x, not app._agent_says_person(x)) from unnest(array['Our team writes the price after seeing the details, and the quote is free.', 'Once you send your dates, we have passed that on in a minute.', 'We have sent it to your email on Monday.', 'The keys are passed on at check-in.', 'We asked our team to always wear shoe covers.', 'We are handing it over at check-in.', 'We passed them on to you with no markup.', 'We have shared this link to our pricing page.']) x;

-- A closed chat ends its To do unless the visitor left an address, and a chat an agent holds closes after a week
insert into app.chat_conversation (id, status, closed_at, closed_reason, assigned_to, created_at, last_message_at, visitor_seen_at, email)
  select x.id::uuid, x.status, case when x.status = 'closed' then now() end, case when x.status = 'closed' then case when x.email is null then 'staff' else 'follow_up' end end, (select id from app.staff where email like '%agents.invalid' limit 1), now() - x.age, now() - x.age, now() - x.age, x.email
    from (values ('00000000-0000-4000-8000-00000000e001', 'closed', interval '1 hour', null), ('00000000-0000-4000-8000-00000000e002', 'human', interval '6 days', null),
                 ('00000000-0000-4000-8000-00000000e003', 'human', interval '8 days', null), ('00000000-0000-4000-8000-00000000e004', 'human', interval '8 days', 'held@example.test'), ('00000000-0000-4000-8000-00000000e005', 'closed', interval '1 hour', 'left@example.test')) x(id, status, age, email);
insert into app.agent_item (role, source, source_ref, kind, title, status, created_at, finished_at, outcome)
  select 'support', 'inbox', 'chat:' || id || '@1', 'chat', 'A chat', 'handed_back', now() - interval '30 minutes', now() - interval '25 minutes', 'For a person.' from app.chat_conversation where id::text like '00000000-0000-4000-8000-00000000e00%';
insert into app.agent_call (item_id, tool, hash, state) select id, 'chat_reply', 'x', 'done' from app.agent_item where source_ref like 'chat:00000000-0000-4000-8000-00000000e00%';
insert into app.todo (title, source, kind, role) select 'A chat', 'agent_handback:support:' || split_part(source_ref, '@', 1), 'agent_handback', 'support' from app.agent_item where source_ref like 'chat:00000000-0000-4000-8000-00000000e00%';
select app._agent_handbacks_tick();
select test.eq('the To do of a closed chat is done, not of one whose visitor waits for an email', (select string_agg(right(source, 1), '' order by source) from app.todo where source like 'agent_handback:support:chat:00000000-0000-4000-8000-00000000e00%' and done_at is null), '2345');
select app.job_chat_auto_close();
select test.eq('a week without the visitor closes it', (select string_agg(right(id::text, 1) || ' ' || closed_reason, ', ' order by id) from app.chat_conversation where id in ('00000000-0000-4000-8000-00000000e003', '00000000-0000-4000-8000-00000000e004') and status = 'closed'), '3 visitor_left, 4 follow_up');
select test.eq('six days do not', (select status from app.chat_conversation where id = '00000000-0000-4000-8000-00000000e002'), 'human');
select app._agent_handbacks_tick();
select test.eq('and only the To do nobody can answer ends', (select string_agg(right(source, 1), '' order by source) from app.todo where source like 'agent_handback:support:chat:00000000-0000-4000-8000-00000000e00%' and done_at is null), '245');
-- more ways to give something away, and what may still be said
select test.ok('gives something away too: ' || b, app._agent_gives(lower(b), lower(b)) is not null) from unnest(array[
  'You will be paid in 2 days.', 'You''ll get paid tomorrow.', 'We extended your offer by a week.', 'We can hold that price for you until Friday.', 'Your offer is good for two more days.', 'We will top up your offer.', 'I can bump up the price for you.',
  'There is a bonus for you.', 'You get a bonus with this one.', 'We''ll match that price.', 'We can beat their offer.', 'We owe you one.', 'Expect something extra in your payout.', 'Your money is on its way.', 'Your payout will arrive on Monday.',
  'We''ll add a bonus if you accept today.', 'If you send it this week we''ll top up your offer.', 'Accept today and we''ll give you a bonus, no strings.', 'We''ve upped your offer.', 'We''ll increase our offer for you.', 'We''ll bump it up a bit.', 'We''ll give you a bit extra.', 'You''ll get more than the quote.',
  'I''ve extended it for you by 3 days.', 'Your offer has been extended to Friday.', 'We''ll extend the deadline.', 'We''ll honour that price for another week.', 'I''ve given you until Friday.', 'You will have your money by Friday.', 'Your money should reach you by Friday.', 'The money will be in your account tomorrow.', 'Your payment is being sent today.', 'We''ll pay you today.']) b;
select test.eq('may still be said: ' || b, app._agent_gives(lower(b), lower(b)), null) from unnest(array[
  'Your offer is on your page, with its last day.', 'You can extend your rental on its page.', 'We do not match prices.', 'We cannot extend the offer.', 'There is no bonus.', 'You are paid by e-Transfer after we inspect the device.', 'We keep your booking details on your page.',
  'We match you with a host near you.', 'Your order is on its way.', 'We hold the deposit on your card.', 'The price is open to see on the page.', 'We raise the ladder at the front.', 'You need a little extra time to set it up.', 'Accept the offer on your page, then send the device.',
  'We keep the price list on our site.', 'You are paid by bank transfer.', 'We match the offer to the condition of your phone.', 'We''ll keep your booking for 24 hours while you pay.', 'We can match your price list to the area.', 'We''ll send a bonus card with your flyers.', 'We pay you by e-Transfer once the device is checked.', 'Ask us, and we do not extend offers.']) b;

-- REQ-142 and REQ-143 on this site's own chat: who writes again after the agent read it is seen, also when the item was closed
create temp table six_i as select i.id, i.source_ref from app.agent_item i join app.agent_call c on c.item_id = i.id and c.state = 'read' and c.theirs is not null join app.agent_tool t on t.role = i.role and t.tool = c.tool and t.tag = 'chat'
  where i.source = 'inbox' -- one whose visitor wrote nothing after the read (earlier tests leave others too, in no fixed order)
    and split_part(c.theirs, ':', 1)::int = (select count(*) from app.chat_message m where m.conversation_id::text = substring(i.source_ref from '[0-9a-f-]{36}') and m.sender = 'visitor') order by i.id limit 1;
select test.eq('their words in our chat are known', (select count(*) from six_i), 1::bigint);
select test.ok('nothing new: nothing to read again', app._agent_wrote_again(i) is null) from app.agent_item i join six_i s on s.id = i.id where i.status <> 'queued';
do $$ declare m app.chat_message; begin
  select x.* into m from app.chat_message x, six_i s where to_jsonb(x)::text like '%' || substring(s.source_ref from '[0-9a-f-]{36}') || '%' and coalesce(to_jsonb(x) ->> 'sender', to_jsonb(x) ->> 'author') in ('visitor', 'guest') limit 1;
  insert into app.chat_message overriding system value select (jsonb_populate_record(m, jsonb_build_object('body', 'One more thing: do you work on Sunday?', 'at', clock_timestamp(), 'created_at', clock_timestamp(),
    'id', case when pg_typeof(m.id)::text = 'uuid' then to_jsonb(gen_random_uuid()) else (select to_jsonb(max((to_jsonb(y) ->> 'id')::bigint) + 100000) from app.chat_message y) end))).*;
end $$;
select test.ok('and their new message is seen', app._agent_wrote_again(i) is not null) from app.agent_item i join six_i s on s.id = i.id;
select test.ok('the website''s AI never says it: ' || x, app.site_words_error(x) is not null) from unnest(array['Your deposit has been paid in full.', 'We will refund you today.', 'You still owe the rest.']) x;
select test.ok('and this it may say', app.site_words_error('Yes, we work on Sundays. Everything is on our website.') is null);
drop table six_i;
select test.ok('one refund is asked for once', exists (select 1 from pg_trigger where tgrelid = 'app.refund_ask'::regclass and tgname = 'refund_ask_once' and tgenabled = 'O'));

-- a lead nobody answered is found for 60 days
do $$ declare v uuid; v2 uuid; begin
  insert into app.lead (name, email, message, created_at) values ('Old Asker', 'old.asker@' || 'agents-guest.ca', 'Do you still answer?', now() - interval '40 days') returning id into v;
  insert into app.lead (name, email, message, created_at) values ('Older Asker', 'older.asker@' || 'agents-guest.ca', 'Do you still answer?', now() - interval '70 days') returning id into v2;
  perform test.ok('a lead of 40 days ago without an answer is still found', exists (select 1 from app.agent_role r, app._agent_work(r.role) w where w.source = 'inbox' and w.ref like 'lead:' || v || '@%'));
  perform test.ok('one of 70 days ago is left', not exists (select 1 from app.agent_role r, app._agent_work(r.role) w where w.source = 'inbox' and w.ref like 'lead:' || v2 || '@%'));
end $$;
