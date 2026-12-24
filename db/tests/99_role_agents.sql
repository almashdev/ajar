-- 0129 (REQ-050): one agent for every staff role. The kit's own check first (every tool works in its role, none can move money),
-- then Ajar: each wait is listed for one role and gone once answered, each role finishes one item through app.agent_op, and an
-- agent's account is never treated as a person.
select test.suite('role agents');
select set_config('agents.roles', 'admin,support,trust_safety,finance,marketing', false);
\ir ../../node_modules/@almash/kit/src/sql/checks/role-agents.sql

insert into app.staff (id, email, name, role, owner, active) values (test.id('ra:admin'), 'ra-admin@example.test', 'Ana Admin', 'admin', false, true), (test.id('ra:sup'), 'ra-support@example.test', 'Sol Support', 'support', false, true);
-- trained and on (in this test database only)
insert into app.academy_attempt (staff_id, section_id, correct, total, score_bps, passed, answers)
  select distinct r.staff_id, ps.section_id, 1, 1, 10000, true, '[]'::jsonb from app.agent_role r join app.academy_path p on r.role = any (p.roles) join app.academy_path_section ps on ps.path_code = p.code;
select test.throws('staff cannot switch an agent on', $$select app.agent_desk_do(test.id('ra:sup'), 'switch', '{"role": "support", "on": true}')$$, 'administrators');
select test.eq('an Admin switches a trained agent on', (select count(*) from app.agent_role r, lateral app.agent_desk_do(test.id('ra:admin'), 'switch', jsonb_build_object('role', r.role, 'on', true)) x where x ->> 'ok' = 'true'), 5::bigint);
update app.agent_role set max_per_day = 500, max_per_hour = 120;

-- ---- an agent is not a person
select id as ra_agent from app.staff where email like 'agent-support%agents.invalid' \gset
select app.api('notify', jsonb_build_object('rows', (select jsonb_agg(jsonb_build_object('to', email, 'subject', 'Listing to review: Agents', 'html', 'x', 'text', 'x', 'category', 'staff', 'code', 'staff_listing_ready_for_review')) from app.staff where email like '%agents.invalid' or email = 'ra-support@example.test')));
select test.eq('a staff email goes to the people only', (select string_agg(to_address, ',') from app.notification_outbox where subject = 'Listing to review: Agents'), 'ra-support@example.test');
select test.eq('and an agent has no line in the daily email', (select count(*) from app.admin_digest_line d join app.agent_role r on r.staff_id = d.staff_id), 0::bigint);
insert into app.alert (staff_id, code, tier, title) values (:'ra_agent', 'lead_new', 'urgent', 'A new lead'), (test.id('ra:sup'), 'lead_new', 'urgent', 'A new lead');
select test.eq('no alert reaches an agent, a person gets theirs', (select string_agg(s.email, ',') from app.alert a join app.staff s on s.id = a.staff_id where s.id in (:'ra_agent', test.id('ra:sup'))), 'ra-support@example.test');
select test.ok('no agent on the Team page or in the academy progress', app.door(test.id('ra:admin'), 'aal2', 'admin_read', 'staff', '{}')::text !~ 'agents\.invalid|Agent: ' and app.learn_admin(test.id('ra:admin'))::text !~ 'Agent: ');
select test.ok('no agent among the people the hub counts', app.api('int_staff', '{}')::text !~ 'agents\.invalid|Agent: ');

-- ---- one wait for each inbox source
insert into app.account (id, email, name, email_verified_at, lister_status, lister_type) values (test.id('ra:lister'), 'ra-lister@example.test', 'Lil Lister', now(), 'approved', 'individual'), (test.id('ra:renter'), 'ra-renter@example.test', 'Rae Renter', now(), 'none', null);
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
  select test.id('ra:item'), test.id('ra:lister'), 'published', 'ra-tile-cutter', 'Tile cutter', 'tools', (select id from app.place limit 1), 'good', 'A tile cutter for floor and wall tiles up to 60 cm.', 2500, now() - interval '3 days';
