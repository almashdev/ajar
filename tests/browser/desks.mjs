// A working day for the staff desks: one person of every role, and a record waiting on every desk (requests in each state,
// a late return, claims, a card dispute, payouts, a refund to approve, a bug report, a chat, leads, an ID check, a flagged
// account, imported shops). Its own members, so the customer specs keep their small world. Used by stack.mjs.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
export const STAFF = { support: ['00000000-0000-4000-8000-0000000000b1', 'Sam Support'], trust_safety: ['00000000-0000-4000-8000-0000000000b2', 'Tia Trust'], finance: ['00000000-0000-4000-8000-0000000000b3', 'Fred Finance'], marketing: ['00000000-0000-4000-8000-0000000000b4', 'Mia Marketing'] };

export async function seedDesks(sql, api) {
  const door = async (role, call, name, p = {}) => (await sql`select app.door(${STAFF[role][0]}, 'aal2', ${call}, ${name}, ${sql.json(p)}) as r`)[0].r;
  const member = async (email, name, phone) => { const { id } = await api('account_register', { email, name, password_hash: 'x' }); await sql`update app.account set email_verified_at = now(), phone = ${phone} where id = ${id}`; return id; };
  const dana = await member('dana@example.test', 'Dana Desk', '+14165550150'), noor = await member('noor@example.test', 'Noor Newcomer', '+14165550151'), pete = await member('pete@example.test', 'Pete Pending', '+14165550152'), flag = await member('flora@example.test', 'Flora Flagged', '+14165550153');
  await sql`update app.account set lister_status = 'approved', lister_type = 'individual' where id = ${dana}`;
  await sql`update app.account set lister_status = 'pending', lister_type = 'individual' where id = ${pete}`;
  await sql`insert into app.id_check (account_id, status, doc_kind, submitted_at, reviewed_at, valid_until, purge_after) values (${noor}, 'approved', 'drivers_licence', now(), now(), current_date + 300, now() + interval '90 days')`;
  await sql`insert into app.id_check (account_id, status, doc_kind, submitted_at, front_key, selfie_key, front_type, selfie_type) values (${flag}, 'pending', 'passport', now() - interval '3 hours', 'id/test/front.jpg', 'id/test/selfie.jpg', 'image/jpeg', 'image/jpeg')`;
  const item = async (title, cat, price, status) => {
    const { id } = await api('listing_start', { account_id: dana });
    await api('listing_save', { account_id: dana, id, fields: { title, category_id: cat, place_id: 'toronto', condition: 'good', price_day: price, description: 'Clean, complete and ready to use. Comes with everything you need for a weekend job or trip.' } });
    await sql`update app.listing set status = ${status}, slug = coalesce(slug, ${`${title.toLowerCase().replace(/[^a-z]+/g, '-')}-${id.slice(0, 6)}`}) where id = ${id}`;
    return id;
  };
  // paused, so the public pages keep the four listings of stack.mjs
  const pa = await item('Party speaker with stand and two microphones', 'party-events', '60', 'paused'); await item('Folding tables, set of six', 'party-events', '35', 'review');
  const cam = await item('Mirrorless camera with two lenses', 'cameras-electronics', '75', 'paused');
  let n = 0;
  const rental = async (status, from, to, o = {}) => {
    const days = to - from + 1, price = o.price ?? 6000, sub = price * days, fee = Math.round(sub / 10), tax = Math.round(fee * 0.13), number = `AJ-20${String(++n).padStart(3, '0')}`;
    const [{ id }] = await sql`insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, renter_fee_cents, tax_cents, total_cents, deposit_cents, commission_bps, commission_cents, lister_earnings_cents, created_at)
      values (${number}, ${o.listing ?? pa}, ${o.renter ?? noor}, ${dana}, (now() at time zone 'America/Toronto')::date + ${from}::int, (now() at time zone 'America/Toronto')::date + ${to}::int, ${status}, ${price}, ${sub}, ${fee}, ${tax}, ${sub + fee + tax}, ${o.deposit ?? 0}, 1000, ${fee}, ${sub - fee}, now() - make_interval(hours => ${o.age ?? 5})) returning id`;
    if (o.paid) {
      const [{ id: pay }] = await sql`insert into app.payment (reference, party_id, kind, status, amount_cents, captured_cents, intent_id, charge_id, card_brand, card_last4) values (${number}, ${noor}, 'charge', 'succeeded', ${sub + fee + tax}, ${sub + fee + tax}, ${`int_test_${n}`}, ${`ch_test_${n}`}, 'visa', '4242') returning id`;
      await sql`update app.rent_request set payment_id = ${pay}, paid_at = now(), payment_mode = 'card' where id = ${id}`; o.pay = pay;
    }
    if (o.deposit) { const [{ id: hold }] = await sql`insert into app.payment (reference, party_id, kind, status, amount_cents, intent_id, card_brand, card_last4) values (${number}, ${noor}, 'hold', 'authorized', ${o.deposit}, ${`int_hold_${n}`}, 'visa', '4242') returning id`; await sql`update app.rent_request set deposit_payment_id = ${hold} where id = ${id}`; }
    return { id, number, pay: o.pay };
  };
  const waiting = await rental('new', 6, 7, { listing: cam }), accepted = await rental('accepted', 9, 10), pickup = await rental('confirmed', 0, 1, { paid: true, listing: cam }), late = await rental('active', -4, -2, { paid: true, deposit: 20000 }), out = await rental('active', -1, 0, { paid: true, listing: cam });
  const back = await rental('returned', -9, -8, { paid: true, deposit: 15000 }), damaged = await rental('returned', -12, -10, { paid: true, deposit: 25000 }), collect = await rental('returned', -16, -14, { paid: true, deposit: 25000 }), big = await rental('closed', -30, -24, { paid: true, listing: cam, price: 7500 });
  await rental('declined', 20, 21); await rental('cancelled', 14, 15); const disputed = await rental('closed', -40, -38, { paid: true });
  await sql`update app.rent_request set picked_up_at = now() - interval '4 days' where id = ${late.id}`;
  await sql`insert into app.rent_request_message (request_id, from_role, body, at) values (${pickup.id}, 'renter', 'Can I pick it up after six today?', now() - interval '3 hours')`;
  // the deposit (REQ-112), one for each width: a refused hold (the start is behind us, so it can be placed at any hour of the day), and a message about damage while a hold is there
  await sql`insert into app.payment_customer (party_id, customer_id, method_id, card_brand, card_last4, card_funding) values (${noor}, 'cus_test_noor', 'pm_test_old', 'visa', '4242', 'credit')`;
  const refused = [], scratched = [];
  for (const i of [0, 1]) {
    const r = await rental('confirmed', -1, 2, { paid: true }), x = await rental('returned', -6 - i, -5 - i, { paid: true, deposit: 18000 });
    await sql`update app.rent_request set deposit_cents = 20000, deposit_tries = 3, deposit_error = 'Your card was declined.', deposit_tried_at = now() where id = ${r.id}`; refused.push(r);
    await sql`update app.rent_request set picked_up_at = now() - interval '6 days', returned_at = now() - interval '4 days' where id = ${x.id}`;
    await sql`insert into app.rent_request_message (request_id, from_role, body, at) values (${x.id}, 'lister', 'The stand is scratched on one side.', now() - interval '3 days')`; scratched.push(x);
  }
  // an ID with one thing to fix, one person for each width
  const fix = [];
  for (const i of [0, 1]) {
    const id = await member(`fix${i}@example.test`, i ? 'Fay Fixer' : 'Fern Fixer', null), token = randomBytes(24).toString('hex');
    await api('session_create', { account_id: id, token_hash: createHash('sha256').update(token).digest('hex') });
    await sql`insert into app.id_check (account_id, status, doc_kind, submitted_at, reviewed_at, front_key, selfie_key, front_type, selfie_type, code, reason) values (${id}, 'rejected', 'passport', now() - interval '5 hours', now(), ${`id/test/f${i}.jpg`}, ${`id/test/s${i}.jpg`}, 'image/jpeg', 'image/jpeg', 'blurry', 'The photo of your ID is blurry or too dark to read. Take the photo again.')`;
    fix.push({ id, email: `fix${i}@example.test`, token });
  }
  const words = 'One speaker came back with a torn cover and a bent stand. It was whole at pickup.';
  const [{ id: claim }] = await sql`insert into app.claim (request_id, kind, amount_cents, description) values (${damaged.id}, 'damage', 12000, ${words}) returning id`;
  await sql`insert into app.claim (request_id, kind, amount_cents, description, status, approved_cents, decided_by, decided_at, decision_note) values (${collect.id}, 'damage', 8000, ${words}, 'approved', 6000, ${STAFF.trust_safety[0]}, now(), 'The return photo shows the torn cover.')`;
  await sql`insert into app.payment_dispute (dispute_id, payment_id, status, amount_cents, reason, evidence_due_at) values ('dp_test_1', ${disputed.pay}, 'needs_response', 19000, 'The renter says the item was not as described', now() + interval '6 days')`;
  await sql`update app.payment set disputed = true where id = ${disputed.pay}`;
  await sql`insert into app.payout_bank (party_id, account_holder, institution_no, transit_no, account_no, account_last4) values (${dana}, 'Dana Desk', '003', '12345', 'test-not-a-number', '6789')`;
  const payout = async (r, cents, status) => { const [{ id }] = await sql`insert into app.payout (party_id, reference, amount_cents, eligible_at, status) values (${dana}, ${r.number}, ${cents}, now(), ${status}) returning id`; await sql`update app.rent_request set payout_id = ${id} where id = ${r.id}`; };
  await payout(big, 47250, 'pending');
  const ask = await door('finance', 'staff_do', 'refund_ask', { id: big.id, amount: '320', reason: 'The camera failed on day two.' });
  await sql`insert into app.bug_report (reporter_id, happened, severity, page_path, expected) values (${STAFF.support[0]}, 'The search on the rent requests page showed no result for a phone number.', 'annoying', '/staff/requests', 'The rental of that caller')`;
  const chat = (await sql`select app.chat_open(${sql.json({ vid: randomUUID(), page: '/rent/tools', greeting: 'Hi, how can we help?' })}) as r`)[0].r.token;
  await sql`select app.chat_contact(${chat}, ${sql.json({ name: 'Cara Caller', email: 'cara@example.test' })})`;
  await sql`select app.chat_visitor_message(${chat}, 'Is the pressure washer free this Saturday? I would like to talk to a person.')`;
  await sql`select app.chat_handoff(${chat}, 'asked for a person')`;
  for (const [name, message, source] of [['Leo Lead', 'I have forty folding chairs to rent out. How do I start?', 'contact'], ['Wendy Wedding', 'Looking for a tent for eighty people in June.', 'website']]) await api('lead_create', { name, email: `${name.split(' ')[0].toLowerCase()}@example.test`, phone: '+14165550160', message, source, form: 'contact', path: '/contact' });
  await api('lead_create', { name: 'Mo Mine', email: 'mo@example.test', message: 'Do you buy used tools?', source: 'website', form: 'contact', path: '/contact' });
  await sql`update app.lead set owner_id = ${STAFF.marketing[0]} where email = 'mo@example.test'`;
  await sql`insert into app.privacy_request (account_id, kind, due_at) values (${pete}, 'export', now() + interval '20 days')`;
  await sql`insert into app.company (name, billing_email, created_by) values ('Example Events Ltd', 'bills@example.test', ${noor})`;
  await sql`insert into app.quote_request (renter_id, category_id, place_id, title, details, quantity, start_date, end_date, expires_at) values (${noor}, 'party-events', 'toronto', 'Sixty chairs for a birthday', 'White or grey folding chairs, delivered to a hall downtown.', 60, current_date + 20, current_date + 21, now() + interval '5 days')`;
  const [tag] = await sql`select tag from app.source_tag limit 1`;
  if (tag) for (const [i, name] of ['Example Tool Rentals', 'Example Party Supply'].entries()) {
    const shop = await member(`shop${i}@example.test`, name, null);
    const [{ id }] = await sql`insert into app.source_business (source, source_ref, name, place_id, account_id, address) values ('fixture', ${`fixture-${i}`}, ${name}, 'toronto', ${shop}, '1 Example Street, Toronto') returning id`;
    await sql`insert into app.source_item (business_id, tag, title, category_id) values (${id}, ${tag.tag}, 'Concrete mixer', 'tools')`;
  }
  for (const kind of ['page_view', 'page_view', 'search', 'contact_click']) await sql`insert into app.visitor_signal (visitor, kind, path) values ('v-example', ${kind}, '/rent/tools')`;
  await sql`insert into app.todo (title, priority, role, url, source) values ('Call Dana about the torn speaker cover', 1, 'trust_safety', ${`/staff/claims/${claim}`}, 'manual'), ('Check the spring campaign names', 2, 'marketing', '/staff/promos', 'manual')`;
  // an investor with a live session and one document of each kind
  const session = randomBytes(32).toString('base64url'), pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  const [{ id: inv }] = await sql`insert into app.investor (name, email) values ('Ivy Investor', 'ivy@example.test') returning id`;
  await sql`insert into app.investor_session (token_sha256, investor_id, expires_at) values (${createHash('sha256').update(session).digest('hex')}, ${inv}, now() + interval '1 day')`;
  const [{ id: plan }] = await sql`insert into app.investor_library_item (kind, title, current_version) values ('business_plan', 'Business plan for the first year in Ontario', 1) returning id`;
  await sql`insert into app.investor_library_version (item_id, version, file_kind, bytes, size_bytes, sha256, note) values (${plan}, 1, 'pdf', ${pdf}, ${pdf.length}, ${createHash('sha256').update(pdf).digest('hex')}, 'First version')`;
  // the renter of these rentals signs in for the upload test
  const noorToken = randomBytes(24).toString('hex');
  await api('session_create', { account_id: noor, token_hash: createHash('sha256').update(noorToken).digest('hex') });
  return { noorToken, fix, refused, scratched, investor: session, claim, refund: ask.id ?? null, dana, noor, pete, flag, rentals: { waiting, accepted, pickup, late, out, back, damaged, collect, big, disputed } };
}
