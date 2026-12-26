-- 0160 REQ-123: unfinished forms, the phone box and the follow-up rules
select test.suite('unfinished forms and phone box');
select set_config('t.b1', gen_random_uuid()::text, false), set_config('t.b2', gen_random_uuid()::text, false), set_config('t.b3', gen_random_uuid()::text, false);
create function pg_temp.typed(b text, f text, x jsonb) returns jsonb language sql as $$ select app.api('lead_typed', jsonb_build_object('browser', current_setting('t.' || b), 'form', f, 'about', '/listing/z160', 'visitor', 'v') || x) $$;
select pg_temp.typed('b1', 'contact', '{"email": "z160a@example.test"}');
select pg_temp.typed('b1', 'contact', '{"name": "Zoe Zed", "phone": "+15550100160"}');
select test.eq('one row for each form and browser, with everything typed', (select count(*) || ':' || max(name) || ':' || max(email) || ':' || max(phone) from app.lead_capture where browser = current_setting('t.b1')::uuid), '1:Zoe Zed:z160a@example.test:+15550100160');
select test.eq('no account is opened for a typed address', (select count(*) from app.account where email = 'z160a@example.test'), 0::bigint);
select app.api('lead_follow');
select test.ok('a form just left is not a lead yet', not exists (select 1 from app.lead where email = 'z160a@example.test'));
update app.lead_capture set typed_at = now() - interval '61 minutes', created_at = now() - interval '61 minutes' where browser = current_setting('t.b1')::uuid;
select app.api('lead_follow') as r \gset
select id as lid from app.lead where email = 'z160a@example.test' \gset
select test.ok('after ten minutes it is a lead, and the team is told', :'r'::jsonb -> 'new' @> jsonb_build_array(jsonb_build_object('id', :'lid', 'form', 'contact')) and (select source || ':' || status from app.lead where id = :'lid') = 'unfinished_form:new' and jsonb_typeof(:'r'::jsonb -> 'staff') = 'array');
select test.ok('one email to finish it is handed back once', :'r'::jsonb -> 'finish' @> '[{"to": "z160a@example.test", "form": "contact"}]' and app.lead_follow() -> 'finish' = '[]');
select test.ok('no marketing consent is written for a typed address', not exists (select 1 from app.contact_consent where email = 'z160a@example.test' or phone = '+15550100160'));
update app.lead set follow_up_at = now() - interval '1 minute' where id = :'lid';
select app.lead_follow(); select app.lead_follow();
select test.eq('nobody made contact: one open To do', (select count(*) from app.todo where subject = 'lead:' || :'lid' and done_at is null and role = 'support'), 1::bigint);
-- quiet people
select pg_temp.typed('b2', 'contact', '{"email": "z160q@example.test"}'); select app.api('unsubscribe', '{"email": "z160q@example.test"}');
update app.lead_capture set typed_at = now() - interval '61 minutes' where browser = current_setting('t.b2')::uuid;
select test.eq('someone who unsubscribed gets no email', (app.lead_follow() -> 'finish')::text, '[]');
select app.api('source_import', '{"rows": []}') where false;
select test.ok('an address of a shop that has not joined is never written to', app.lead_quiet(row(null, (select lower(email) from app.source_business where email is not null and claimed_at is null limit 1), null, null, 'contact', now())::app.lead_who)
  or not exists (select 1 from app.source_business where email is not null and claimed_at is null));
