-- an amount as people type it (platform REQ-120): a comma before one or two last digits is the cents, every other comma is a thousand
select test.suite('an amount typed with a comma');
select test.eq('typed "' || coalesce(t, 'nothing') || '"', app.cents_of(t), c) from (values ('12,50', 1250), ('12,5', 1250), ('12.50', 1250), ('$12,50', 1250), (' 12 ', 1200), ('1,250', 125000), ('$1,250.00', 125000),
  ('1,250,000', 125000000), ('1 250', 125000), ('1 250,75', 125075), ('0,99', 99), (',50', 50), ('.5', 50), ('40.', 4000), ('', null::integer), (null, null)) x(t, c);
select test.throws('words are no amount', $$select app.cents_of('twelve')$$, 'like 12.50');
select test.throws('three decimals are no amount', $$select app.cents_of('12.345')$$, 'like 12.50');
