-- Five agents in place of one for every staff role (REQ-162, REQ-145, REQ-046). The kit's own tests cover the engine. Here: every kind of
-- work Ajar's agents had still belongs to exactly one agent, before Sales is on and after; the Admin desk and Sales do it through the
-- site's own tools; who wants to list, whose number it is, the prices, and the weekly work of growth.
select test.suite('five agents');
update app.agent_item set status = 'failed' where status in ('queued', 'running'); -- what the files before this one left
update app.staff set active = true where id in (select staff_id from app.agent_role); -- a file before this one switches the accounts of a role off
select app._agent_setup_make((select jsonb_object_agg(role, md5(role) || md5(role)) from app.agent_role where gone_to is null));
insert into app.academy_attempt (staff_id, section_id, correct, total, score_bps, passed, answers)
  select distinct r.staff_id, ps.section_id, 1, 1, 10000, true, '[]'::jsonb from app.agent_role r join app.academy_path p on app._agent_staff_role(r.role) = any (p.roles) join app.academy_path_section ps on ps.path_code = p.code;
select app._agent_switch(role, role <> 'sales') from app.agent_role where gone_to is null;
update app.agent_role set max_per_day = 500, max_per_hour = 120 where true;
select test.eq('the five, each with one key, and the Admin desk', (select string_agg(concat_ws(' ', team, name, role, gone_to, key_hash is not null), ', ' order by team nulls last) from app.agent_role),
  'customer_service Olivia support t, finance Victoria finance t, growth Skye marketing t, operations Gordon trust_safety t, sales Felix sales t, admin trust_safety f');
select test.ok('no name is shown to customers', not exists (select 1 from app.agent_role where name_shown));
select test.eq('Sales works as a colleague of Support', (select s.role from app.staff s join app.agent_role r on r.staff_id = s.id where r.role = 'sales'), 'support');
create function pg_temp.op(p_role text, p_op text, p_args jsonb default '{}') returns jsonb language sql as $$ select app.agent_op(md5(k) || md5(k), p_op, p_args) from (select case p_role when 'admin' then 'trust_safety' else p_role end) x(k) $$;
create function pg_temp.at(p_hour int) returns timestamptz language sql as $$ select ((now() at time zone 'America/Toronto')::date + make_interval(hours => p_hour)) at time zone 'America/Toronto' $$;
create function pg_temp.call(p_role text, p_item uuid, p_tool text, p_args jsonb, p_yes boolean default false) returns jsonb language sql as $$ select pg_temp.op(p_role, 'call', jsonb_build_object('id', p_item, 'tool', p_tool, 'args', p_args, 'confirm', p_yes)) $$;
create function pg_temp.does(p_role text, p_item uuid, p_tool text, p_args jsonb) returns text language plpgsql as $$ -- preview, then confirm, as the runner does
declare v jsonb := pg_temp.call(p_role, p_item, p_tool, p_args); begin
  if v ? 'preview' then v := pg_temp.call(p_role, p_item, p_tool, p_args, true); end if;
  return case when v ? 'result' then 'done' else 'refused: ' || coalesce(v ->> 'message', v::text) end; end $$;
create function pg_temp.item(p_role text, p_source text, p_ref text, p_by uuid default null) returns uuid language sql as $$
  insert into app.agent_item (role, source, source_ref, kind, title, status, claimed_at, asked_by) values (p_role, p_source, p_ref, 'check', 'Five agents check', 'running', now(), p_by) returning id $$;

-- ---- one of each kind of work
insert into app.account (id, email, name, phone, email_verified_at, lister_status, lister_type) values (test.id('fa:lister'), 'fa-lister@example.test', 'Lil Lister', '+15550102001', now(), 'approved', 'individual')
  , (test.id('fa:r1'), 'fa-r1@example.test', 'Rae Renter', '+15550102002', now(), 'none', null), (test.id('fa:r2'), 'fa-r2@example.test', 'Rex Renter', '+15550102003', now(), 'none', null), (test.id('fa:r3'), 'fa-r3@example.test', 'Ria Renter', '+15550102004', now(), 'none', null);
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
  select test.id('fa:item'), test.id('fa:lister'), 'published', 'fa-tile-cutter', 'Tile cutter', 'tools', (select id from app.place limit 1), 'good', 'A tile cutter for floor and wall tiles up to 60 cm.', 2500, now() - interval '3 hours';