-- sent after all
select pg_temp.typed('b3', 'wanted', '{"email": "z160s@example.test"}'); select app.api('lead_form_done', jsonb_build_object('browser', current_setting('t.b3'), 'form', 'wanted'));
update app.lead_capture set typed_at = now() - interval '61 minutes' where browser = current_setting('t.b3')::uuid; select app.lead_follow();
select test.ok('a form that was sent makes no lead', not exists (select 1 from app.lead where email = 'z160s@example.test'));
-- the desk
select test.mk_staff('Sal Support', 'support') as sup, test.mk_staff('Mo Marketing', 'marketing') as mkt \gset
select test.throws('Sales cannot pick a lead by its id', format($$select app.door(%L, 'aal2', 'staff_do', 'lead_take', '{"id": "%s"}')$$, :'mkt', :'lid'), 'not found');
select test.throws('Finance does not work leads', format($$select app.door(%L, 'aal2', 'staff_do', 'lead_take', '{}')$$, test.mk_staff('Fi Finance', 'finance')), 'role');
select (app.door(:'mkt', 'aal2', 'staff_do', 'lead_take', '{}') ->> 'id') as next \gset
select test.ok('Sales takes the next one and sees it', app.door(:'mkt', 'aal2', 'staff_read', 'lead', jsonb_build_object('id', :'next')) ->> 'owner' = 'Mo Marketing');
select app.door(:'mkt', 'aal2', 'staff_do', 'lead_give_back', jsonb_build_object('id', :'next'));
select app.door(:'sup', 'aal2', 'staff_do', 'lead_take', jsonb_build_object('id', :'lid'));
update app.lead set claim_until = now() - interval '1 minute' where id = :'lid'; select app.lead_follow();
select test.ok('a claim without contact ends', (select owner_id is null from app.lead where id = :'lid'));
select app.door(:'sup', 'aal2', 'staff_do', 'lead_outcome', jsonb_build_object('id', :'lid', 'how', 'call', 'result', 'later', 'again', '60', 'note', 'Asked for Monday'));
select test.ok('an outcome names the contact, the next one and the owner', (select status = 'contacted' and owner_id = :'sup' and follow_up_at > now() and last_contact_at is not null from app.lead where id = :'lid') and exists (select 1 from app.lead_note where lead_id = :'lid' and body like 'Called: come back later.%Monday'));
select test.ok('and closes the To do', not exists (select 1 from app.todo where subject = 'lead:' || :'lid' and done_at is null));
select test.ok('the list filters by how they came in, whose, and a word', jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'leads', '{"source": "unfinished_form", "owner": "mine", "q": "zoe"}')) = 1 and jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'leads', '{"source": "phone_box", "q": "zoe"}')) = 0
  and jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'leads', '{"q": "555 010 0160"}')) = 1);
