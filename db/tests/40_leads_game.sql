select test.suite('leads and game');
select app.api('lead_create', '{"name": "Tia", "email": "tia@example.test", "form": "contact", "dedupe": "d1", "message": "hello"}') as l \gset
select test.ok('a lead is made', (:'l'::jsonb ->> 'new')::boolean);
select test.ok('the same form the same day is one lead', not (app.api('lead_create', '{"name": "Tia", "email": "tia@example.test", "form": "contact", "dedupe": "d1"}') ->> 'new')::boolean);
select test.throws('a lead needs a way to reply', $$select app.api('lead_create', '{"name": "x"}')$$, 'email address or a phone');
select test.eq('consent is recorded for this business only', (select brand_id || ':' || status from app.contact_consent where email = 'tia@example.test'), 'ajar:granted');
update app.lead set created_at = now() - interval '20 minutes' where id = (:'l'::jsonb ->> 'id')::uuid;
select test.mk_staff('Sam', 'support');
select app.api('tick');
select test.ok('an unassigned lead raises an urgent alert', exists (select 1 from app.alert where code = 'lead_unassigned' and tier = 'urgent' and url = '/staff/leads/' || (:'l'::jsonb ->> 'id')));
select app.door(test.mk_staff('Sam', 'support'), 'aal2', 'staff_do', 'lead_assign', jsonb_build_object('id', :'l'::jsonb ->> 'id'));
select test.ok('taking the lead clears the alert', not exists (select 1 from app.alert where code = 'lead_unassigned' and read_at is null));
select test.throws('a note has a length limit', format($$select app.door(%L, 'aal2', 'staff_do', 'lead_note', '{"id": "%s", "text": ""}')$$, test.mk_staff('Sam', 'support'), :'l'::jsonb ->> 'id'), 'note of up to');
-- unsubscribe
select app.api('unsubscribe', '{"email": "Tia@example.test"}');
select test.ok('one click unsubscribes', exists (select 1 from app.email_suppression where address = 'tia@example.test') and (select status from app.contact_consent where email = 'tia@example.test' order by id desc limit 1) = 'withdrawn');
-- the game: the database draws
select app.api('game_draw', '{"visitor": "visitor-aaaaaaaa"}') as g \gset
select test.ok('a draw returns a prize from the table', :'g'::jsonb ->> 'state' = 'won' and exists (select 1 from app.game_prize where id = :'g'::jsonb ->> 'prize'));
update app.game_play set prize_id = 'fee_25' where visitor = 'visitor-aaaaaaaa';
select test.eq('a won prize is kept, never re-drawn for a better one', app.api('game_draw', '{"visitor": "visitor-aaaaaaaa"}') ->> 'state', 'saved');
select test.throws('claiming needs an email', $$select app.api('game_claim', '{"visitor": "visitor-aaaaaaaa", "name": "Uma"}')$$, 'email address');
select app.api('game_claim', '{"visitor": "visitor-aaaaaaaa", "name": "Uma", "email": "uma@example.test", "path": "/"}') as c \gset
select test.ok('a claim gives a code and makes a lead', :'c'::jsonb ->> 'code' like 'AJAR-%' and exists (select 1 from app.lead where email = 'uma@example.test' and form = 'game'));
select test.ok('the code is kept for checkout', exists (select 1 from app.promo_code where code = :'c'::jsonb ->> 'code' and value = 25));
select test.eq('after a claim the game rests', app.api('game_draw', '{"visitor": "visitor-aaaaaaaa"}') ->> 'state', 'claimed');
select test.throws('nothing to claim without a draw', $$select app.api('game_claim', '{"visitor": "visitor-bbbbbbbb", "email": "v@example.test"}')$$, 'no prize waiting');
