-- YP-35 prices in the lister's currency, YP-38 checkout steps.
select test.suite('yp_currency_steps');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "ycl@example.test", "name": "Yuri Dollar", "password_hash": "x"}') ->> 'id' as cl \gset
select app.api('account_register', '{"email": "ycr@example.test", "name": "Cora Steps", "password_hash": "x"}') ->> 'id' as cr \gset
update app.account set email_verified_at = now() where id in (:'cl', :'cr');
select test.mk_staff('YcFin', 'finance') as fin \gset
select test.mk_staff('YcSup', 'support') as sup \gset
select test.mk_staff('YcAdm', 'admin') as adm \gset
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create function pg_temp.listing(p_lister uuid, p_title text, p_price text) returns text language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', p_price,
    'description', 'Clean, complete and ready to use for a gig or a long stretch of practice at home.', 'pickup_address', '1 Example Street', 'pickup_postal', 'M5V 1A1')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/yc/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  return app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v)) ->> 'slug';
end $$;
update app.category set deposit_cents = 10000 where id = 'music-gear';

-- YP-35: no rate, no currency; the bank's rate is saved, a typed rate wins; the lister's prices are in their currency
select test.throws('a currency without a rate cannot be chosen', format($$select app.api('lister_currency', '{"account_id": "%s", "currency": "USD"}')$$, :'cl'), 'no exchange rate');
select test.throws('a currency off the list cannot be chosen', format($$select app.api('lister_currency', '{"account_id": "%s", "currency": "JPY"}')$$, :'cl'), 'from the list');
select test.ok('the tick is due for rates', (app.api('fx_due') ->> 'due')::boolean and app.api('fx_due') -> 'currencies' ? 'USD');
select test.eq('the bank rates are saved', (app.api('fx_save', '{"rates": {"USD": 0.72, "EUR": 0.66, "JPY": 100}}') ->> 'saved')::integer, 2);
select test.throws('Support cannot type a rate', format($$select app.door(%L, 'aal2', 'staff_do', 'fx_set', '{"currency": "USD", "per_base": "0.7"}')$$, :'sup'), 'role');
select test.throws('the base has no rate to type', format($$select app.door(%L, 'aal2', 'staff_do', 'fx_set', '{"currency": "CAD", "per_base": "1"}')$$, :'fin'), 'not the base');
select app.door(:'fin', 'aal2', 'staff_do', 'fx_set', '{"currency": "USD", "per_base": "0.75"}');
select app.api('fx_save', '{"rates": {"USD": 0.70}}');
select test.eq('a rate Finance typed wins over the bank for the day', app.fx('USD'), 0.75::numeric);
select test.eq('the lister chooses dollars and is emailed', app.api('lister_currency', jsonb_build_object('account_id', :'cl', 'currency', 'USD')) #>> '{notices,0,code}', 'lister_currency_set');
select pg_temp.listing(:'cl', 'Electric guitar with case', '40') as s1 \gset
select app.api('quote', jsonb_build_object('slug', :'s1', 'start', pg_temp.d(3), 'end', pg_temp.d(4))) as q1 \gset
select test.eq('the quote is in the listing currency', :'q1'::jsonb ->> 'currency', 'USD');
select test.eq('the category deposit is converted', (:'q1'::jsonb ->> 'deposit_cents')::bigint, 7500::bigint);
select test.eq('the listing page shows the currency', app.api('listing_get', jsonb_build_object('slug', :'s1')) ->> 'currency', 'USD');
select test.eq('the public rates name the base', app.api('fx_rates') #>> '{rates,USD}', '0.7500000000');
select app.api('request_create', jsonb_build_object('slug', :'s1', 'account_id', :'cr', 'start', pg_temp.d(3), 'end', pg_temp.d(4))) ->> 'id' as q1id \gset
select test.eq('the rental keeps the listing currency', (select currency from app.rent_request where id = :'q1id'), 'USD');
select test.throws('the currency stays while a rental is open', format($$select app.api('lister_currency', '{"account_id": "%s", "currency": "CAD"}')$$, :'cl'), 'rentals open');
update app.rent_request set status = 'confirmed', paid_at = now() where id = :'q1id';
select test.eq('reports add up in the base currency', (select total_cents from app.report_rentals(current_date - 1, current_date + 1) where id = :'q1id'), (select round(total_cents / 0.75)::bigint from app.rent_request where id = :'q1id'));
select test.eq('the wallet is not offered for another currency', (app.api('rental_money', jsonb_build_object('account_id', :'cr', 'id', :'q1id')) ->> 'wallet_balance_cents')::bigint, 0::bigint);
-- stale rates: Finance hears once
update app.fx_rate set day = day - 10 where currency = 'EUR';
select app.api('fx_save', '{"rates": {}}') as st1 \gset
select test.ok('a stale rate tells Finance by email and a to do', exists (select 1 from jsonb_array_elements(:'st1'::jsonb -> 'notices') n where n ->> 'code' = 'staff_fx_stale' and n #>> '{data,currency}' = 'EUR')
  and exists (select 1 from app.todo where subject = 'fx:EUR' and done_at is null));
select test.eq('only once while the to do is open', jsonb_array_length(app.api('fx_save', '{"rates": {}}') -> 'notices'), 0);
select app.api('fx_save', '{"rates": {"EUR": 0.65}}');
select test.ok('a fresh rate closes the to do', not exists (select 1 from app.todo where subject = 'fx:EUR' and done_at is null));
select test.ok('the staff page lists the currencies', jsonb_array_length(app.door(:'fin', 'aal2', 'staff_read', 'currencies') -> 'rows') >= 3);

-- YP-38: Admin adds, orders and removes steps; the rent form asks them; required ones are checked
select test.throws('only Admin edits checkout steps', format($$select app.door(%L, 'aal2', 'admin_do', 'checkout_step_save', '{"label": "Event date", "kind": "text"}')$$, :'fin'), null);
select test.throws('a choice needs two answers', format($$select app.door(%L, 'aal2', 'admin_do', 'checkout_step_save', '{"label": "Venue", "kind": "choice", "choices": "Indoors"}')$$, :'adm'), 'two answers');
select app.door(:'adm', 'aal2', 'admin_do', 'checkout_step_save', '{"label": "Where will you play?", "kind": "choice", "choices": "Indoors, Outdoors", "required": true, "sort": "20", "category_id": "music-gear"}') ->> 'id' as st_choice \gset
select app.door(:'adm', 'aal2', 'admin_do', 'checkout_step_save', '{"label": "I will bring my own cables", "kind": "agree", "required": true, "sort": "30"}') ->> 'id' as st_agree \gset
select app.door(:'adm', 'aal2', 'admin_do', 'checkout_step_move', jsonb_build_object('id', :'st_agree', 'dir', 'up'));
select test.eq('moving a step up swaps the order', (select label from app.checkout_step where active order by sort, created_at offset 1 limit 1), 'I will bring my own cables');
select test.ok('the listing page carries the steps', jsonb_array_length(app.api('listing_get', jsonb_build_object('slug', :'s1')) -> 'checkout_steps') >= 3);
select test.throws('a required step must be answered', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'s1', :'cr', pg_temp.d(8), pg_temp.d(9)), 'to send the request');
select test.throws('a choice must be from the list', format($$select app.api('request_create', jsonb_build_object('slug', '%s', 'account_id', '%s', 'start', '%s', 'end', '%s', 'answers', jsonb_build_object('%s', 'true', '%s', 'On a boat')))$$,
  :'s1', :'cr', pg_temp.d(8), pg_temp.d(9), :'st_agree', :'st_choice'), 'from the list');
select app.api('request_create', jsonb_build_object('slug', :'s1', 'account_id', :'cr', 'start', pg_temp.d(8), 'end', pg_temp.d(9), 'answers', jsonb_build_object(:'st_agree', 'on', :'st_choice', 'Outdoors'))) as rq \gset
select test.ok('the answers come back for the lister email', jsonb_array_length(:'rq'::jsonb -> 'answers') = 2);
select test.ok('the answers are kept on the rental and shown to both sides', (select checkout_answers @> '[{"value": "Outdoors"}, {"value": "Yes"}]' from app.rent_request where id = (:'rq'::jsonb ->> 'id')::uuid)
  and jsonb_array_length(app.api('request_view', jsonb_build_object('account_id', :'cl', 'id', :'rq'::jsonb ->> 'id')) -> 'answers') = 2
  and jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'request_more', jsonb_build_object('id', :'rq'::jsonb ->> 'id')) -> 'answers') = 2);
select app.door(:'adm', 'aal2', 'admin_do', 'checkout_step_save', jsonb_build_object('id', :'st_agree', 'remove', true));
select test.ok('a removed step is no longer asked', not exists (select 1 from jsonb_array_elements(app.api('listing_get', jsonb_build_object('slug', :'s1')) -> 'checkout_steps') s where s ->> 'id' = :'st_agree'));
update app.setting set value = 'false' where key = 'checkout_steps_on';
select test.eq('the switch turns every step off', jsonb_array_length(app.api('listing_get', jsonb_build_object('slug', :'s1')) -> 'checkout_steps'), 0);
update app.setting set value = 'true' where key = 'checkout_steps_on';
-- leave the shared fixtures as they were for the files that follow
delete from app.checkout_step where id in (:'st_choice', :'st_agree');
update app.category set deposit_cents = 0 where id = 'music-gear';