select test.throws('a lost lead needs a reason', format($$select app.door(%L, 'aal2', 'staff_do', 'lead_outcome', '{"id": "%s", "how": "call", "result": "lost"}')$$, :'sup', :'lid'), 'why');
-- the phone box
select app.api('lead_phone', jsonb_build_object('browser', gen_random_uuid(), 'kind', 'photos', 'phone', '+15550100161', 'about', '/listing/z160', 'visitor', 'v', 'offers', false)) as f \gset
select test.ok('a number in the box is a lead at once', (:'f'::jsonb ->> 'new')::boolean and (select source || ':' || form from app.lead where phone = '+15550100161') = 'phone_box:photo_box');
select test.ok('no offers without the tick', not exists (select 1 from app.contact_consent where phone = '+15550100161'));
select app.api('lead_phone', jsonb_build_object('browser', gen_random_uuid(), 'kind', 'dates', 'phone', '+15550100161', 'about', '/listing/z160', 'visitor', 'v', 'offers', true)) as g \gset
select test.ok('the same person is one lead, and the tick is a consent to texts only', not (:'g'::jsonb ->> 'new')::boolean and (select string_agg(channel || ':' || basis, ',') from app.contact_consent where phone = '+15550100161') = 'text:express');
select test.ok('the desk sees how the box does', (app.door(:'sup', 'aal2', 'staff_read', 'lead_box') -> 'days') @> '[{"gate": "photos", "given": 1}, {"gate": "dates", "given": 1}]');
-- erased with the account
select app.api('account_register', '{"email": "z160m@example.test", "name": "Mel Member", "password_hash": "x"}') ->> 'id' as acc \gset
select app.api('lead_typed', jsonb_build_object('browser', gen_random_uuid(), 'form', 'item_ask', 'about', '/request/x', 'visitor', 'v', 'account_id', :'acc'));
select test.ok('a member''s unsent form is in the copy of their data', app.privacy_export(:'acc') -> 'unsent_forms' @> '[{"form": "item_ask", "email": "z160m@example.test"}]');
update app.lead_capture set typed_at = now() - interval '11 minutes' where account_id = :'acc'; select app.lead_follow(); select app.account_erase(:'acc');
select test.ok('and goes with the account', not exists (select 1 from app.lead_capture where email = 'z160m@example.test') and not exists (select 1 from app.lead where email = 'z160m@example.test'));
-- a lead with only the phone of a member goes with the account
select app.api('account_register', '{"email": "z160p@example.test", "name": "Pia Phone", "password_hash": "x"}') ->> 'id' as acp \gset
update app.account set phone = '+15550100162' where id = :'acp';
select app.api('lead_phone', jsonb_build_object('browser', gen_random_uuid(), 'kind', 'photos', 'phone', '+15550100162', 'about', '/listing/z160', 'visitor', 'v')) ->> 'id' as lp \gset
select app.lead_todo(:'lp', 'Contact a new lead: +15550100162'); select app.account_erase(:'acp');
select test.ok('a number left in the box goes with the account that has it, and its To do', not exists (select 1 from app.lead where id = :'lp') and not exists (select 1 from app.todo where subject = 'lead:' || :'lp'));
-- a STOP stays a STOP
insert into app.contact_consent (phone, brand_id, channel, status, basis) values ('+15550100163', 'ajar', 'text', 'withdrawn', 'express');
select app.api('lead_phone', jsonb_build_object('browser', gen_random_uuid(), 'kind', 'photos', 'phone', '+15550100163', 'about', '/listing/z160', 'visitor', 'v', 'offers', true));
select test.ok('the box never undoes a STOP', (select count(*) = 1 and max(status) = 'withdrawn' from app.contact_consent where phone = '+15550100163') and (select not consent_marketing from app.lead where phone = '+15550100163'));
-- two people at one browser
select pg_temp.typed('b3', 'lister', '{"email": "z160alice@example.test", "name": "Alice", "phone": "+15550100164"}'); select pg_temp.typed('b3', 'lister', '{"email": "z160bob@example.test"}');
select test.eq('Alice, then Bob: only Bob', (select concat_ws('|', name, email, phone) from app.lead_capture where browser = current_setting('t.b3')::uuid and form = 'lister'), 'z160bob@example.test');
select app.api('lead_forget', jsonb_build_object('browser', current_setting('t.b3')));
select test.ok('forgotten when the visitor chose the least', not exists (select 1 from app.lead_capture where browser = current_setting('t.b3')::uuid and sent_at is null));
-- 180 days: a lead nobody contacted, and the To do that names them
insert into app.lead (name, email, source, form, brand_id, created_at) values ('Old Olga', 'z160old@example.test', 'unfinished_form', 'contact', 'ajar', now() - interval '181 days') returning id as old \gset
insert into app.lead (name, email, source, form, brand_id, created_at, status) values ('Won Wim', 'z160won@example.test', 'unfinished_form', 'contact', 'ajar', now() - interval '181 days', 'won');
select app.lead_todo(:'old', 'Contact a new lead: Old Olga'); select app.lead_follow();
select test.ok('an old unsent contact is deleted in time, a customer stays', not exists (select 1 from app.lead where id = :'old') and not exists (select 1 from app.todo where subject = 'lead:' || :'old') and exists (select 1 from app.lead where email = 'z160won@example.test'));
select test.throws('the browser cannot read what was typed', $$set local role anon; select * from app.lead_capture$$, 'permission denied');

