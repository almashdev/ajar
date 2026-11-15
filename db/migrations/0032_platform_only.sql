-- Ajar is the marketplace; owners rent their own items (owner, 2026-11-15). The rental terms every renter signs say
-- who the rental is between and what Ajar is not (version 2; signed rentals keep the version they signed), the call
-- helper and the app alert stop saying the team confirms rentals, and one more FAQ answer says it plainly.
-- New build (no source row): wording only.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.agreement_version (kind, version, title, body, body_sha256)
select 'rental_terms', (select max(version) + 1 from app.agreement_version where kind = 'rental_terms'), 'Ajar rental terms', b, app.sha256_hex(b) from (select $t$# Ajar rental terms

## Who this rental is between

This rental is a contract between the renter and the lister. The lister owns the item and rents it out. Ajar is the marketplace: it provides the website, the payments and these terms, and it is not a party to the rental. Ajar does not own, store, inspect, deliver or insure the item.

## The rental

- Rental: {{number}}
- Item: {{item}}
- Renter: {{renter_name}}
- Lister: {{lister_first}}
- When: {{when}}
- Paid on Ajar: {{total}}
- Deposit hold: {{deposit}}

## What the renter agrees to

- Use the item with care, for its normal purpose, yourself or with people you supervise.
- Return it on time, clean, and in the condition you got it, with every part and accessory.
- Tell the lister at once, through the rental messages on Ajar, about any damage, loss or problem.
- You are responsible for loss of the item and for damage beyond normal wear while you have it.
- Pay only on Ajar. Never pay a lister outside Ajar.

## What the lister agrees to

- Hand over the item as the listing describes and shows it, safe and working.
- Keep the pickup and return times you agree, or tell the renter through Ajar in good time.
- You are responsible for the item being yours to rent, safe and as described, and for any insurance you want for it.

## The deposit hold

When a deposit hold is shown above, it is placed on the renter's card the morning of pickup. It is a hold, not a charge. It is released after the return, unless the lister makes a claim for damage, a late return or a loss and Ajar's team approves it after hearing both sides.

## Cancellations

- Cancelled by the renter {{cancel_hours}} hours or more before the pickup day: a full refund.
- Cancelled by the renter later than that: a refund of {{late_refund}} percent of the rental price. The service fee is kept.
- After pickup: no refund for the time left.
- Cancelled by the lister, or by Ajar under its terms of use: a full refund.

## The lister's own terms

{{lister_terms}}

## Which terms apply

The lister's terms add to these terms. Where they say something different, these terms and the Ajar terms of use apply. Disagreements are handled as the Ajar terms of use describe.$t$ as b) x;

select pg_temp.patch_fn('app.push_on_request()'::regprocedure, $o$the lister said yes. We confirm the next step with you.$o$, $n$the lister said yes. Sign and pay to book it.$n$);

update app.call_script set body = jsonb_set(body, '{steps,2}', to_jsonb('Explain: Ajar is the marketplace and owners rent their own items. Browse, send a rent request with dates, the lister answers, then the renter signs and pays on Ajar to book.'::text))
 where brand_id = 'ajar' and kind = 'situation' and code = 'how_it_works';
update app.call_script set body = jsonb_set(body, '{steps,3}', to_jsonb('If accepted: the renter signs and pays from their rental page; offer to text them the link.'::text))
 where brand_id = 'ajar' and kind = 'situation' and code = 'rent_request';
update app.call_script set body = jsonb_set(body, '{a}', to_jsonb('Messages go through the rental page so both sides stay private. We can pass an urgent message on for you.'::text))
 where brand_id = 'ajar' and kind = 'faq' and code = 'contact';

insert into app.content (kind, slug, title, body, status, sort) values
  ('faq', 'who-rents-the-item', 'Who am I renting from?', 'From the lister. Ajar is the marketplace; owners rent their own items. The lister owns the item, sets the price and the rules and hands it over. Ajar runs the site, takes the payment and keeps the rules both sides sign. Ajar does not own, store, deliver or insure the items.', 'published', 5);

update app.schema_marker set version = 32, applied_at = now();