insert into app.rent_request (id, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, answered_at, created_at, renter_chased_at, closed_at)
  select test.id('fa:' || x.k), test.id('fa:item'), test.id('fa:' || x.who), test.id('fa:lister'), (now() at time zone 'America/Toronto')::date + x.n, (now() at time zone 'America/Toronto')::date + x.n + 1, x.st, 2500, 5000, case when x.st <> 'new' then now() end, now() - interval '2 days', case when x.k = 'unpaid' then now() - interval '30 hours' end, case when x.st = 'closed' then now() - interval '4 days' end
  from (values ('talk', 'r1', 20, 'accepted'), ('live', 'r2', 1, 'confirmed'), ('quiet', 'r3', 40, 'new'), ('unpaid', 'r1', 50, 'accepted'), ('ended', 'r3', -9, 'closed')) x(k, who, n, st);
insert into app.rent_request_message (request_id, from_role, body, at) values (test.id('fa:talk'), 'renter', 'Where do I sign the terms?', now() - interval '3 hours'), (test.id('fa:live'), 'renter', 'Can I bring my own blade?', now() - interval '3 hours');
insert into app.lead (id, form, source, name, email, phone, message, created_at, status, last_contact_at) values (test.id('fa:lead'), 'contact', 'website', 'Quin Question', 'fa-quin@example.test', '+15550102005', 'Do you have trailers?', now() - interval '1 hour', 'new', null),
  (test.id('fa:list'), 'lister', 'website', 'Lou Lister', 'fa-lou@example.test', '+15550102006', 'I want to buy a drill', now() - interval '1 hour', 'new', null), (test.id('fa:late'), 'contact', 'website', 'Fay Follow', 'fa-fay@example.test', null, 'Can you help me?', pg_temp.at(12) - interval '9 days', 'contacted', pg_temp.at(12) - interval '30 hours');
insert into app.chat_conversation (id, status, name, email, human_requested_at, visitor_seen_at) values (test.id('fa:chat'), 'waiting', 'Vi Visitor', 'fa-vi@example.test', now() - interval '20 minutes', now() - interval '15 minutes');
insert into app.chat_message (conversation_id, sender, body, at) values (test.id('fa:chat'), 'ai', 'I do not know that one.', now() - interval '21 minutes'), (test.id('fa:chat'), 'visitor', 'Which saw fits a small bathroom?', now() - interval '20 minutes');
insert into app.claim (id, request_id, kind, amount_cents, description, created_at) values (test.id('fa:claim'), test.id('fa:live'), 'damage', 1200, 'A scratch on the base plate of the cutter', now() - interval '3 days');
insert into app.payout (id, party_id, amount_cents, eligible_at, reference, status, error) values (test.id('fa:payout'), test.id('fa:lister'), 1100, now(), 'FA-PAYOUT', 'failed', 'Account not ready');

-- The kinds of work of today's agents (docs/changes, "Who took what"). p_sales: which agent has it while Sales is on.
create temp table fa_kinds (desk text, kind text, before text, after text);
insert into fa_kinds values ('support', 'chat', 'support', 'support'), ('support', 'message', 'support', 'support'), ('support', 'request', 'support', 'support'), ('support', 'lead', 'support', 'sales'), ('support', 'follow_up', 'support', 'sales'),
  ('support', 'terms_unsigned', 'support', 'support'), ('support', 'lister_step_stalled', 'support', 'support'), ('support', 'daily', 'support', 'support'), ('trust_safety', 'message', 'trust_safety', 'trust_safety'), ('trust_safety', 'late_return', 'trust_safety', 'trust_safety'),
  ('trust_safety', 'claim_evidence', 'trust_safety', 'trust_safety'), ('trust_safety', 'daily', 'trust_safety', 'trust_safety'), ('finance', 'daily', 'finance', 'finance'), ('marketing', 'catalog_request', 'marketing', 'marketing'), ('marketing', 'social_plan', 'marketing', 'marketing'),
  ('marketing', 'daily', 'marketing', 'marketing'), ('marketing', 'leads', 'marketing', 'marketing'), ('marketing', 'review_asks', 'marketing', 'marketing'), ('admin', 'daily', 'trust_safety', 'trust_safety');