-- only the browser that made a lead may change it (REQ-112)
do $$
declare b1 constant uuid := gen_random_uuid(); b2 constant uuid := gen_random_uuid(); b3 constant uuid := gen_random_uuid(); l uuid; n integer;
begin
  perform app.lead_typed(jsonb_build_object('browser', b1, 'form', 'contact', 'email', 'own.lead@halfway.example.test', 'name', 'Own')); perform app.lead_follow(now() + interval '11 minutes');
  select id into l from app.lead where email = 'own.lead@halfway.example.test';
  perform test.ok('the browser made it', (select made from app.lead_capture where browser = b1));
  perform app.lead_typed(jsonb_build_object('browser', b1, 'form', 'contact', 'email', 'own.lead@halfway.example.test', 'name', 'Owen', 'phone', '+14165550939'));
  perform test.eq('typed again: the lead follows', (select name || phone from app.lead where id = l), 'Owen+14165550939');
  perform app.lead_typed(jsonb_build_object('browser', b2, 'form', 'contact', 'email', 'own.lead@halfway.example.test', 'name', 'Stranger')); perform app.lead_follow(now() + interval '11 minutes');
  perform test.eq('another browser only joins the lead', (select (lead_id = l) || ' ' || made from app.lead_capture where browser = b2), 'true false');
  perform app.lead_typed(jsonb_build_object('browser', b2, 'form', 'contact', 'email', 'own.lead@halfway.example.test', 'phone', '+14165550940'));
  perform test.ok('what it adds is a note', (select string_agg(body, ' ') from app.lead_note where lead_id = l) like '%not checked%+14165550940%');
  perform app.lead_form_done(jsonb_build_object('browser', b2, 'form', 'contact'));
  perform app.lead_typed(jsonb_build_object('browser', b2, 'form', 'contact', 'email', 'own.lead@halfway.example.test')); perform app.lead_follow(now() + interval '11 minutes'); perform app.lead_forget(jsonb_build_object('browser', b2));
  perform test.eq('it never changes, closes or deletes the lead', (select name || ' ' || phone || ' ' || status from app.lead where id = l), 'Owen +14165550939 new');
  perform app.lead_typed(jsonb_build_object('browser', b1, 'form', 'contact', 'email', 'second.person@halfway.example.test'));
  perform test.eq('two people at one browser are two rows', (select count(*) from app.lead_capture where browser = b1), 2::bigint);
  perform app.lead_forget(jsonb_build_object('browser', b1));
  perform test.eq('forgotten: every row and the lead this browser made', (select count(*) from app.lead_capture where browser = b1) + (select count(*) from app.lead where id = l), 0::bigint);
  for n in 1..12 loop perform app.lead_typed(jsonb_build_object('browser', gen_random_uuid(), 'form', 'contact', 'email', 'flood' || n || '@halfway.example.test', 'visitor', 'uf-flood')); end loop;
  perform test.eq('ten new rows a day from one address', (select count(*) from app.lead_capture where visitor = 'uf-flood'), 10::bigint);
  perform app.lead_typed(jsonb_build_object('browser', b3, 'form', 'contact', 'email', 'gone.by.hand@halfway.example.test')); perform app.lead_follow(now() + interval '11 minutes');
  delete from app.lead where email = 'gone.by.hand@halfway.example.test'; perform app.lead_follow(now() + interval '30 minutes');
  perform test.eq('a deleted lead does not come back', (select count(*) from app.lead where email = 'gone.by.hand@halfway.example.test'), 0::bigint);
  perform app.lead_typed(jsonb_build_object('browser', gen_random_uuid(), 'form', 'contact', 'email', 'after.forget@halfway.example.test', 'visitor', 'uf-flood'));
  perform test.eq('and typing with forgetting is no way around it', (select count(*) from app.lead_capture where email = 'after.forget@halfway.example.test'), 0::bigint);
  perform app.lead_typed(jsonb_build_object('browser', b3, 'form', 'contact', 'email', 'sent.it@halfway.example.test')); perform app.lead_follow(now() + interval '11 minutes');
  update app.lead_capture set sent_at = now() where browser = b3; perform app.lead_forget(jsonb_build_object('browser', b3));
  perform test.eq('a sent form is not forgotten', (select count(*) from app.lead where email = 'sent.it@halfway.example.test'), 1::bigint);
  insert into app.lead (email, source, form, brand_id, created_at) values ('bare.lead@halfway.example.test', 'contact', 'contact', 'ajar', now() - interval '2 days');
  perform app.lead_typed(jsonb_build_object('browser', b2, 'form', 'contact', 'email', 'bare.lead@halfway.example.test', 'name', 'Mallory', 'phone', '+14165550938')); perform app.lead_follow(now() + interval '11 minutes');
  perform test.eq('a stranger puts no name or number on a lead without one', (select coalesce(name, '-') || coalesce(phone, '-') || (select string_agg(n.body, ' ') like '%not checked: +14165550938%' from app.lead_note n where n.lead_id = x.id) from app.lead x where x.email = 'bare.lead@halfway.example.test'), '--true');
  delete from app.lead_capture where email like '%@halfway.example.test'; delete from app.lead where email like '%@halfway.example.test';
end $$;
