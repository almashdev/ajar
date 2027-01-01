-- 0268: an answer by email to a colleague is theirs for an hour; no follow-up after a question that was no sales question (platform REQ-142, REQ-145).
select test.suite('mail holder');
insert into app.staff (id, email, name, role, active) values (gen_random_uuid(), 'holder.person@example.test', 'Hol Person', 'sales', true) returning id as mh \gset
create function pg_temp.hlead(p text, p_owner uuid, p_ago interval) returns uuid language plpgsql as $$ declare v uuid; begin
  insert into app.lead (name, email, message, form) values ('Hal Held', p || '@example.test', 'Can you help me?', 'contact') returning id into v;
  update app.lead set status = 'contacted', owner_id = p_owner, created_at = now() - p_ago, last_contact_at = now() - p_ago + interval '1 hour' where id = v; return v; end $$;
create function pg_temp.hmail(p_id text, p text, p_to text) returns uuid language plpgsql as $$ declare v uuid; begin
  perform app.inbound_mail_take(jsonb_build_object('message_id', p_id, 'from', p || '@example.test', 'name', 'Hal Held', 'to', p_to, 'subject', 'A question', 'body', 'Thank you, can we start a week later?', 'words', 'Thank you, can we start a week later?', 'received_at', now()));
  select lead_id into v from app.inbound_mail where message_id = p_id; return v; end $$;
create function pg_temp.owner(p uuid) returns uuid language sql as $$ select owner_id from app.lead where id = p $$;
select pg_temp.hlead('mh.a', :'mh', '9 days') as held \gset
select pg_temp.hmail('<mh1>', 'mh.a', 'hello@ajar.rent') as ma \gset
select pg_temp.hmail('<mh2>', 'mh.b', 'hello@ajar.rent') as mb \gset
select test.eq('an answer to a colleague is theirs', pg_temp.owner(:'ma'), :'mh'::uuid);
select test.ok('a stranger is nobody''s: an agent answers', pg_temp.owner(:'mb') is null);
select test.eq('with a To do', (select count(*) from app.todo where done_at is null and assignee_staff_id = :'mh' and source like 'agent\_handback:%:lead:' || :'ma'), 1::bigint);
select test.eq('within the hour it stays theirs', app._mail_release(now() + interval '50 minutes'), 0);
select test.eq('after an hour without an answer it is free', app._mail_release(now() + interval '61 minutes'), 1);
select test.ok('and an agent can answer it', pg_temp.owner(:'ma') is null);
select test.eq('and the To do is done', (select count(*) from app.todo where done_at is null and source like 'agent\_handback:%:lead:' || :'ma'), 0::bigint);
select pg_temp.hmail('<mh3>', 'mh.a', 'hello@ajar.rent') as mc \gset
update app.lead set last_contact_at = now() where id = :'mc';
select test.eq('one the colleague answered stays theirs', app._mail_release(now() + interval '61 minutes')::text || ' ' || (pg_temp.owner(:'mc') = :'mh'), '0 true');
select pg_temp.hlead('mh.e', :'mh', '9 days') as olde \gset
select pg_temp.hmail('<mh5>', 'mh.e', 'hello@ajar.rent') as me \gset
update app.lead set last_contact_at = now() + interval '1 minute' where id = :'olde';
select test.eq('nor one of a person they answered on an older lead', app._mail_release(now() + interval '61 minutes')::text || ' ' || (pg_temp.owner(:'me') = :'mh'), '0 true');
-- follow-ups
select pg_temp.hmail('<mh4>', 'mh.c', 'privacy@ajar.rent') as md \gset
select test.eq('a question to the privacy desk gets no follow-up, another email does', (select app._agent_follow_ok(l) from app.lead l where id = :'md')::text || ' ' || (select app._agent_follow_ok(l) from app.lead l where id = :'mb'), 'false true');
select pg_temp.hlead('mh.d', :'mh', '12 days') as older, pg_temp.hlead('mh.d', null, '5 days') as newer \gset
select test.eq('while a colleague holds an older lead of theirs, nobody else writes', (select count(*) from app._agent_follow_ups() where lead_id = :'newer'), 0::bigint);
update app.lead set status = 'lost' where id = :'older';
select test.eq('when that one is closed, the newer one is followed up', (select count(*) from app._agent_follow_ups() where lead_id = :'newer'), 1::bigint);
