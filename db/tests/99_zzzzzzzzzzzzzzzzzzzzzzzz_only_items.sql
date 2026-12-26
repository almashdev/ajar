-- 0240: an article, a question page or a notice of a shop's website is no item; a real item is never lost.
select test.suite('only things a person can rent stand in the feed');
select test.eq('these are no items', (select string_agg(t, ' | ' order by t) from unnest(array[
  'Bin Rental FAQs', 'How Long Can I Keep the Bin', 'What size tent do I need?', '5 Reasons to Use a Bin', 'Benefits of Mobile Trailers', 'Top 10 Things to Know Before Booking', 'Contact Us for Tables',
  'Bin Rental Pricing in Sampleville', 'Dumpster Rental Costs in Sampleville', 'Avoid These Common Rental Mistakes', 'The Complete Guide to Tent Sizes', 'Combien coute un conteneur', 'Pourquoi louer une remorque',
  'Reviews for Sample Tents', 'Request a Tent Rental Quote', 'Drysuit Rental Cancellation Policy', 'Important Notice Regarding Bins', 'Plan the Route to the Bin', 'Difference Between Wet and Dry Cranes', 'Q1. How big is it']) t
  where not app.source_not_item(t)), null);
select test.eq('and these are', (select string_agg(t, ' | ' order by t) from unnest(array[
  '10 x 20 Party Tent', '3 Ton Mini Excavator', '14 Yard Dumpster Bin Rental', 'Circular Saw with Guide Rail', 'Fishing Guide Boat', 'The Whopper Bounce House', 'Top Loader Washer', 'Tool Set', 'Photo Booth Rental', 'Price Gun',
  'Canon EF 24-70mm f/2.8L', 'Step Ladder 8 ft', 'Question Mark Marquee Sign', 'Table de 6 pieds', 'Chaise pliante', 'Is-Bin 1000', 'Who Dunnit Party Kit', '7 Piece Drum Kit', 'Discover Kayak', 'Planter Box', 'Guided Kayak Tour',
  'Costume: Pirate', 'Costco Folding Table', 'Trailer (dump), 5 x 10', 'Commonwealth Flag', 'Comparator Gauge', 'Quick Hitch', 'Choosy Mom Cradle', 'Learning Tower', 'Stepper Machine', 'Bookcase', 'Booking Desk Counter']) t
  where app.source_not_item(t)), null);
select test.eq('words of the shop''s page leave the name', (select string_agg(app.source_title(t), ' | ' order by n) from unnest(array['8 Yard Bin - GET A Quote', 'Coolers 4 items View Products', 'Mini Golf & request a quote Equipment illustration',
  'Helium Tank - Contact Us for the Price', 'Accueil » Tous les produits » Marteau', 'Folding   Chair']) with ordinality x(t, n)), '8 Yard Bin | Coolers | Mini Golf | Helium Tank | Marteau | Folding Chair');
select test.ok('a visitor never calls them', not has_function_privilege('anon', 'app.source_not_item(text)', 'execute') and not has_function_privilege('authenticated', 'app.source_title(text)', 'execute'));
