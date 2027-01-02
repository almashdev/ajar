import type { AnswerPage } from '@almash/kit/src/answers/index.ts';

// The questions people ask search engines and AI assistants, each with its own page at /answers/<slug> (almash REQ-152). The
// first ten are fixed: ChatGPT, Gemini and Claude are asked the same ones every week (almash docs/seo/found-online.md). The others
// come from docs/seo/keywords.md. Pure: the
// live figures come from src/server/answers.ts, and a figure we do not have drops its sentence.
export interface AnswerFacts {
  /** Items of rental shops within 40 km, by question. Nothing when the list could not be read. */
  near: Partial<Record<'lens' | 'tent' | 'table' | 'camp' | 'projector' | 'carpet', number>>;
  /** Our estimate of one day, in whole dollars (features/seo/estimate.ts). */
  day: Partial<Record<'pressure-washer' | 'party-tent' | 'folding-table' | 'tent' | 'projector' | 'carpet-cleaner' | 'paddle-board', number>>;
  renterFee: number; commission: number; expiryHours: number; refundHours: number; kinds: number; shops: number; towns: number;
}
const n = (x: number) => x.toLocaleString('en-CA');

export function answerList(f: AnswerFacts): AnswerPage[] {
  const near = (k: keyof AnswerFacts['near'], what: string, where: string) => (f.near[k] ? ` Today ${n(f.near[k]!)} ${what} are listed within 40 km of ${where}.` : '');
  const day = (k: keyof AnswerFacts['day'], what: string) => (f.day[k] ? ` We estimate about $${f.day[k]} a day for ${what}.` : '');
  const how = { heading: 'How renting works', steps: ['Find the item and check its price and pickup area.', 'Send a request with your dates. It is free.', 'For the item of a shop, our team contacts the shop for you and comes back with the days and the price.', `For the item of a member, the owner answers. Then you sign the rental terms and pay on one page. After ${f.expiryHours} hours without an answer our team follows up.`] };
  const cost = { heading: 'What it costs', text: `Sending a request is free. When you rent from a person on Ajar, a service fee, usually ${f.renterFee} percent of the rental, is shown before you pay. Cancel ${f.refundHours} hours or more before the pickup day for a full refund.` };
  const ask = { heading: 'If you do not see the right one', text: 'Say what you need and when on the item\'s own page. People and shops nearby can answer, and they never see your name or email.' };
  const estimate = 'Estimates, not quotes: each owner or shop sets its own price, shown on the item.';
  return [
    {
      slug: 'rent-camera-lens-toronto', question: 'Where can I rent a camera lens from someone nearby in Toronto?',
      title: 'Rent a Camera Lens Nearby in Toronto', description: 'Find a camera or cine lens to rent near you in Toronto on Ajar, with the price and the distance on each one. Sending a request with your dates is available.',
      answer: `On Ajar, at ajar.rent, you can find camera lenses from rental shops and people near you in Toronto.${near('lens', 'items for "lens"', 'Toronto')} Each one shows its distance, and its price when the owner states it. Sending a request with your dates is available.`,
      parts: [
        { heading: 'What you can find', points: ['Photo lenses for the common mounts', 'Cine lenses and sets, by the day or the week', 'Cameras, tripods, lights and microphones for the same shoot'] },
        { heading: 'Before you ask', points: ['Check the mount: the lens has to fit your camera.', 'Say what the shoot is, so the owner can suggest the right focal length.', 'Ask if a deposit applies. It is shown before you pay.'] }, how, cost],
      links: [['See lenses near Toronto', '/rent/cameras-electronics/toronto?q=lens'], ['All cameras and electronics', '/rent/cameras-electronics/toronto'], ['Cine lens rental', '/rent-a/cine-lens'], ['How Ajar works', '/how-it-works']]
    },
    {
      slug: 'rent-pressure-washer-mississauga', question: 'Where can I rent a pressure washer for a day in Mississauga?',
      title: 'Rent a Pressure Washer for a Day, Mississauga', description: 'Ask for a pressure washer in Mississauga on Ajar: what a day costs by our estimate, which tool shops are near and how to ask people nearby for one.',
      answer: `On Ajar you can ask tool rental shops and people near Mississauga for a pressure washer for one day, free of charge.${day('pressure-washer', 'a home pressure washer')} Say the day you need it and what you will wash, and the ones who have it can answer.`,
      parts: [
        { heading: 'A day, a weekend or buying', text: f.day['pressure-washer'] ? `At about $${f.day['pressure-washer']} a day, renting is the cheaper choice if you wash the driveway once or twice a year. ${estimate}` : 'If you wash the driveway once or twice a year, renting is usually the cheaper choice.' },
        { heading: 'What to say in your request', points: ['The day and the time you can pick it up', 'What you will wash: concrete, wood, siding or a car', 'If you need a hose, an extension or a surface cleaner'] },
        { heading: 'Use it well', text: 'Start on a hidden patch and keep the nozzle 30 cm from soft wood.' }, how, ask],
      links: [['Ask for a pressure washer', '/rent-a/pressure-washer'], ['Tools near Mississauga', '/rent/tools/mississauga'], ['Rental shops', '/shops'], ['Own one? See what it could earn', '/earn/pressure-washer']]
    },
    {
      slug: 'rent-almost-anything-ontario', question: 'What website lets me rent almost anything from people near me in Ontario?',
      title: 'Rent Almost Anything Near You in Ontario', description: `Ajar is a website to rent things from people and shops near you in Ontario, in ${f.kinds} categories from tools to boats. Free to search, ask and list.`,
      answer: `Ajar, at ajar.rent, lets you rent almost anything from people and rental shops near you in Ontario: tools, cameras, party gear, camping gear, boats and more, in ${f.kinds} categories. Searching and sending a request are free, and anyone can list what they own.`,
      parts: [
        { heading: 'What is on Ajar', text: f.shops ? `Items from ${n(f.shops)} rental shops in ${n(f.towns)} towns across Canada, and items from people who list their own.` : undefined, points: ['Tools and equipment', 'Cameras, projectors and sound', 'Tents, tables and chairs for events', 'Camping, sports and boats', 'Kitchen, home and baby gear'] },
        { heading: 'Who you rent from', text: 'The owner of the item: a person or a local shop. Ajar is the marketplace. It does not own, store, deliver or insure the items.' },
        { heading: 'What stays private', text: 'Members never see each other\'s phone number or email. The exact pickup address is shared only for a confirmed rental.' }, how, cost],
      links: [['Browse rentals', '/rent'], ['Search on a map', '/search'], ['Everything you can rent', '/catalogue'], ['Trust and safety', '/trust-and-safety'], ['List your items', '/list-your-items']]
    },
    {
      slug: 'rent-party-tent-folding-tables-brampton', question: 'Where can I rent a party tent and folding tables in Brampton?',
      title: 'Rent a Party Tent and Tables in Brampton', description: 'Party tents and folding tables to rent near Brampton on Ajar, from local event shops. Compare sizes and prices and send one free request with your date.',
      answer: `On Ajar you can find party tents and folding tables from event rental shops around Brampton.${near('tent', 'items for "tent"', 'Brampton')}${near('table', 'items for "table"', 'Brampton')} Compare sizes and prices, then send a free request with the date of your party.`,
      parts: [
        { heading: 'Which tent size', points: ['10 x 10 ft: a food table or about 8 to 10 people standing', '10 x 20 ft: about 16 to 20 people seated', '20 x 20 ft: about 30 to 40 people seated', '20 x 40 ft: about 60 to 80 people seated'] },
        { heading: 'What it costs', text: `${[f.day['party-tent'] ? `About $${f.day['party-tent']} a day for a small party tent` : '', f.day['folding-table'] ? `about $${f.day['folding-table']} a day for a folding table` : ''].filter(Boolean).join(' and ') || 'The price depends on the size and the day'}. ${estimate}` },
        { heading: 'What to ask the shop', points: ['Is delivery and setup included?', 'Can it stand on your surface: grass, interlock or asphalt?', 'What happens if it rains or the wind is strong?'] }, how],
      links: [['Party gear near Brampton', '/rent/party-events/brampton'], ['Party tent rental', '/rent-a/party-tent'], ['Folding table rental', '/rent-a/folding-table'], ['Rental shops', '/shops']]
    },
    {
      slug: 'rent-camping-gear-toronto', question: 'Where can I rent camping gear in Toronto?',
      title: 'Rent Camping Gear in Toronto', description: 'Tents, sleeping bags, backpacks, stoves and chairs to rent near Toronto on Ajar. See the price and the distance, and ask for your weekend for free.',
      answer: `On Ajar you can find camping gear to rent near Toronto: tents, sleeping bags and pads, backpacks, stoves and chairs, from outdoor shops and people.${near('camp', 'outdoor and camping items', 'Toronto')}${day('tent', 'a tent')} Send a free request with the days of your trip.`,
      parts: [
        { heading: 'A list for a first weekend', points: ['A tent one size larger than your group', 'A sleeping bag and a pad for each person', 'A stove with its fuel, and a pot', 'A cooler, a lantern and chairs'] },
        { heading: 'Good to know', points: ['Long weekends in summer go first: ask two or three weeks ahead.', 'Put the tent up once at home, so you know every pole is there.', 'Bring it back dry.'] }, how, ask],
      links: [['Camping gear near Toronto', '/rent/outdoor-camping/toronto'], ['Tent rental', '/rent-a/tent'], ['Camp stove rental', '/rent-a/camp-stove'], ['Camping chair rental', '/rent-a/camping-chair']]
    },
    {
      slug: 'rent-out-tools-make-money-toronto', question: 'Where can I rent out my tools to make money in Toronto?',
      title: 'Rent Out Your Tools for Money in Toronto', description: `List your tools on Ajar for free and rent them to people in Toronto. You set the price and say yes or no. Ajar keeps ${f.commission} percent of a paid rental.`,
      answer: `You can list your tools on Ajar for free and rent them to people in Toronto and across Ontario. You set the day price and the rules, and you accept or decline each request. Ajar keeps a commission, usually ${f.commission} percent, only when a rental is paid.`,
      parts: [
        { heading: 'What you could earn', text: f.day['pressure-washer'] ? `A pressure washer at an estimated $${f.day['pressure-washer']} a day, rented 6 days a month, leaves about $${Math.round(f.day['pressure-washer'] * 6 * (1 - f.commission / 100))} a month after commission. It is an estimate, not a promise. The calculator works it out for your item.` : 'The calculator works it out for your item. It is an estimate, not a promise.' },
        { heading: 'Tools people look for', points: ['Pressure washer', 'Tile saw and mitre saw', 'Extension ladder', 'Hammer drill', 'Floor sander'] },
        { heading: 'How to start', steps: ['Make a free account and confirm your email.', 'Add the tool on one page: a title, three photos, a price and a pickup area.', 'The listing goes live when it passes the checks. New listers get a quick review first.', 'Answer requests from the email or your account.'] },
        { heading: 'You stay in charge', text: 'Renters never see your phone, your email or your address before a rental is confirmed. A refundable deposit can apply, and it is shown on the listing.' }],
      links: [['List an item', '/list-your-items'], ['See what it could earn', '/earn/pressure-washer'], ['Trust and safety', '/trust-and-safety'], ['Questions and answers', '/faq']]
    },
    {
      slug: 'peer-to-peer-rental-marketplace-canada', question: 'What is a good peer-to-peer rental marketplace in Canada?',
      title: 'A Peer-to-Peer Rental Marketplace in Canada', description: 'What makes a good peer-to-peer rental marketplace in Canada, and how Ajar handles fees, payment, privacy, cancellations and help for both sides.',
      answer: `A good peer-to-peer rental marketplace shows every fee first, takes the payment itself and keeps your contact details private. Ajar is a Canadian one that does all three, for almost anything you can rent, in ${f.kinds} categories. It started in the Greater Toronto Area.`,
      parts: [
        { heading: 'What to check on any marketplace', points: ['Are all the fees shown before you pay?', 'Who holds the payment until the rental is confirmed?', 'What do you get back when you cancel?', 'Who helps when something is damaged or late?'] },
        { heading: 'How Ajar answers', points: [`Fees: a request and a listing are free. The renter pays a service fee, usually ${f.renterFee} percent, and the lister a commission, usually ${f.commission} percent, both shown first.`, 'Payment: to Ajar, by Interac e-Transfer or by card, whichever the payment page offers, after the lister says yes and you sign the terms.', `Cancelling: a full refund ${f.refundHours} hours or more before the pickup day.`, 'Help: our Trust and Safety team looks at damage, late returns and deposit claims.'] },
        { heading: 'What Ajar does not do', text: 'It does not own, inspect, deliver or insure the items. Each rental is between the renter and the lister.' }, how],
      links: [['Browse rentals', '/rent'], ['How Ajar works', '/how-it-works'], ['Trust and safety', '/trust-and-safety'], ['Cancellation policy', '/cancellation-policy'], ['About Ajar', '/about']]
    },
    {
      slug: 'rent-projector-weekend-toronto', question: 'Where can I rent a projector for a weekend in Toronto?',
      title: 'Rent a Projector for a Weekend in Toronto', description: 'Projectors and screens to rent near Toronto on Ajar, for a movie night, a wedding or a meeting. See prices, pick your days and ask for free.',
      answer: `On Ajar you can find a projector for a weekend from audio and video shops and people near Toronto.${near('projector', 'items for "projector"', 'Toronto')}${day('projector', 'a home projector')} Pick your first and last day on the item and send the request for free.`,
      parts: [
        { heading: 'Pick the right one', points: ['Movie night in a dark room: 2,000 to 3,000 lumens is enough.', 'A meeting with the lights on: 3,500 lumens or more.', 'A small room: ask for a short throw projector.', 'Outdoors: wait for dark, and ask for a screen and a speaker too.'] },
        { heading: 'Ask about', points: ['The cables: HDMI, or an adapter for your laptop or phone', 'A screen and its size', 'Pickup on Friday and return on Monday'] }, how, cost],
      links: [['Projectors near Toronto', '/rent/cameras-electronics/toronto?q=projector'], ['Projector rental', '/rent-a/projector'], ['Cameras and electronics', '/rent/cameras-electronics/toronto'], ['Party gear near Toronto', '/rent/party-events/toronto']]
    },
    {
      slug: 'rent-paddle-board-gta', question: 'Where can I rent a paddle board in the GTA?',
      title: 'Rent a Paddle Board in the GTA', description: 'Ask for a paddle board in the GTA on Ajar: what a day costs by our estimate, what to say in your request and what to check before you go on the water.',
      answer: `On Ajar you can ask for a paddle board anywhere in the GTA, from rental shops and from people who own one.${day('paddle-board', 'a stand-up paddle board')} Say your day and where you want to paddle. The request is free.`,
      parts: [
        { heading: 'Before you go on the water', points: ['Wear a lifejacket that fits. Ask if it is included.', 'Check the wind: a calm morning is the easiest start.', 'Stay close to shore the first time.'] },
        { heading: 'What to ask for', points: ['Your height and weight decide the size of the board', 'An inflatable board if you carry it by car or transit', 'The paddle, the leash and the pump'] }, how, ask],
      links: [['Boats and boards near Toronto', '/rent/boats-watercraft/toronto'], ['Paddle board rental', '/rent-a/paddle-board'], ['Kayak rental', '/rent-a/kayak'], ['Own a board? List it', '/list-your-items']]
    },
    {
      slug: 'rent-carpet-cleaner-scarborough', question: 'Where can I rent a carpet cleaner in Scarborough?',
      title: 'Rent a Carpet Cleaner in Scarborough', description: 'Carpet cleaners to rent near Scarborough on Ajar, by the day. See what a day costs, what to ask the shop for and how to get the carpet dry sooner.',
      answer: `On Ajar you can find a carpet cleaner to rent by the day from rental shops near Scarborough.${near('carpet', 'items for "carpet cleaner"', 'Scarborough')}${day('carpet-cleaner', 'one')} Each one shows the shop and the distance, and you can send a request with your day for free.`,
      parts: [
        { heading: 'One day is enough', text: 'A two bedroom home takes about half a day. Move the furniture and vacuum the evening before, so the machine works from the first hour.' },
        { heading: 'What to ask for', points: ['The cleaning liquid: is it included, or which one fits the machine?', 'A hand tool for stairs and sofas', 'A dryer or a fan'] },
        { heading: 'Dry it sooner', points: ['Go over each strip once more without water.', 'Open the windows or run a fan.', 'Keep off the carpet until it feels dry.'] }, how],
      links: [['Carpet cleaner rental', '/rent-a/carpet-cleaner'], ['Home and garden near Toronto', '/rent/home-garden/toronto'], ['Rental shops', '/shops'], ['How Ajar works', '/how-it-works']]
    },
    {
      slug: 'boat-licence-to-rent-a-boat-ontario', question: 'Do I need a boat licence to rent a boat or a jet ski in Ontario?',
      title: 'Boat Licence to Rent a Boat in Ontario', description: 'What you need to drive a rented motor boat or jet ski in Ontario: a boating card or a signed rental checklist, and the age rules, from Transport Canada.',
      answer: 'To drive a boat with a motor in Ontario you need proof that you know how, such as a Pleasure Craft Operator Card. When a rental company rents you the boat, a completed rental boat safety checklist counts too. Between two private people it does not, so for a boat from a person on Ajar, have the card.',
      parts: [
        { heading: 'What counts as proof', points: ['A Pleasure Craft Operator Card, which people call a boat licence', 'A rental boat safety checklist, signed by you and the rental company, for that rental only', 'A Canadian boating course certificate from before April 1, 1999'] },
        { heading: 'How old you have to be', points: ['A jet ski: 16 or older, always', '12 to 15, with no one 16 or older in the boat to supervise: a motor of up to 40 horsepower', 'Under 12, with no one 16 or older in the boat to supervise: a motor of up to 10 horsepower'] },
        { heading: 'No motor, no card', text: 'The rule is for boats with a motor, a small electric one included. A canoe, a kayak or a paddle board without a motor needs no card.' },
        { heading: 'Before you go', text: 'Keep the proof with you on the boat. Rules can change: the Transport Canada pages below are the ones that count.' }],
      links: [['Boats and watercraft to rent', '/rent/boats-watercraft'], ['Jet ski rental', '/rent-a/personal-watercraft'], ['Stays, boats and chauffeurs', '/stays-boats-chauffeurs'], ['Transport Canada: rental boats', 'https://tc.canada.ca/en/marine-transportation/marine-safety/boating-safety/rental-boats'], ['Transport Canada: Safe Boating Guide', 'https://tc.canada.ca/sites/default/files/2024-03/tp_511e.pdf']]
    },
    {
      slug: 'rented-item-damaged-insurance', question: 'What happens if I damage something I rented, and is it insured?',
      title: 'If You Damage a Rented Item: Who Pays', description: 'What happens on Ajar when a rented item comes back damaged: the deposit hold, the photos, who decides the claim, and why to ask your own insurer first.',
      answer: 'You are responsible for loss or damage while you have the item, and Ajar does not insure it. If something comes back damaged, the owner can open a claim with photos, you can answer it, and our Trust and Safety team decides. A deposit hold, when the item has one, is not a charge unless a claim is approved.',
      parts: [
        { heading: 'Protect yourself as a renter', points: ['Take photos of the item at pickup and again at return.', 'Check that it works before you leave.', 'Tell the owner at once when something breaks.', 'Ask your home or tenant insurer if it covers things you rent.'] },
        { heading: 'Protect yourself as an owner', points: ['Set a deposit that fits the value of the item.', 'Take photos at the handover with the renter there.', 'Ask your insurer if it covers things you rent out.'] },
        { heading: 'Where the deposit stands', text: 'The item page shows the deposit before you pay. With no claim, the hold is released after the return. For vehicles it can stay longer, for tolls and tickets.' }],
      links: [['Trust and safety', '/trust-and-safety'], ['Terms of use', '/terms'], ['Cancellation policy', '/cancellation-policy'], ['Questions and answers', '/faq']]
    },
    {
      slug: 'what-can-i-rent-out-to-make-money-canada', question: 'What can I rent out to make money in Canada?',
      title: 'What You Can Rent Out to Make Money in Canada', description: `Ideas for things you own that people rent: tools, cameras, party and camping gear, boats. What a day can bring, and what Ajar keeps: usually ${f.commission} percent.`,
      answer: `Things that cost a lot and get used a few days a year: a pressure washer, a party tent, a projector, a camera lens, camping gear or a boat. On Ajar listing is free, you set the price and approve each request, and a commission, usually ${f.commission} percent, is kept only when a rental is paid.`,
      parts: [
        { heading: 'Good things to list', points: [['pressure-washer', 'A pressure washer'], ['party-tent', 'A party tent'], ['projector', 'A projector'], ['carpet-cleaner', 'A carpet cleaner'], ['paddle-board', 'A paddle board'], ['tent', 'A camping tent']].map(([k, what]) => `${what}${f.day[k as keyof AnswerFacts['day']] ? `: about $${f.day[k as keyof AnswerFacts['day']]} a day` : ''}`), ...(Object.values(f.day).some(Boolean) ? { text: estimate } : {}) },
        { heading: 'How to choose', points: ['It works and it is clean.', 'People need it for a day or a weekend, not every day.', 'It fits in a car, or you can say how to move it.', 'You can be without it on the days it is out.'] },
        { heading: 'Cottages, boats and driving', text: 'You can list these too. Your town may ask for a licence for short stays, and boats and driving services have rules of their own.' }],
      links: [['List an item', '/list-your-items'], ['List a cottage, a boat or a jet ski', '/list-your-items/stays-and-boats'], ['See what a projector could earn', '/earn/projector'], ['Everything people can rent', '/catalogue']]
    },
    {
      slug: 'do-rentals-get-delivered', question: 'Can I get a rental delivered, or do I have to pick it up?',
      title: 'Rental Delivery or Pickup: How It Works', description: 'On Ajar you pick an item up near its owner, and some owners deliver or ship. Where to see it on a listing, what it costs and what to ask a rental shop.',
      answer: 'On Ajar you usually pick the item up near its owner. Some owners also deliver or ship, and their listing then says so. You see that cost before you send your request. For the item of a rental shop, choose delivery in the request and give the address, and our team asks the shop if it can.',
      parts: [
        { heading: 'Where to look', text: 'Open the item and go to the pickup part. It shows the area, and delivery or shipping when the owner offers it.' },
        { heading: 'Good to know', points: ['The exact pickup address is shared once the rental is confirmed.', 'For a big item, ask about the size of car or trailer you need.', 'For a tent or tables, ask if setup is part of the delivery.'] }, how],
      links: [['Browse rentals', '/rent'], ['Rental shops', '/shops'], ['Trailers and vans to rent', '/rent/vehicles-trailers'], ['How Ajar works', '/how-it-works']]
    },
    {
      slug: 'fat-llama-alternative-canada', question: 'Is there an alternative to Fat Llama in Canada?',
      title: 'Looking for a Fat Llama Alternative in Canada?', description: 'Ajar is a Canadian place to rent almost anything from people and shops nearby. See its own fees, how you pay and how you cancel. Not affiliated with Fat Llama.',
      answer: `Ajar, at ajar.rent, is a Canadian marketplace where you rent almost anything from people and rental shops nearby, in ${f.kinds} categories. A request and a listing are free, and every fee is shown before you pay. Ajar is not affiliated with Fat Llama.`,
      parts: [
        { heading: 'Ajar in figures', points: [...(f.shops ? [`Items from ${n(f.shops)} rental shops in ${n(f.towns)} towns`] : []), `Renter service fee: usually ${f.renterFee} percent, shown before you pay`, `Lister commission: usually ${f.commission} percent, only when a rental is paid`, `Full refund when you cancel ${f.refundHours} hours or more before the pickup day`] },
        { heading: 'Compare for yourself', text: 'Look at the same four things on any site: what is near you, the fees on both sides, who holds the payment, and what you get back when you cancel.' }, how],
      links: [['Browse rentals near you', '/rent'], ['List your items', '/list-your-items'], ['How Ajar works', '/how-it-works'], ['About Ajar', '/about']]
    }
  ];
}
