-- 0287: what they wrote and how hot, for the hub and the list; hottest first; three messages of a chat; staff in a conversation; the tip page.
select test.suite('staff_tools');
select test.mk_staff('St Support', 'support') as sup \gset
select test.mk_staff('St Trust', 'trust_safety') as ts \gset
select test.mk_staff('St Finance', 'finance') as fin \gset
select test.mk_staff('St Marketing', 'marketing') as mkt \gset
select app.api('account_register', '{"email": "stl@example.test", "name": "St Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "str@example.test", "name": "St Renter", "password_hash": "x"}') ->> 'id' as r \gset
select app.api('account_register', '{"email": "stx@example.test", "name": "St Other", "password_hash": "x"}') ->> 'id' as x \gset
insert into app.listing (slug, account_id, category_id, place_id, title, description, condition, units, price_day_cents, status, published_at)
  values ('st-tools-drill', :'l', 'tools', 'toronto', 'Cordless drill', 'A cordless drill with two batteries and a case for it.', 'good', 1, 4000, 'published', now()) returning id as lid \gset
create function pg_temp.tok(t text) returns text language sql as $$ select encode(sha256(t::bytea), 'hex') $$;

-- heat: one rule, and its words
select test.eq('came in now and called', app.lead_heat_of(jsonb_build_object('status', 'new', 'created_at', now(), 'source', 'missed_call', 'phone', '+15550100')), '{"score": 65, "level": "hot", "why": ["just came in", "called us", "left a phone number"]}'::jsonb);
select test.eq('a rental asked for counts more than a note', (app.lead_heat_of(jsonb_build_object('status', 'new', 'created_at', now(), 'form', 'item_ask', 'message', 'Is it there?')) ->> 'score')::integer, 55);
select test.eq('a lead that is over has no heat', app.lead_heat_of(jsonb_build_object('status', 'won', 'created_at', now(), 'phone', '+15550100')), '{"score": 0, "level": "cool", "why": []}'::jsonb);
select test.ok('no browser role reads it', not has_function_privilege('anon', 'app.lead_heat_of(jsonb, timestamptz)', 'execute') and not has_function_privilege('authenticated', 'app.lead_heat_of(jsonb, timestamptz)', 'execute'));

