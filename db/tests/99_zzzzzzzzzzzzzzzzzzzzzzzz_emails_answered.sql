-- Every email a customer sends is answered like a form, and new leads are taken in a minute (REQ-142). The kit's own test covers the rules;
-- here: this business's own tables.
select test.suite('emails answered');
insert into app.account (id, email, name, email_verified_at, lister_status, lister_type) values (test.id('em:lister'), 'em-lil@example.test', 'Lil Lister', now(), 'approved', 'individual'), (test.id('em:renter'), 'em-ray@example.test', 'Ray Renter', now(), 'none', null);
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
  select test.id('em:item'), test.id('em:lister'), 'published', 'em-tile-cutter', 'Tile cutter', 'tools', (select id from app.place limit 1), 'good', 'A tile cutter for floor and wall tiles up to 60 cm.', 2500, now() - interval '9 days';
insert into app.rent_request (id, number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, answered_at, created_at) values
  (test.id('em:rent'), 'AJ-770011', test.id('em:item'), test.id('em:renter'), test.id('em:lister'), current_date + 20, current_date + 21, 'accepted', 2500, 5000, now(), now() - interval '2 days'),
  (test.id('em:quiet'), 'AJ-770012', test.id('em:item'), test.id('em:renter'), test.id('em:lister'), current_date + 40, current_date + 41, 'new', 2500, 5000, null, now() - interval '3 hours');
create function pg_temp.mail(p_id text, p_from text, p_subject text, p_words text, p_more jsonb default '{}') returns text language sql as $$
  select app.inbound_mail_take(jsonb_build_object('message_id', p_id, 'from', p_from, 'name', 'Mia Mail', 'to', 'hello@ajar.rent', 'subject', p_subject, 'body', p_words, 'words', p_words, 'received_at', now()) || p_more) $$;
create function pg_temp.lead(p_id text) returns uuid language sql as $$ select lead_id from app.inbound_mail where message_id = p_id $$;
create function pg_temp.note(p_id text) returns text language sql as $$ select string_agg(n.body, ' ') from app.lead_note n where n.lead_id = pg_temp.lead(p_id) $$;
-- the work of the agent of this kind, for one lead. A lead is taken after one minute
create function pg_temp.taken(p_id text) returns boolean language sql as $$ select exists (select 1 from app._agent_work('support') w where w.source = 'inbox' and split_part(w.ref, '@', 1) = 'lead:' || pg_temp.lead(p_id)) $$;

select test.eq('a stranger''s email is a new lead', pg_temp.mail('<em1>', 'em-new@example.test', 'A question', 'Do you work on Sundays?'), 'filed');
select test.eq('with their name, address and words', (select concat_ws('|', name, email, message, status, source) from app.lead where id = pg_temp.lead('<em1>')), 'Mia Mail|em-new@example.test|A question' || E'\n\n' || 'Do you work on Sundays?|new|email');
select test.ok('not taken in the first minute', not pg_temp.taken('<em1>'));
update app.lead set created_at = now() - interval '61 seconds' where id = pg_temp.lead('<em1>');
select test.ok('taken after it', pg_temp.taken('<em1>'));
select test.eq('the same email again changes nothing', pg_temp.mail('<em1>', 'em-new@example.test', 'A question', 'Do you work on Sundays?'), 'repeat');
update app.lead set status = 'contacted', last_contact_at = now() where id = pg_temp.lead('<em1>');
select pg_temp.mail('<em2>', 'em-new@example.test', 'Re: A question', 'And on Mondays?');
update app.lead set created_at = now() - interval '2 minutes' where id = pg_temp.lead('<em2>');
select test.ok('they write again after our answer: it is taken too', pg_temp.lead('<em2>') <> pg_temp.lead('<em1>') and pg_temp.taken('<em2>'));
select test.eq('a pitch gets no answer', pg_temp.mail('<em3>', 'em-sam@example.test', 'SEO', 'First page of Google', '{"why": "pitch"}') || coalesce(pg_temp.lead('<em3>')::text, ''), 'set aside');
select test.eq('an email gives no consent to marketing', (select count(*) from app.contact_consent where email = 'em-new@example.test')::int, 0);
select pg_temp.mail('<em4>', 'em-ray@example.test', 'Re: AJ-770011', 'Can I change the time?');
select test.ok('a customer who names their own: the desk opens it', pg_temp.note('<em4>') like '%They name AJ-770011. Open it first.');
select pg_temp.mail('<em5>', 'em-new@example.test', 'AJ-770011', 'What was agreed?');
select test.ok('somebody else who names it is told nothing', pg_temp.note('<em5>') like '%tell them nothing about it%' and pg_temp.note('<em5>') not like '%Open it%');
select pg_temp.mail('<em6>', 'em-ray@example.test', 'Hello', 'It is me');
select test.ok('without a number the desk sees which are theirs', pg_temp.note('<em6>') like '%Theirs: %AJ-770011%');

create function pg_temp.asked() returns boolean language sql as $$ select exists (select 1 from app._agent_work('support') w where w.ref like 'request:' || test.id('em:quiet') || '%') $$;
select test.ok('a request the lister leaves for three hours is still theirs', not pg_temp.asked());
update app.rent_request set created_at = now() - interval '241 minutes' where id = test.id('em:quiet');
select test.ok('after four hours we step in', pg_temp.asked());
