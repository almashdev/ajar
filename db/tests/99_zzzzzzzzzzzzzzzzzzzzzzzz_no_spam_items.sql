-- 0254: an advert from a broken-into website is no item, a thing with such a word in its name is one.
select test.suite('an advert is no item');
select test.eq('these are adverts', (select string_agg(t, ' | ' order by t) from unnest(array[
  'Sample pills price without prescription', 'Buspirone price without prescription', 'Buy Generic Sample Online', 'Order sample pills', 'Cheap Sample 50 mg', 'Viagra 100mg', 'Canadian pharmacy', 'Online Casino Canada', 'Casino bonus 2026', 'Slot Gacor Hari Ini', 'Free spins no deposit bonus',
  'Payday loans near me', 'Bad credit loans', 'Crypto trading', 'XXX videos', 'Adult dating', 'Essay writing service', 'Replica watches', 'Cheap jerseys', 'Acheter sample sans ordonnance']) t
  where not app.source_not_item(t) or app.listing_forbidden(t) is null), null);
select test.eq('and these are things to rent', (select string_agg(t, ' | ' order by t) from unnest(array[
  'Casino', 'Casino Table', 'Casino theme lawn sign', 'Casino Night Package with Roulette', 'Money Wheel with Betting Table', 'Poker Table', 'Poker Chips Per 100', 'Slotted Serving Spoon', 'Slot Machine', 'Desktop Mic Stand with Tablet Slot', 'Ironman replica prop', 'Live Edge Replica, 83"',
  'Yamaha 6 Channel MG Series Mixer', 'Generic letter bundle package #6', 'Small Generic Bounce n Slide', 'Pharmacy Sign Prop', 'Loan Chair', 'Escort Trailer', 'Pin Up Girl Cutout', 'Pill Box Hat', 'Tablet 10 inch', 'Dating Game Show Set', 'Nude Table Linen', 'Nude Satin Napkin', 'Specialist Tool', 'Live Camera Kit', 'Order Window Concession Trailer 20 ft']) t
  where app.source_not_item(t)), null);
select test.ok('an advert in Japanese or Russian from a shop is none, a member may write so', app.source_not_item('バイアグラ通販') and app.source_not_item('Казино онлайн') and app.listing_forbidden('Детская коляска') is null);
select test.eq('a listing with these words goes through', (select string_agg(t, ' | ' order by t) from unnest(array['No deposit required', 'Free spins on our prize wheel', 'In order to book online', 'Order your tent online', 'Pickup time slot online', 'Casino Slot Machine', 'Casino Slots Prop', 'Casino Day Package',
  'Santa Suit XXX-Large', 'Photo booth with free download of pictures', 'Full hookup site', 'Ask for Judi', 'Non prescription costume glasses', 'Same day loan available', 'Hockey replica jerseys', 'Butcher paper writing table', 'Cash advance for the deposit', 'Nude women''s heels']) t where app.listing_forbidden(t) is not null), null);
select test.ok('a visitor never calls it', not has_function_privilege('anon', 'app.spam_word(text)', 'execute') and not has_function_privilege('authenticated', 'app.spam_word(text)', 'execute'));
-- through the door the reader uses
select b.id as biz from app.source_business b where b.claimed_at is null and b.opted_out_at is null order by b.id limit 1 \gset
select app.source_site_save(jsonb_build_object('ids', jsonb_build_array(:'biz'), 'whole', true, 'state', 'ok', 'rents', true, 'items', jsonb_build_array(
  jsonb_build_object('ref', 'aaaa000000000001', 'title', 'Buspirone price without prescription', 'tag', 'party'), jsonb_build_object('ref', 'aaaa000000000002', 'title', 'Folding Chair', 'tag', 'party')))) ->> 'items' as saved \gset
select test.eq('the advert stays out, the chair comes in', (select string_agg(title, ',') from app.source_item where business_id = :'biz' and ref like 'aaaa%' and gone_at is null), 'Folding Chair');