create function pg_temp.holders(p_desk text, p_kind text) returns text language sql as $$ -- the agents that get this kind: of the desk itself, or as what was split from it
  select string_agg(coalesce(r.gone_to, r.role), ',' order by r.role) from app.agent_role r
   where r.role = p_desk and app._agent_holder(p_desk, p_kind) = p_desk or r.split_from = p_desk and p_kind = any (r.split_kinds) and app._agent_holder(p_desk, p_kind) = r.role $$;
select test.eq('before Sales is on, each kind of work has the agent it had', (select string_agg(desk || ' ' || kind || ': ' || coalesce(pg_temp.holders(desk, kind), 'nobody'), ', ') from fa_kinds where pg_temp.holders(desk, kind) is distinct from before), null);
-- the list is whole: every kind that the site makes now is on it
create temp table fa_made as
  select r.role as desk, x.kind, x.ref from app.agent_role r cross join lateral (select i.kind, i.ref from app._agent_inbox(r.role, now()) i union all select i.kind, i.ref from app._agent_routine(r.role, pg_temp.at(9)) i
    union all select i.kind, i.ref from app._agent_follow_work(r.role, pg_temp.at(12)) i union all select i.kind, i.ref from app._agent_weekly(r.role, pg_temp.at(9)) i) x;
select test.eq('no kind of work is missing from the list', (select string_agg(distinct m.desk || ' ' || m.kind, ', ') from fa_made m where not exists (select 1 from fa_kinds k where k.desk = m.desk and k.kind = m.kind)), null);
select test.eq('and the seed above made each kind that is no To do', (select string_agg(k.desk || ' ' || k.kind, ', ') from fa_kinds k where k.kind in ('chat', 'message', 'request', 'lead', 'follow_up', 'daily', 'leads', 'review_asks') and k.desk <> 'admin' and not exists (select 1 from fa_made m where k.desk = m.desk and k.kind = m.kind)), null);
select test.ok('the two checks of the Admin desk are in its routine', (select p.prosrc ~ 'site check failing' and p.prosrc ~ 'self-healing needs a person' from pg_proc p where p.oid = 'app._agent_routine(text, timestamptz)'::regprocedure));
select test.eq('each To do of an agent is for the role on the list', (select string_agg(k.kind, ', ') from fa_kinds k, lateral (select jsonb_populate_record(null::app.todo, jsonb_build_object('kind', k.kind, 'role', k.desk, 'subject', k.kind || ':x:photos')) as t) x
  where k.kind in ('terms_unsigned', 'lister_step_stalled', 'late_return', 'claim_evidence', 'catalog_request', 'social_plan') and app._agent_todo_role(x.t) is distinct from k.desk), null);
select test.eq('a new question waits for Support, once', (select string_agg(r.role, ',') from app.agent_role r, app._agent_work_for(r.role) w where w.ref like 'lead:' || test.id('fa:lead') || '@%'), 'support');

select app._agent_switch('sales', true);
select test.eq('with Sales on, each kind of work has exactly one agent', (select string_agg(desk || ' ' || kind || ': ' || coalesce(pg_temp.holders(desk, kind), 'nobody'), ', ') from fa_kinds where pg_temp.holders(desk, kind) is distinct from after), null);
select test.eq('a new question waits for Sales, once', (select string_agg(r.role, ',') from app.agent_role r, app._agent_work_for(r.role) w where w.ref like 'lead:' || test.id('fa:lead') || '@%'), 'sales');
select test.eq('a chat stays with Support', (select string_agg(r.role, ',') from app.agent_role r, app._agent_work_for(r.role) w where w.ref like 'chat:' || test.id('fa:chat') || '@%'), 'support');
select test.eq('each tool of Sales is the one of Support', (select string_agg(s.tool, ', ') from app.agent_tool s left join app.agent_tool o on o.role = 'support' and o.tool = s.tool where s.role = 'sales' and (o.call, o.name, o.fixed, o.needs, o.params, o.body_key) is distinct from (s.call, s.name, s.fixed, s.needs, s.params, s.body_key)), null);