insert into app.rent_request (id, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, answered_at, created_at) values
  (test.id('ra:talk'), test.id('ra:item'), test.id('ra:renter'), test.id('ra:lister'), current_date + 20, current_date + 21, 'accepted', 2500, 5000, now(), now() - interval '2 days'),
  (test.id('ra:live'), test.id('ra:item'), test.id('ra:renter'), test.id('ra:lister'), current_date + 30, current_date + 31, 'confirmed', 2500, 5000, now(), now() - interval '2 days'),
  (test.id('ra:quiet'), test.id('ra:item'), test.id('ra:renter'), test.id('ra:lister'), current_date + 40, current_date + 41, 'new', 2500, 5000, null, now() - interval '4 days');
insert into app.rent_request_message (request_id, from_role, body, at) values (test.id('ra:talk'), 'renter', 'Where do I sign the terms?', now() - interval '3 hours'), (test.id('ra:live'), 'renter', 'Can I bring my own blade?', now() - interval '3 hours');
insert into app.lead (id, form, source, name, email, message, created_at) values (test.id('ra:lead'), 'contact', 'website', 'Quin Question', 'ra-quin@example.test', 'Do you have trailers?', now() - interval '1 hour');
insert into app.chat_conversation (id, status, name, email, human_requested_at, visitor_seen_at) values (test.id('ra:chat'), 'waiting', 'Vi Visitor', 'ra-vi@example.test', now() - interval '20 minutes', now() - interval '15 minutes');
insert into app.chat_message (conversation_id, sender, body, at) values (test.id('ra:chat'), 'visitor', 'How do I list my drill?', now() - interval '20 minutes');
create function pg_temp.waits(p_ref text) returns text language sql as $$
  select coalesce((select string_agg(r.role || ':' || w.source, ',' order by r.role) from app.agent_role r cross join lateral app._agent_work(r.role) w where split_part(w.ref, '@', 1) = p_ref), 'nobody') $$;
select test.eq('a live chat waits for Support only', pg_temp.waits('chat:' || test.id('ra:chat')), 'support:inbox');
select test.eq('a message before payment waits for Support only', pg_temp.waits('rental:' || test.id('ra:talk')), 'support:inbox');
select test.eq('a message on a paid rental waits for Trust and Safety only', pg_temp.waits('rental:' || test.id('ra:live')), 'trust_safety:inbox');
select test.eq('a request nobody answered waits for Support only', pg_temp.waits('request:' || test.id('ra:quiet')), 'support:inbox');
select test.eq('a question from a form waits for Support only', pg_temp.waits('lead:' || test.id('ra:lead')), 'support:inbox');
select test.ok('the detail names the record and the tool', (select detail from app._agent_work('support') where ref like 'lead:' || test.id('ra:lead') || '@%') ~ ('with lead, id ' || test.id('ra:lead')));
update app.rent_request_message set body = 'Thanks!' where request_id = test.id('ra:talk');
select test.eq('a thank you needs no answer', pg_temp.waits('rental:' || test.id('ra:talk')), 'nobody');
update app.rent_request_message set body = 'Where do I sign the terms?', at = now() - interval '15 days' where request_id = test.id('ra:talk');
select test.eq('nor does a wait of over 14 days', pg_temp.waits('rental:' || test.id('ra:talk')), 'nobody');
update app.rent_request_message set at = now() - interval '3 hours' where request_id = test.id('ra:talk');

insert into app.chat_conversation (id, status) values (test.id('ra:bye'), 'waiting');
insert into app.chat_message (conversation_id, sender, body, at) values (test.id('ra:bye'), 'visitor', 'Ok, thanks!', now() - interval '20 minutes');
select test.eq('a chat that ends with thanks needs no answer', pg_temp.waits('chat:' || test.id('ra:bye')), 'nobody');

