-- 0131 The rows already loaded follow the rule of 0130 (about 300,000 rows live; one set based update, readers are never blocked), and
-- the blog gets its first six posts (REQ-031). Hiding does not move a row's updated_at. Nothing is deleted.
update app.seo_item i set hidden_reason = x.r, vs_rank = null
  from (select s.slug, app.seo_hide_reason(s.source, s.kind, s.name, s.facts) r from app.seo_item s where s.source <> 'ajar' and s.kind <> 'book') x
  where x.r is not null and i.slug = x.slug and i.hidden_reason is distinct from x.r;
alter table app.seo_item validate constraint seo_item_hidden_reason;
alter table app.seo_item validate constraint seo_item_staff_choice;
create index seo_item_shown on app.seo_item (category_id, popular desc, popular_sort, lower(name)) where hidden_reason is null;
create index seo_item_hidden on app.seo_item (category_id, hidden_reason) where hidden_reason is not null;
select app.seo_refresh_vs_rank();

-- Six posts for renters and listers (REQ-031 item 4). Words only: no figure in them is a policy number or an invented statistic. An
-- Admin edits or unpublishes them in Admin, Pages, blog and FAQ. A post with the same address stays as it is.
insert into app.content (kind, slug, title, body, meta_title, meta_description, status, publish_at) values
  ('post', 'check-a-rented-tool-at-pickup', $t$What to check when you pick up a rented tool$t$, $b$You found a tile saw for Saturday and the lister is holding the door open. It is tempting to load it and go. Stay five minutes. A short check now protects your weekend and your deposit.

## See it run

Ask the lister to plug it in or start it while you are both standing there. Listen for grinding, look for smoke, and check that it stops when you let go. A tool that only works for its owner is not going to work for you at seven in the evening.

## Look at the parts that wear

- Blades, bits and belts: chips, burn marks, missing teeth.
- The cord or the battery: cuts, tape, a battery that is not charged.
- Guards and safety switches: they should move freely and spring back.
- Anything that holds liquid or gas: caps on tight, no drips.

If something is worn but safe, say so and photograph it. Wear is normal. An argument about who caused it is not.

## Count what comes with it

Read the listing out loud and tick each item: the case, the charger, the two spare blades, the key that everybody loses. If something is missing, ask before you leave. After that, nobody can tell when it went missing.

## Take the photos

Condition photos at pickup and at return are how Ajar settles a disagreement, so they work for both of you. Take the whole tool from two sides, then a close picture of every mark you noticed. The [trust and safety page](/trust-and-safety) explains what happens if something goes wrong.

## Ask three questions

- What do people usually get wrong with this one?
- Is there anything it should not be used on?
- What does clean mean to you when I bring it back?

The first answer is often better than the manual. The last one saves your return.

## If it is not right

Say so at the door, not from your driveway. If the item is not what the listing says, tell the lister, then send a message on the rental page so there is a record. The [cancellation policy](/cancellation-policy) covers what happens next.

Ready to look? Start with [tools near you](/rent/tools), or read [how renting works](/how-it-works) from request to return.$b$, $t$What to check when you pick up a rented tool$t$, $t$Five minutes at pickup saves an argument later: what to look at, what to ask the lister, and which photos to take before you drive off.$t$, 'published', now()),
  ('post', 'set-a-fair-day-price', $t$How to set a fair day price for something you own$t$, $b$Most new listers either guess high because the thing was expensive, or guess low because it was gathering dust. Both leave the item in the garage. Here is a way to get to a number you can defend.

## Start from the price of a new one

Look up what the item costs new today, not what you paid. Renters compare your price with buying. If four days of renting costs as much as a new one, they will buy.

Every [item page in the catalogue](/catalogue) shows an estimated day price next to an estimated new price where we have one, and how many days of renting add up to buying. It is an estimate, not a rule. Use it as your starting point.

## Look at what others ask

Search your category near you. If two people nearby list the same kind of thing, being the clearest listing matters more than being the cheapest. If nobody does, you set the price, so start modestly and raise it when requests come in faster than you like.

## Adjust for what makes yours different

- It comes with everything needed to do the job: a little more.
- It shows wear, but works well: a little less, and say why in the listing.
- It is needed in one season only: price for that season, and expect quiet months.
- It takes you half an hour to explain or load: count your time.

## Offer a better price for longer

One booking for a week is one handover. Seven single days are seven. A lower price for a week or a month is usually good for both sides, and it is one field in your listing.

## Know what you keep

Listing is free. When a rental is paid, Ajar keeps a commission and you keep the rest. Your listing shows your exact rate, and [how Ajar works](/how-it-works) lists the usual fees on both sides. The [earnings calculator for a pressure washer](/earn/pressure-washer) shows the sum with your own price and number of days; there is one for each item we have a price for.

## Change it when you learn something

A price is not a promise for life. If a month goes by with views and no requests, try a lower price for two weeks. If you decline requests because you are tired of handovers, your price is too low.

When you have a number, [list the item](/list-your-items). You can edit the price at any time; rentals already booked keep the price they were booked at.$b$, $t$How to set a fair day price for your item$t$, $t$A simple way to price a rental: start from what it costs new, look at what neighbours ask, then adjust for wear, season and longer bookings.$t$, 'published', now()),
  ('post', 'rent-or-buy-a-simple-test', $t$Rent or buy? Four questions that settle it$t$, $b$The honest answer is sometimes buy. A thing you use every week should live in your house. For everything else, four questions usually settle it.

## How many days will you really use it?

Not how many days you could. Think of the last thing like it that you own and count. Then compare: divide the price of a new one by the price of a day. If the answer is twelve and you will use it twice a year, that is six years of renting before buying wins.

The rent or buy pages do that sum for you, for example [for a pressure washer](/rent-vs-buy/pressure-washer) or [for a kayak](/rent-vs-buy/kayak). The figures are estimates, and real listings show real prices beside them.

## Where will it live?

A folding table is flat. Ten of them are a wall. If you have a garage with room to spare, storage is free. If you live in an apartment, it is the thing you will be stepping around in March.

## Who looks after it?

Engines want fresh fuel. Batteries want charging. Blades want sharpening. When you rent, that is the lister's job. When you buy, it is a Sunday afternoon.

## Do you know which one you want?

This is the question people skip. Renting for a weekend is the cheapest way to find out that the heavy one is too heavy, or that the small one is plenty. If you like it, buy that model and you will not be guessing.

## When buying is the better answer

- You need it at short notice, like a plunger or a flashlight.
- It touches skin or is used up as you go.
- You will use it most weeks.
- A good used one costs about the same as two rentals.

## When renting is the better answer

- It is for one event, one trip or one repair.
- It is big, and you have nowhere to keep it.
- It is seasonal, and the season is short.
- You want to try it first.

And if you already bought it and answered these questions too late, there is a fifth option: [rent it out to the next person](/list-your-items) who needs it twice a year.$b$, $t$Rent or buy? Four questions that settle it$t$, $t$Not sure if you should rent or buy? Count the days you will use it, the space it takes, the upkeep it needs and how sure you are of the model.$t$, 'published', now()),
  ('post', 'backyard-party-rental-checklist', $t$A backyard party: what to rent and when to book it$t$, $b$A party at home goes wrong in boring ways: not enough chairs, one power bar, a tent with no weights. Here is the list we would use, in the order it matters.

## Count people first, then furniture

Write down how many will sit down at the same time. That is your number of chairs, plus two spares. For a sit-down meal, measure one table and work out how many people fit without touching elbows. For a buffet, you need fewer tables around the edge and one long one for the food.

Before you book a dozen tables, check that they fit in your car. The day before a party is a bad time to find out.

## Think about the weather twice

Once for sun, once for rain. A [party tent](/rent-a/party-tent) covers both, but it needs flat ground, and stakes or weights. Ask the lister which one comes with it. If you are on a deck or a driveway, stakes will not help you.

## Power is the thing people forget

- Walk around the yard and find the outlets that work.
- List everything that plugs in: speaker, lights, coffee urn, bouncy castle blower.
- Put the big ones on different circuits.
- Ask for outdoor extension cords, and tape down any cord people will cross.

## Sound, and your neighbours

One good speaker near the people beats two loud ones near the fence. Every city sets its own noise rules, so look yours up before you plan a late finish. Telling the neighbours a few days ahead costs nothing.

## When to book

Tents, tables and chairs go first, because everyone wants them on the same Saturdays. Long weekends are the busiest. Send those requests as soon as you know the date. Lights, games and a popcorn machine can wait a little.

Requests are free to send, so you can ask before every detail is settled. Say your date, your number of guests and when you can pick up. A clear message gets a quicker yes.

## The day after

Leave time to wipe, fold and count. Tables that go back clean and chairs that go back complete are how you get the same lister to say yes next summer.

Start with [party and event gear](/rent/party-events). If you own a stack of folding chairs yourself, [list them](/list-your-items). Somebody nearby is counting guests right now.$b$, $t$Backyard party rental checklist and timeline$t$, $t$A working checklist for a party at home: tables, chairs, shade, sound and lights, how to count what you need, and what to sort out first.$t$, 'published', now()),
  ('post', 'first-camping-trip-with-rented-gear', $t$A first camping trip without buying the gear$t$, $b$You do not need to own a tent to find out if you like sleeping in one. Rent the big things for the first trip, bring the small things from your kitchen, and decide after.

## Rent these

- A tent with room for one more person than you are. The bags need to sleep somewhere.
- A sleeping bag and a pad for each person. The pad matters as much as the bag; the ground is cold.
- A camp stove, and ask what fuel it takes.
- A large cooler, if you are driving to the site.

## Bring these from home

A pot with a lid, a sharp knife, a lighter, a flashlight each, garbage bags, a first aid kit and more socks than you think. None of these are worth renting, and you have most of them.

## Match the bag to the night, not the day

Look up the overnight low for where you are going, not the city you are leaving. Lakes and valleys are colder. Then ask the lister for the temperature rating of the bag and pick one rated for colder than you expect. You can open a warm bag. You cannot close a thin one.

## Put the tent up at home once

Do it the evening you pick it up, in the yard or a park. You learn how it goes together while it is light and dry, and you find out if a pole is missing while the lister is still a short drive away. Take a photo of how it was packed. You will want that on Sunday.

## Ask before you book

- Has it been out in the rain, and did it stay dry inside?
- Are the pegs and the guy lines all there?
- How should it come back: dry, swept, aired?

## Bring it back dry

A tent packed wet grows mould in days. If it rained on the last morning, hang it over a fence or a shower rail at home before you return it. If you run out of time, tell the lister so that they can air it at once.

## Then decide

After two nights you will know what you cared about: the space, the weight, the zipper that drove you mad. That is the moment to buy, if you want to. Or rent again in August.

Look through [outdoor and camping gear](/rent/outdoor-camping), or read what to check for [a four-person tent](/rent-a/four-person-tent).$b$, $t$First camping trip: what to rent and borrow$t$, $t$Try camping before you fill a closet with it: what to rent, what to buy or bring, how to match a sleeping bag to the night, and a test at home.$t$, 'published', now()),
  ('post', 'listing-photos-that-answer-questions', $t$Listing photos that answer the question before it is asked$t$, $b$A renter scrolling on a phone gives your listing about as long as it takes to read this sentence. The photos do the work. You do not need a camera, only daylight and a clear bit of floor.

## Take these five

- The whole thing, from the front, filling most of the frame.
- The whole thing from the side, next to something people know the size of, like a door or a chair.
- The label or plate with the make and model.
- Everything that comes with it, laid out in one picture.
- The worst scratch, close up.

That last one feels wrong and helps the most. A renter who has seen the scratch trusts the other four photos, and nobody can say later that it was not there.

## Use the light you have

Near a window or outside on a cloudy day is best. Turn off the flash; it makes metal look dirty and screens look broken. Wipe the item first. Two minutes with a cloth is worth more than any filter.

## Clear the background

Move the laundry. Then look at the edges of the picture for things you would rather not show a stranger: a house number, a licence plate, mail with your name on it, a child's face. Your address stays private on Ajar until a rental is booked, so do not let a photo give it away.

## Show it doing its job

If you can, add one picture of it in use: the tent up, the projector on a wall, the ladder against the eavestrough. It answers how big it is and whether it works, without a word.

## Write the words to match

Use the same name the label uses, then the plain name people search for. List what is in the box. Say what it is good for and what it is not. If you mention something in the text, show it in a photo.

## Keep them honest over time

When the item changes, change the photos. New blade, new scratch, new charger. It takes a minute, and it keeps the pictures useful if you ever need them to settle a question.

Ready to try? [List an item](/list-your-items) from your phone; the photos upload as you take them. If you want to know what a claim looks like from the inside, [trust and safety](/trust-and-safety) walks through it.$b$, $t$Rental listing photos that answer questions$t$, $t$How to photograph something you want to rent out: which shots renters look for, how to show wear honestly, and what to keep out of the frame.$t$, 'published', now())
on conflict (kind, slug) do nothing;
update app.schema_marker set version = 131, applied_at = now();