-- an old lead whose contact is due, under more than 200 newer ones
update app.lead set status = 'spam' where status in ('new', 'contacted', 'qualified', 'quoted');
insert into app.lead (name, email, source, form, status, created_at, last_contact_at) select 'Filler ' || n, 'filler' || n || '@example.test', 'website', 'game', 'contacted', now() - interval '3 days', now() - interval '2 hours' from generate_series(1, 205) n;
insert into app.lead (name, phone, message, source, status, created_at, last_contact_at, follow_up_at) values ('Old and due', '+15550100171', E'I still\n\n need   two drills', 'website', 'contacted', now() - interval '12 days', now() - interval '3 days', now() - interval '1 hour') returning id as due \gset
insert into app.lead (name, email, source, form, path, status, created_at) values ('Left a form', 'form@example.test', 'unfinished_form', 'contact', '/listing/st-tools-drill', 'new', now() - interval '2 days') returning id as form \gset
select app.door(:'sup', 'aal2', 'staff_read', 'leads', '{}') as list \gset
select test.eq('the list keeps 200', jsonb_array_length(:'list'::jsonb), 200);
select test.eq('an old hot lead is first, and never cut off', :'list'::jsonb -> 0 ->> 'id', :'due');
select test.eq('with its heat and the reasons', :'list'::jsonb #> '{0,heat}', '{"score": 60, "level": "hot", "why": ["contact is due", "left a phone number", "wrote to us"]}'::jsonb);
select test.ok('another order is kept as chosen', app.door(:'sup', 'aal2', 'staff_read', 'leads', '{"sort": "new"}') #>> '{0,id}' = :'form' and app.door(:'sup', 'aal2', 'staff_read', 'leads', '{"sort": "old"}') #>> '{0,id}' = :'due');
select test.throws('Finance does not read leads', format($$select app.door(%L, 'aal2', 'staff_read', 'leads')$$, :'fin'), 'role');

-- the hub's feed of leads
select test.ok('the feed has their words in one line, and the heat', (select app.lead_row(d) @> '{"message": "I still need two drills", "heat": 60}' from app.lead d where id = :'due'));
select test.eq('a lead with no message says the item', (select app.lead_row(d) ->> 'message' from app.lead d where id = :'form'), 'Started a form and did not send it, about Cordless drill');
select test.ok('the feed the hub reads carries both', exists (select 1 from jsonb_array_elements(app.api('int_leads', '{"limit": 5, "q": "Old and due"}')) e where e ->> 'message' = 'I still need two drills' and (e ->> 'heat')::integer = 60));
update app.lead set message = repeat('word ', 300) where id = :'form';
select test.eq('at most 500 characters', (select length(app.lead_row(d) ->> 'message') from app.lead d where id = :'form'), 500);
update app.lead set message = '  ', path = null where id = :'form';
select test.ok('nothing written is null', (select app.lead_row(d) ? 'message' and app.lead_row(d) ->> 'message' is null from app.lead d where id = :'form'));

-- take the next: the hottest, then the oldest
select (app.door(:'sup', 'aal2', 'staff_do', 'lead_take', '{}') ->> 'id') as took \gset
select test.eq('the next lead is the hottest', :'took', :'due');
insert into app.lead (name, phone, source, status, created_at) values ('Second', '+15550100172', 'missed_call', 'new', now() - interval '20 minutes'), ('First', '+15550100173', 'missed_call', 'new', now() - interval '40 minutes');
select (app.door(:'mkt', 'aal2', 'staff_do', 'lead_take', '{}') ->> 'id') as took2 \gset
select test.eq('of two as hot, the one who waited longest', (select name from app.lead where id = :'took2'), 'First');

-- a request: the renter's note in the feed, and the team in the conversation
select app.api('request_create', jsonb_build_object('slug', 'st-tools-drill', 'account_id', :'r', 'start', (now() at time zone 'America/Toronto')::date + 5, 'end', (now() at time zone 'America/Toronto')::date + 6, 'message', E'Can I have it\n by nine?')) ->> 'id' as q \gset
select test.eq('the feed of requests has the note', (select app.order_row(q) ->> 'message' from app.rent_request q where id = :'q'), 'Can I have it by nine?');
select test.throws('Finance does not write to members', format($$select app.door(%L, 'aal2', 'staff_do', 'request_message', '{"id": "%s", "text": "Hello"}')$$, :'fin', :'q'), 'role');
select test.throws('nor Marketing', format($$select app.door(%L, 'aal2', 'staff_do', 'request_message', '{"id": "%s", "text": "Hello"}')$$, :'mkt', :'q'), 'role');
select test.throws('an empty message is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'request_message', '{"id": "%s", "text": "  "}')$$, :'sup', :'q'), 'Write a message');
select app.door(:'sup', 'aal2', 'staff_do', 'request_message', jsonb_build_object('id', :'q', 'text', 'Nine works. Write to sam@example.test or 416 555 0100.')) as sent \gset
select test.ok('both are emailed, as the team', jsonb_array_length(:'sent'::jsonb -> 'notices') = 2 and not exists (select 1 from jsonb_array_elements(:'sent'::jsonb -> 'notices') n where n ->> 'code' <> 'rental_team_message'));
select test.ok('each at their own address', :'sent'::jsonb -> 'notices' @> '[{"to": ["stl@example.test"], "data": {"role": "lister"}}, {"to": ["str@example.test"], "data": {"role": "renter"}}]');
select test.ok('contact details are hidden in the thread and in the email', (select body from app.rent_request_message where request_id = :'q' and from_role = 'staff') = 'Nine works. Write to [hidden] or [hidden].' and :'sent' not like '%sam@%' and :'sent' not like '%0100%');
select test.ok('the renter reads it from the team, with no name of the staff member', (app.api('request_view', jsonb_build_object('account_id', :'r', 'id', :'q')))::text like '%Nine works.%' and (app.api('request_view', jsonb_build_object('account_id', :'r', 'id', :'q')))::text not like '%St Support%');
select test.eq('the inbox no longer asks for a reply', (select (e ->> 'needs_reply')::boolean from jsonb_array_elements(app.door(:'ts', 'aal2', 'staff_read', 'messages')) e where e ->> 'id' = :'q'), false);
select test.eq('the feed still has the first note of the renter', (select app.order_row(q) ->> 'message' from app.rent_request q where id = :'q'), 'Can I have it by nine?');
select app.door(:'ts', 'aal2', 'staff_do', 'request_message', jsonb_build_object('id', :'q', 'text', 'Trust and safety writes too.'));

-- an agent hands back: the to do opens the record itself
select app._agent_handback(jsonb_populate_record(null::app.agent_item, jsonb_build_object('role', 'support', 'number', 'AG-1', 'source', 'inbox', 'source_ref', v.ref, 'priority', 2, 'title', 'Needs an answer', 'outcome', 'A person decides.')))
  from (values ('lead:' || :'due' || '@1'), ('request:' || :'q' || '@1')) v(ref);
select test.eq('a hand-back about a lead opens the lead', (select url from app.todo where source = 'agent_handback:support:lead:' || :'due' and done_at is null), '/staff/leads/' || :'due');
select test.eq('and one about a request opens the request', (select url from app.todo where source = 'agent_handback:support:request:' || :'q' and done_at is null), '/staff/requests/' || :'q');

-- a chat that waits: the last three messages of one day
insert into app.chat_conversation (id) values ('00000000-0000-4000-8000-0000000284c1');
insert into app.chat_message (conversation_id, sender, body, at) values ('00000000-0000-4000-8000-0000000284c1', 'visitor', 'Last week', now() - interval '7 days'), ('00000000-0000-4000-8000-0000000284c1', 'visitor', 'Do you have a tent?', now() - interval '4 hours'), ('00000000-0000-4000-8000-0000000284c1', 'visitor', 'hello?', now() - interval '3 hours');
update app.reply_event set received_at = now() - interval '3 hours' where ref = '00000000-0000-4000-8000-0000000284c1';
select app.reply_watch();
select test.eq('hello? does not hide the question, and last week stays out', (select detail from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-0000000284c1' and done_at is null), 'They wrote: Do you have a tent? / hello?');

-- the tip behind a pay link: its own money, once, and only for the renter of that rental
update app.rent_request set status = 'closed', currency = 'USD', paid_at = now() - interval '3 days', picked_up_at = now() - interval '2 days', returned_at = now() - interval '1 day', closed_at = now() where id = :'q';
select test.throws('a closed rental takes no message', format($$select app.door(%L, 'aal2', 'staff_do', 'request_message', '{"id": "%s", "text": "Hello"}')$$, :'sup', :'q'), 'closed');
select test.throws('another member cannot tip on it', format($$select app.api('tip_set', '{"account_id": "%s", "id": "%s", "amount": "10", "token_sha256": "%s"}')$$, :'x', :'q', pg_temp.tok('st-x')), 'not found');
select test.throws('nor can its lister', format($$select app.api('tip_set', '{"account_id": "%s", "id": "%s", "amount": "10", "token_sha256": "%s"}')$$, :'l', :'q', pg_temp.tok('st-x')), 'not found');
select app.api('tip_set', jsonb_build_object('account_id', :'r', 'id', :'q', 'amount', '12.50', 'token_sha256', pg_temp.tok('st-tip'))) as tip \gset
select test.ok('the page shows the amount in the money of the rental', app.api('tip_view', jsonb_build_object('token_sha256', pg_temp.tok('st-tip'))) @> jsonb_build_object('amount_cents', 1250, 'currency', 'USD', 'status', 'open', 'sent', false, 'request_id', :'q', 'number', :'tip'::jsonb ->> 'reference'));
select test.ok('another token shows nothing', app.api('tip_view', jsonb_build_object('token_sha256', pg_temp.tok('st-guess'))) is null);
select test.ok('and it names nobody', app.api('tip_view', jsonb_build_object('token_sha256', pg_temp.tok('st-tip')))::text !~ 'example.test|St Renter|St Lister');
select app.api('etransfer_sent', jsonb_build_object('token_sha256', pg_temp.tok('st-tip')));
select test.eq('an e-Transfer that was reported shows as on its way, so nobody sends it twice', (app.api('tip_view', jsonb_build_object('token_sha256', pg_temp.tok('st-tip'))) ->> 'sent')::boolean, true);
select app.payreq_attach((:'tip'::jsonb ->> 'payreq_id')::uuid, 'pi_st_tip');
select test.eq('another amount does not settle it', app.payreq_settle((:'tip'::jsonb ->> 'payreq_id')::uuid, '{"id": "pi_st_tip", "status": "succeeded", "amount": 100, "amount_received": 100, "currency": "usd"}') ->> 'reason', 'amount');
select test.eq('nor does the payment of another link', app.payreq_settle((:'tip'::jsonb ->> 'payreq_id')::uuid, '{"id": "pi_st_else", "status": "succeeded", "amount": 1250, "amount_received": 1250, "currency": "usd"}') ->> 'reason', 'other_intent');
select app.payreq_settle((:'tip'::jsonb ->> 'payreq_id')::uuid, '{"id": "pi_st_tip", "status": "succeeded", "amount": 1250, "amount_received": 1250, "currency": "usd", "charge_id": "ch_st_tip"}');
select test.eq('paying again is the same payment', app.payreq_settle((:'tip'::jsonb ->> 'payreq_id')::uuid, '{"id": "pi_st_tip", "status": "succeeded", "amount": 1250, "amount_received": 1250, "currency": "usd", "charge_id": "ch_st_tip"}') ->> 'repeat', 'true');
select test.ok('one tip, one payment', (select count(*) = 1 and sum(cents) = 1250 from app.tip where request_id = :'q' and status = 'paid') and (select count(*) = 1 from app.payment where reference = :'tip'::jsonb ->> 'reference'));
select test.eq('the page says paid, in the same money', (select (v ->> 'status') || ' ' || (v ->> 'currency') from app.api('tip_view', jsonb_build_object('token_sha256', pg_temp.tok('st-tip'))) v), 'paid USD');
select app.api('tip_notices') -> 'notices' as tn \gset
select test.ok('the renter gets a receipt for the tip, in its own money', exists (select 1 from jsonb_array_elements(:'tn'::jsonb) x where x ->> 'code' = 'renter_balance_paid' and x -> 'to' = '["str@example.test"]'
  and x -> 'data' @> jsonb_build_object('amount_cents', 1250, 'currency', 'USD', 'reference', :'tip'::jsonb ->> 'reference', 'id', :'q') and x #>> '{data,title}' like 'your tip on %'));
select test.eq('one message to each of the two', (select string_agg(x ->> 'code', ' ' order by x ->> 'code') from jsonb_array_elements(:'tn'::jsonb) x where x #>> '{data,id}' = :'q'), 'lister_tip_received renter_balance_paid');
select test.eq('and never again', jsonb_array_length(app.api('tip_notices') -> 'notices'), 0);

-- each message is cut by itself: two long older ones never push the newest out
insert into app.chat_conversation (id) values ('00000000-0000-4000-8000-0000000231c2');
insert into app.chat_message (conversation_id, sender, body, at) values ('00000000-0000-4000-8000-0000000231c2', 'visitor', repeat('a', 400), now() - interval '5 hours'), ('00000000-0000-4000-8000-0000000231c2', 'visitor', repeat('b', 400), now() - interval '4 hours'), ('00000000-0000-4000-8000-0000000231c2', 'visitor', 'Can I still come today?', now() - interval '3 hours');
update app.reply_event set received_at = now() - interval '3 hours' where ref = '00000000-0000-4000-8000-0000000231c2';
select app.reply_watch();
select test.eq('the newest of three is in the To do, whole, after two long ones', (select detail from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-0000000231c2' and done_at is null), 'They wrote: ' || repeat('a', 117) || '... / ' || repeat('b', 117) || '... / Can I still come today?');