-- ---- the steps of the runner, by the agent's own key
create function pg_temp.op(p_role text, p_op text, p_args jsonb default '{}') returns jsonb language sql as $$ select app.agent_op(md5(p_role) || md5(p_role), p_op, p_args) $$;
create function pg_temp.sweep() returns void language plpgsql as $$ begin update app.agent_setting set swept_at = null; perform pg_temp.op('admin', 'sweep'); end $$;
create function pg_temp.take(p_role text, p_ref text) returns uuid language plpgsql as $$
declare v jsonb; begin
  perform pg_temp.sweep();
  update app.agent_item set priority = 1, created_at = now() - interval '1 year' where role = p_role and status = 'queued' and split_part(coalesce(source_ref, number), '@', 1) = p_ref;
  v := pg_temp.op(p_role, 'next');
  if (select split_part(coalesce(source_ref, number), '@', 1) from app.agent_item where id = (v #>> '{item,id}')::uuid) is distinct from p_ref then raise exception 'next gave %', v; end if;
  return (v #>> '{item,id}')::uuid; end $$;
create function pg_temp.call(p_role text, p_item uuid, p_tool text, p_args jsonb, p_confirm boolean default false) returns jsonb language sql as $$
  select pg_temp.op(p_role, 'call', jsonb_build_object('id', p_item, 'tool', p_tool, 'args', p_args, 'confirm', p_confirm)) $$;
create function pg_temp.said(p jsonb) returns text language sql as $$ select case when p ? 'refused' then 'refused: ' || (p ->> 'message') when p ? 'preview' then 'preview' when p ? 'result' then 'done' else p::text end $$;

-- Support: a live chat
select pg_temp.take('support', 'chat:' || test.id('ra:chat')) as i \gset
select test.ok('a message without reading the chat is refused', pg_temp.said(pg_temp.call('support', :'i', 'chat_reply', jsonb_build_object('id', test.id('ra:chat'), 'text', 'Press Become a lister.'))) ~ 'read chat');
select pg_temp.call('support', :'i', 'chat', jsonb_build_object('id', test.id('ra:none')));
select test.ok('a chat that does not exist is no record', pg_temp.said(pg_temp.call('support', :'i', 'chat_reply', jsonb_build_object('id', test.id('ra:chat'), 'text', 'Press Become a lister.'))) ~ 'read chat');
select test.ok('Support opens the chat', pg_temp.call('support', :'i', 'chat', jsonb_build_object('id', test.id('ra:chat'))) #>> '{result,messages,0,body}' = 'How do I list my drill?');
select test.ok('a price without the facts is refused', pg_temp.said(pg_temp.call('support', :'i', 'chat_reply', jsonb_build_object('id', test.id('ra:chat'), 'text', 'It costs $5.'))) ~ 'read record');
select test.ok('the facts hold the numbers an Admin can change', (pg_temp.call('support', :'i', 'facts', '{}') #>> '{result,numbers,lister_answers_within_hours}')::int = app.setting_int('request_expiry_hours'));
select test.eq('Support sees the answer as a preview', pg_temp.said(pg_temp.call('support', :'i', 'chat_reply', jsonb_build_object('id', test.id('ra:chat'), 'text', 'Press Become a lister on the home page.'))), 'preview');
select test.eq('and nothing is sent yet', (select count(*) from app.chat_message where conversation_id = test.id('ra:chat') and sender = 'staff'), 0::bigint);
select test.eq('it is still open for a person', pg_temp.waits('chat:' || test.id('ra:chat')), 'support:inbox');
select pg_temp.call('support', :'i', 'chat_reply', jsonb_build_object('id', test.id('ra:chat'), 'text', 'Press Become a lister on the home page.'), true) as r \gset
select test.eq('confirmed: the visitor who left gets it by email too', (:'r')::jsonb #>> '{result,notices,0,code}', 'customer_chat_reply');
select test.eq('the answer is in the chat, once', (select count(*) || ' ' || max(body) from app.chat_message where conversation_id = test.id('ra:chat') and sender = 'staff'), '1 Press Become a lister on the home page.');
select test.ok('a second answer to the same person is refused', pg_temp.said(pg_temp.call('support', :'i', 'chat_reply', jsonb_build_object('id', test.id('ra:chat'), 'text', 'Anything else?'))) ~ 'already answered');
select test.ok('the visitor reads the Ajar team, not an account name', app.chat_messages_json(test.id('ra:chat'), 0, false)::text ~ 'Ajar team' and app.chat_messages_json(test.id('ra:chat'), 0, false)::text !~ 'Agent');
select test.eq('Support finishes', pg_temp.op('support', 'finish', jsonb_build_object('id', :'i', 'result', 'done', 'summary', 'Told the visitor where to list a drill.')) ->> 'status', 'done');
select test.eq('an answered chat waits for nobody', pg_temp.waits('chat:' || test.id('ra:chat')), 'nobody');
select app.chat_staff_do(test.id('ra:sup'), 'reply', jsonb_build_object('id', test.id('ra:chat'), 'body', 'I can help you here.'));
select test.eq('a person takes the chat over from an agent', (select assigned_to from app.chat_conversation where id = test.id('ra:chat')), test.id('ra:sup'));
-- Support: the other three sources, and a refusal from another role's work
select pg_temp.take('support', 'lead:' || test.id('ra:lead')) as i \gset
select pg_temp.call('support', :'i', 'lead', jsonb_build_object('id', test.id('ra:lead')));
select test.ok('a tool of another role is refused', pg_temp.said(pg_temp.call('support', :'i', 'approvals', '{}')) ~ 'not one of yours');
select test.throws('and the door refuses it too', format($$select app._agent_door(%L, 'staff_read', 'approvals', '{}')$$, :'ra_agent'), 'role cannot');
select test.throws('a lead is never assigned to an agent', format($$select app.door(test.id('ra:admin'), 'aal2', 'staff_do', 'lead_assign', jsonb_build_object('id', test.id('ra:lead'), 'staff_id', %L))$$, :'ra_agent'), 'does not hold a role');
select test.ok('the list of people for a lead has no agent', app.door(test.id('ra:admin'), 'aal2', 'staff_read', 'lead', jsonb_build_object('id', test.id('ra:lead')))::text !~ 'Agent: ');
select pg_temp.call('support', :'i', 'lead_reply', jsonb_build_object('id', test.id('ra:lead'), 'text', 'Yes, listers rent trailers on Ajar. Search for trailer.'));
select test.eq('Support answers a question by email', pg_temp.call('support', :'i', 'lead_reply', jsonb_build_object('id', test.id('ra:lead'), 'text', 'Yes, listers rent trailers on Ajar. Search for trailer.'), true) #>> '{result,notices,0,code}', 'customer_lead_reply');
select test.eq('the lead is contacted and nobody waits', (select status from app.lead where id = test.id('ra:lead')) || ' ' || pg_temp.waits('lead:' || test.id('ra:lead')), 'contacted nobody');
select pg_temp.op('support', 'finish', jsonb_build_object('id', :'i', 'result', 'done', 'summary', 'Answered.'));
insert into app.rent_request_message (request_id, from_role, body) values (test.id('ra:talk'), 'staff', 'Open the rental page and press Sign.'), (test.id('ra:quiet'), 'staff', 'We asked the lister for an answer.');
select test.eq('a message and a request a person answered wait for nobody', pg_temp.waits('rental:' || test.id('ra:talk')) || ' ' || pg_temp.waits('request:' || test.id('ra:quiet')), 'nobody nobody');

-- Trust and Safety: a message on a paid rental
select pg_temp.take('trust_safety', 'rental:' || test.id('ra:live')) as i \gset
select pg_temp.call('trust_safety', :'i', 'rental', jsonb_build_object('id', test.id('ra:live')));
select test.ok('a day in a message needs the facts of the rental', pg_temp.said(pg_temp.call('trust_safety', :'i', 'rental_message', jsonb_build_object('id', test.id('ra:live'), 'to', 'lister', 'text', 'Please answer today.'))) ~ 'rental_facts');
select pg_temp.call('trust_safety', :'i', 'rental_facts', jsonb_build_object('id', test.id('ra:live')));
select test.ok('a rental that nobody read gets no message, though another was read', pg_temp.said(pg_temp.call('trust_safety', :'i', 'rental_message', jsonb_build_object('id', test.id('ra:quiet'), 'to', 'renter', 'text', 'Hello.'))) ~ 'You have not read');
select test.ok('a phone number is refused', pg_temp.said(pg_temp.call('trust_safety', :'i', 'rental_message', jsonb_build_object('id', test.id('ra:live'), 'to', 'lister', 'text', 'Text +1 555 010 0199.'))) ~ 'phone number');
select test.ok('a long dash is refused', pg_temp.said(pg_temp.call('trust_safety', :'i', 'rental_message', jsonb_build_object('id', test.id('ra:live'), 'to', 'lister', 'text', 'Please answer ' || chr(8212) || ' thank you.'))) ~ 'No long dashes');
select test.ok('a promise Ajar never makes is refused', pg_temp.said(pg_temp.call('trust_safety', :'i', 'rental_message', jsonb_build_object('id', test.id('ra:live'), 'to', 'lister', 'text', 'We guarantee it.'))) ~ 'never says that');
select pg_temp.call('trust_safety', :'i', 'rental_message', jsonb_build_object('id', test.id('ra:live'), 'to', 'lister', 'text', 'The renter asks to use their own blade. Please answer today.'));
select test.eq('the lister is asked, by email too', pg_temp.call('trust_safety', :'i', 'rental_message', jsonb_build_object('id', test.id('ra:live'), 'to', 'lister', 'text', 'The renter asks to use their own blade. Please answer today.'), true) #> '{result,notices}' -> 0 -> 'to', '["ra-lister@example.test"]'::jsonb);
select test.eq('Trust and Safety finishes', pg_temp.op('trust_safety', 'finish', jsonb_build_object('id', :'i', 'result', 'done', 'summary', 'Asked the lister.')) ->> 'status', 'done');
select test.eq('the message is on the rental and nobody waits', (select count(*)::text from app.rent_request_message where request_id = test.id('ra:live') and from_role = 'staff') || ' ' || pg_temp.waits('rental:' || test.id('ra:live')), '1 nobody');

-- Marketing: an item type a lister asked for
insert into app.catalog_item (id, category_id, name, status, requested_by) values (test.id('ra:cat'), 'tools', 'Carpet stretcher RA', 'requested', test.id('ra:lister'));
insert into app.todo (id, title, kind, role, url, subject, source, priority, created_at) values (test.id('ra:todo'), 'A lister asked for an item type: Carpet stretcher RA', 'catalog_request', 'marketing', '/staff/catalog', 'catalog:' || test.id('ra:cat'), 'catalog', 1, now() - interval '1 hour') on conflict do nothing;
select t.id as ra_todo from app.todo t where t.subject = 'catalog:' || test.id('ra:cat') and t.done_at is null \gset
update app.todo set created_at = now() - interval '1 hour', priority = 1 where id = :'ra_todo';
select test.eq('an item type waits for Marketing only', pg_temp.waits(:'ra_todo'), 'marketing:todo');
select pg_temp.take('marketing', :'ra_todo') as i \gset
select test.ok('Marketing reads the request', pg_temp.call('marketing', :'i', 'catalog', '{"q": "carpet"}') #> '{result,requests}' @> '[{"name": "Carpet stretcher RA"}]');
select test.eq('Marketing previews a yes', pg_temp.said(pg_temp.call('marketing', :'i', 'catalog_yes', jsonb_build_object('id', test.id('ra:cat'), 'name', 'Carpet stretcher'))), 'preview');
select test.eq('and confirms it', pg_temp.said(pg_temp.call('marketing', :'i', 'catalog_yes', jsonb_build_object('id', test.id('ra:cat'), 'name', 'Carpet stretcher'), true)), 'done');
select test.eq('Marketing finishes', pg_temp.op('marketing', 'finish', jsonb_build_object('id', :'i', 'result', 'done', 'summary', 'Added the item type.')) ->> 'status', 'done');
select test.eq('the item type is in the catalog and the To do is closed', (select status || ' ' || name from app.catalog_item where id = test.id('ra:cat')) || ' ' || pg_temp.waits(:'ra_todo'), 'active Carpet stretcher nobody');

-- Finance: a question from a colleague (every Finance To do moves money, so a person has them)
select test.eq('no Finance To do goes to an agent', (select count(*) from app._agent_work('finance') where source = 'todo'), 0::bigint);
select app.agent_desk_do(test.id('ra:admin'), 'ask', jsonb_build_object('role', 'finance', 'title', 'Is anything paid on this rental?', 'detail', 'Rental ' || test.id('ra:live'))) ->> 'number' as n \gset
select pg_temp.take('finance', :'n') as i \gset
select pg_temp.call('finance', :'i', 'rental', jsonb_build_object('id', test.id('ra:live')));
select test.eq('Finance previews a note', pg_temp.said(pg_temp.call('finance', :'i', 'rental_note', jsonb_build_object('id', test.id('ra:live'), 'text', 'Checked: no payment on record.'))), 'preview');
select test.eq('and confirms it', pg_temp.said(pg_temp.call('finance', :'i', 'rental_note', jsonb_build_object('id', test.id('ra:live'), 'text', 'Checked: no payment on record.'), true)), 'done');
select test.eq('Finance finishes', pg_temp.op('finance', 'finish', jsonb_build_object('id', :'i', 'result', 'done', 'summary', 'Nothing is paid.')) ->> 'status', 'done');
select test.ok('the note is on the rental, for staff only', exists (select 1 from app.rent_request_message where request_id = test.id('ra:live') and staff_only and body = 'Checked: no payment on record.'));

-- Admin: only previews, and gives a person the rest
select app.agent_desk_do(test.id('ra:admin'), 'ask', '{"role": "admin", "title": "Draft a note on this rental"}') ->> 'number' as n \gset
select pg_temp.take('admin', :'n') as i \gset
select pg_temp.call('admin', :'i', 'rental', jsonb_build_object('id', test.id('ra:live')));
select test.eq('Admin previews', pg_temp.said(pg_temp.call('admin', :'i', 'rental_note', jsonb_build_object('id', test.id('ra:live'), 'text', 'A draft.'))), 'preview');
select test.ok('Admin can never confirm', pg_temp.said(pg_temp.call('admin', :'i', 'rental_note', jsonb_build_object('id', test.id('ra:live'), 'text', 'A draft.'), true)) ~ 'only preview');
select test.eq('Admin gives it to a person', pg_temp.op('admin', 'finish', jsonb_build_object('id', :'i', 'result', 'hand_back', 'summary', 'The note is ready to add.')) ->> 'status', 'handed_back');
select test.eq('who gets one To do with the words of the agent', (select kind || ' ' || role || ' ' || detail from app.todo where source = 'agent_handback:admin:' || :'n' and done_at is null), 'agent_handback admin The note is ready to add.');
select test.eq('and no agent takes it up again', (select pg_temp.waits(id::text) from app.todo where source = 'agent_handback:admin:' || :'n'), 'nobody');

-- ---- an agent never closes a To do that means money, or one whose work is not done
insert into app.todo (id, title, kind, role, subject, source) values (test.id('ra:pay'), 'Send a payout by hand', 'task', 'finance', 'ra-pay', 'ra'), (test.id('ra:late'), 'Late', 'late_return', 'trust_safety', 'late_return:' || test.id('ra:live'), 'ra');
update app.rent_request set status = 'active' where id = test.id('ra:live');
select test.throws('a To do of a person stays open', $$select app._agent_door((select staff_id from app.agent_role where role = 'admin'), 'staff_do', 'todo_close', jsonb_build_object('id', test.id('ra:pay')))$$, 'A person does this');
select test.throws('a late item that is not back stays open', $$select app._agent_door((select staff_id from app.agent_role where role = 'trust_safety'), 'staff_do', 'todo_close', jsonb_build_object('id', test.id('ra:late')))$$, 'not back');
insert into app.todo (id, title, kind, role, subject, source) values (test.id('ra:gone'), 'Cancelled', 'cancelled', 'support', 'cancelled:' || test.id('ra:talk'), 'ra');
insert into app.payment (reference, kind, method, status, amount_cents, captured_cents, recorded_by) values ('RA-PAID', 'manual', 'etransfer', 'succeeded', 100, 100, test.id('ra:admin'));
insert into app.refund_ask (request_id, payment_id, amount_cents, reason, status) select test.id('ra:talk'), id, 100, 'Cancelled early', 'waiting' from app.payment where reference = 'RA-PAID';
select test.throws('a cancelled rental with a refund that waits stays open', $$select app._agent_door((select staff_id from app.agent_role where role = 'support'), 'staff_do', 'todo_close', jsonb_build_object('id', test.id('ra:gone')))$$, 'not finished');
update app.refund_ask set status = 'done' where request_id = test.id('ra:talk');
select app._agent_door((select staff_id from app.agent_role where role = 'support'), 'staff_do', 'todo_close', jsonb_build_object('id', test.id('ra:gone')));
select test.ok('and closes when the refund is done', (select done_at is not null from app.todo where id = test.id('ra:gone')));
select test.eq('an agent asks a person once about a record', (select x ->> 'ok' from app._agent_own((select staff_id from app.agent_role where role = 'finance'), 'ask_person', jsonb_build_object('role', 'trust_safety', 'title', 'Check the hold', 'detail', 'The hold failed on this rental.', 'about', 'rental', 'record', test.id('ra:live'))) x), 'true');
select test.throws('and not twice', $$select app._agent_own((select staff_id from app.agent_role where role = 'finance'), 'ask_person', jsonb_build_object('role', 'trust_safety', 'title', 'Check the hold', 'detail', 'The hold failed on this rental.', 'about', 'rental', 'record', test.id('ra:live')))$$, 'already has');
select test.throws('a person cannot use the agents'' own calls', $$select app._agent_own(test.id('ra:sup'), 'chats', '{}')$$, 'access');

-- a payout To do, by the engine's own rule: refused even when the kind would be an agent's
insert into app.todo (id, title, kind, role, subject, source) values (test.id('ra:sent'), 'Send a payout by hand', 'cancelled', 'support', 'cancelled:' || test.id('ra:talk'), 'payout:ra');
select app.agent_desk_do(test.id('ra:admin'), 'ask', '{"role": "support", "title": "Close the payout To do"}') ->> 'number' as n \gset
select pg_temp.take('support', :'n') as i \gset
select test.ok('an agent cannot close a payout To do', pg_temp.said(pg_temp.call('support', :'i', 'todo_close', jsonb_build_object('id', test.id('ra:sent')))) ~ 'about money');
select pg_temp.op('support', 'finish', jsonb_build_object('id', :'i', 'result', 'hand_back', 'summary', 'A person sends the payout.'));
select test.ok('Support staff see what their agent handed back, though an Admin asked', app.agent_overview(test.id('ra:sup')) -> 'items' @> jsonb_build_array(jsonb_build_object('number', :'n', 'status', 'handed_back')));
update app.todo set done_at = now() where id = test.id('ra:sent') or source = 'agent_handback:support:' || :'n';

-- ---- the daily check: in the morning only, and only with something in it
update app.rent_request set status = 'confirmed', start_date = current_date + 30, signed_at = null, deposit_error = null where id = test.id('ra:live');
create function pg_temp.at(p_hour int) returns timestamptz language sql as $$ select ((now() at time zone 'America/Toronto')::date + make_interval(hours => p_hour)) at time zone 'America/Toronto' $$;
update app.rent_request set start_date = (now() at time zone 'America/Toronto')::date + 1, end_date = (now() at time zone 'America/Toronto')::date + 2 where id = test.id('ra:live');
select test.ok('Trust and Safety checks a pickup with unsigned terms', (select detail from app._agent_routine('trust_safety', pg_temp.at(9))) ~ test.id('ra:live')::text);
select test.eq('one check a day', (select ref from app._agent_routine('trust_safety', pg_temp.at(9))), 'daily:trust_safety:' || (now() at time zone 'America/Toronto')::date);
select test.eq('not at night', (select count(*) from app._agent_routine('trust_safety', pg_temp.at(3))), 0::bigint);
select test.ok('Marketing checks new listings without search copy', (select detail from app._agent_routine('marketing', pg_temp.at(9))) is null or (select detail from app._agent_routine('marketing', pg_temp.at(9))) ~ 'search copy|social post');
insert into app.payout (party_id, amount_cents, eligible_at, reference, status, error) values (test.id('ra:lister'), 1000, now(), 'RA-PAYOUT', 'failed', 'Account not ready');
select test.ok('Finance checks a payout that failed', (select detail from app._agent_routine('finance', pg_temp.at(9))) ~ 'RA-PAYOUT');

-- ---- the website's role reaches the three entries and nothing behind them
set role service_role;
select test.eq('the runner without a key gets nothing', app.agent_op(repeat('0', 64), 'alive') ->> 'status', '401');
select test.ok('staff see only the agent of their role', jsonb_array_length(app.agent_overview(test.id('ra:sup')) -> 'roles') = 1 and app.agent_overview(test.id('ra:sup')) #>> '{roles,0,role}' = 'support');
select test.eq('an Admin sees every agent', jsonb_array_length(app.agent_overview(test.id('ra:admin')) -> 'roles'), 5);
select test.throws('no direct read of the agents', 'select 1 from app.agent_role', 'permission denied');
select test.throws('no direct call behind them', $$select app._agent_work('support')$$, 'permission denied');
reset role;
-- leave the test database as other suites expect it
update app.agent_role set enabled = false;
delete from app.agent_item;
update app.todo set done_at = now() where subject in ('ra-pay', 'late_return:' || test.id('ra:live'), 'agent_ask:trust_safety:' || test.id('ra:live')) and done_at is null;