-- ---- Sales answers a lead from end to end, with its own key
update app.agent_setting set swept_at = null where true; select pg_temp.op('sales', 'sweep');
update app.agent_item set priority = 1, created_at = now() - interval '1 year' where role = 'sales' and source_ref like 'lead:' || test.id('fa:lead') || '@%';
select pg_temp.op('sales', 'next') #>> '{item,id}' as i \gset
select test.eq('it is the question from the form', (select split_part(source_ref, '@', 1) from app.agent_item where id = :'i'), 'lead:' || test.id('fa:lead'));
select pg_temp.call('sales', :'i', 'lead', jsonb_build_object('id', test.id('fa:lead'))), pg_temp.call('sales', :'i', 'facts', '{}');
select test.ok('the facts say at no charge, and never the other word', pg_temp.call('sales', :'i', 'facts', '{}') #>> '{result,at_no_charge}' like '%at no charge%' and pg_temp.call('sales', :'i', 'facts', '{}') -> 'result' -> 'free' is null);
select test.ok('no message says that they can wait with paying', pg_temp.does('sales', :'i', 'lead_reply', jsonb_build_object('id', test.id('fa:lead'), 'text', 'Yes, we have trailers. Please do not send any payment until we write.')) ~ 'refused');
select test.eq('Sales answers', pg_temp.does('sales', :'i', 'lead_reply', jsonb_build_object('id', test.id('fa:lead'), 'text', 'Yes, listers rent trailers on Ajar. Search for trailer, pick your days and send the request. Sending it is at no charge.')), 'done');
select test.eq('and finishes', pg_temp.op('sales', 'finish', jsonb_build_object('id', :'i', 'result', 'done', 'summary', 'Answered and named the next step.')) ->> 'status', 'done');
select test.eq('the lead is contacted', (select status from app.lead where id = test.id('fa:lead')), 'contacted');

-- ---- Support passes a visitor who wants to choose an item to Sales, before it writes
update app.agent_item set status = 'running', claimed_at = now() where role = 'support' and split_part(source_ref, '@', 1) = 'chat:' || test.id('fa:chat') and status = 'queued' returning id as i \gset
select test.ok('the chat goes to Sales', pg_temp.call('support', :'i', 'pass_to', '{"to": "sales", "why": "They want help to choose a saw and have rented nothing yet."}') ? 'passed');
select id as j from app.agent_item where role = 'sales' and split_part(source_ref, '@', 1) = 'chat:' || test.id('fa:chat') and status = 'queued' \gset
update app.agent_item set status = 'running', claimed_at = now() where id = :'j';
select pg_temp.call('sales', :'j', 'chat', jsonb_build_object('id', test.id('fa:chat'))), pg_temp.call('sales', :'j', 'find_items', '{"q": "tile"}');
select test.eq('and Sales answers there', pg_temp.does('sales', :'j', 'chat_reply', jsonb_build_object('id', test.id('fa:chat'), 'text', 'A tile cutter does a small bathroom. Open one, pick your days and send the request.')), 'done');
select pg_temp.op('sales', 'finish', jsonb_build_object('id', :'j', 'result', 'done', 'summary', 'Answered.'));
select pg_temp.item('support', 'inbox', 'rental:' || test.id('fa:talk') || '@1') as i \gset
select test.ok('Finance writes to nobody, so it cannot take a person who waits', pg_temp.call('support', :'i', 'pass_to', '{"to": "finance", "why": "They ask about a payout."}') ? 'refused');
update app.agent_item set status = 'failed' where id = :'i';

-- ---- the Admin desk finishes plain work itself, and money stays with a person
insert into app.staff (id, email, name, role, owner, active) values (test.id('fa:admin'), 'fa-admin@example.test', 'Ana Admin', 'admin', false, true), (test.id('fa:sup'), 'fa-support@example.test', 'Sol Support', 'support', false, true);
select pg_temp.item('admin', 'staff', null, test.id('fa:admin')) as i \gset
select pg_temp.call('admin', :'i', 'lead', jsonb_build_object('id', test.id('fa:late'))), pg_temp.call('admin', :'i', 'team', '{}'), pg_temp.call('admin', :'i', 'rental', jsonb_build_object('id', test.id('fa:live')));
select test.eq('it gives a lead to a person', pg_temp.does('admin', :'i', 'lead_assign', jsonb_build_object('id', test.id('fa:late'), 'staff_id', test.id('fa:sup'))), 'done');
update app.lead set owner_id = null where id = test.id('fa:late');
insert into app.todo (id, title, kind, role, subject, source) values (test.id('fa:todo'), 'Terms not signed', 'terms_unsigned', 'support', 'terms_unsigned:' || test.id('fa:talk'), 'rental'), (test.id('fa:pay'), 'Send a payout by hand', 'task', 'finance', 'fa-pay', 'payout:fa');
select pg_temp.call('admin', :'i', 'todo', jsonb_build_object('id', test.id('fa:todo'))), pg_temp.call('admin', :'i', 'todo', jsonb_build_object('id', test.id('fa:pay')));
select test.ok('a payout To do stays with a person', pg_temp.does('admin', :'i', 'todo_close', jsonb_build_object('id', test.id('fa:pay'))) ~ 'about money');
select test.throws('and no approval can be set free', $$update app.agent_tool set preview = false where role = 'marketing' and tool = 'catalog_yes'$$, 'agent_tool_preview');
select pg_temp.op('admin', 'finish', jsonb_build_object('id', :'i', 'result', 'done', 'summary', 'Given to a person.'));

-- ---- the evening: a follow-up that nobody sent waits for the morning, of Felix as of Olivia, and nobody gets it at night
insert into app.agent_item (role, source, source_ref, kind, title, status) select r, 'routine', 'lead:' || test.id('fa:eve:' || r) || '@follow-1', 'follow_up', 'Follow-up of the evening', 'queued' from unnest(array['support', 'sales']) r;
select pg_temp.item('sales', 'routine', 'lead:' || test.id('fa:eve:begun') || '@follow-1') as i \gset
select pg_temp.call('sales', :'i', 'facts', '{}');
update app.agent_item set status = 'queued' where id = :'i';
select app._agent_follow_watch(pg_temp.at(15));
select test.eq('in the afternoon they stay', (select count(*) from app.agent_item where status = 'queued' and source_ref like any (array['lead:' || test.id('fa:eve:support') || '@%', 'lead:' || test.id('fa:eve:sales') || '@%', 'lead:' || test.id('fa:eve:begun') || '@%'])), 3::bigint);
select app._agent_follow_watch(pg_temp.at(21));
select test.eq('at nine in the evening none is left, for Sales too', (select string_agg(role, ', ') from app.agent_item where source_ref like any (array['lead:' || test.id('fa:eve:support') || '@%', 'lead:' || test.id('fa:eve:sales') || '@%', 'lead:' || test.id('fa:eve:begun') || '@follow-1'])), null);
select test.ok('the one that was begun keeps its record', (select status = 'cancelled' and source_ref like '%@evening-%' from app.agent_item where id = :'i'));

-- ---- the page shows the five, with the Admin desk on the card of Operations
select test.eq('the page has one card for each agent', (select string_agg(x ->> 'name', ', ' order by x ->> 'name') from jsonb_array_elements(app.agent_overview(test.id('fa:admin')) -> 'roles') x), 'Felix, Gordon, Olivia, Skye, Victoria');

-- ---- who wants to list is no customer, whatever they typed
select test.eq('the form says who wants to list', (select string_agg(coalesce(app._agent_supply(l), 'a customer'), ', ' order by l.form) from app.lead l where l.id in (test.id('fa:lead'), test.id('fa:list'))), 'a customer, somebody who may list their own items');
select test.ok('and the item tells the agent', (select w.detail like 'They want to work with us: somebody who may list%' from app._agent_work_for('sales') w where w.ref like 'lead:' || test.id('fa:list') || '@%'));

-- ---- whose number it is, and who serves them
select test.eq('a paid rental: Operations', (select role || ' ' || conv from app._agent_call_who('+15550102003')), 'trust_safety rental:' || test.id('fa:live'));
select test.eq('before payment: Support, the nearest first', (select role || ' ' || conv from app._agent_call_who('+15550102002')), 'support rental:' || test.id('fa:talk'));
select test.eq('a request nobody answered, as its own wait names it', (select conv from app._agent_call_who('+15550102004')), 'request:' || test.id('fa:quiet'));
select test.eq('a lead: Sales', (select role || ' ' || conv from app._agent_call_who('+15550102005')), 'sales lead:' || test.id('fa:lead'));
select test.eq('an unknown number: nobody', (select count(*) from app._agent_call_who('+15550109999')), 0::bigint);
update app.agent_item set status = 'failed' where status in ('queued', 'running'); -- nobody is on them now
select app._agent_call_steps(jsonb_build_object('event_id', test.id('fa:call'), 'phone', '+15550102003', 'ended_at', now() - interval '3 minutes', 'summary', 'They asked to bring their own blade.', 'steps', jsonb_build_array('Tell them yes on the rental page'))) as r \gset
select test.eq('what was agreed in a call is work', (:'r')::jsonb - 'item', '{"taken": true}'::jsonb);
select test.ok('for Operations, with the rental', exists (select 1 from app.agent_item where number = (:'r')::jsonb ->> 'item' and role = 'trust_safety' and detail like '%' || test.id('fa:live') || '%'));

-- ---- the prices an answer may name, and what the website said
select test.eq('each token has a value', (select string_agg(token, ', ') from app._agent_tokens() where nullif(btrim(value), '') is null), null);
select test.ok('as a customer reads it', (select string_agg(token || ' ' || value, ', ' order by token) from app._agent_tokens() where token in ('commission', 'answer_time')) = format('answer_time %s hours, commission %s%%', app.setting_int('request_expiry_hours'), app.setting_int('lister_commission_percent')));
select test.ok('the website''s own answers are read', exists (select 1 from app._agent_site_said(now() - interval '1 hour') s where s.ref = test.id('fa:chat')::text and s.body = 'I do not know that one.') and not exists (select 1 from app._agent_site_said(now() - interval '1 hour') s where s.body like 'Which saw%'));

-- ---- growth: each week, and only in the morning
select test.eq('the leads of the week once, and the rental nobody asked about', (select string_agg(kind, ', ' order by kind) from app._agent_weekly('marketing', pg_temp.at(9)) where ref like 'leads:%' or ref = 'rental:' || test.id('fa:ended') || '@review'), 'leads, review_asks');
select test.eq('not for others, not at night', (select count(*) from app._agent_weekly('support', pg_temp.at(9))) + (select count(*) from app._agent_weekly('marketing', pg_temp.at(3))), 0::bigint);
select pg_temp.item('marketing', 'routine', 'rental:' || test.id('fa:ended') || '@review') as i \gset
select test.eq('Skye asks Support for the review, and writes to nobody', pg_temp.does('marketing', :'i', 'ask_person', jsonb_build_object('role', 'support', 'title', 'Ask the renter for a review', 'detail', 'The rental closed and no request went out.', 'about', 'rental', 'record', test.id('fa:ended'))), 'done');
select pg_temp.op('marketing', 'finish', jsonb_build_object('id', :'i', 'result', 'done', 'summary', 'Asked Support.'));
select test.eq('each rental once', (select count(*) from app._agent_weekly('marketing', pg_temp.at(9)) where ref = 'rental:' || test.id('fa:ended') || '@review'), 0::bigint);
update app.rent_request set review_asked_at = now() where id = test.id('fa:ended');
select pg_temp.item('marketing', 'routine', 'leads:2031-01') as i \gset
select test.ok('it reads the leads by source', jsonb_typeof(pg_temp.call('marketing', :'i', 'lead_dashboard', '{"range": "7"}') -> 'result') = 'object');
update app.agent_item set status = 'failed' where id = :'i';

-- ---- nothing here is open to a browser or to the website's role, but the two entries
select test.eq('Ajar''s own functions are closed', (select string_agg(p.proname, ', ') from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('_agent_supply', '_agent_tokens', '_agent_site_said', '_agent_call_who', '_agent_weekly')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or not p.prosecdef or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))), null);
