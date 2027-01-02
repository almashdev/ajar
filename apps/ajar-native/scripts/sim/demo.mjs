// Tells the app on a Simulator who is signed in: made-up people of the test stack, on this machine only. /__people lists the
// main screens of each role, /__person?who=<role> picks one (read by the kit's bin/sim-look.mjs and by index.tsx here).
//   DATABASE_URL=<the stack's database> node apps/ajar-native/scripts/sim/demo.mjs <repo root>
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { people, ROLES } from '../walk/people.mjs';

const root = process.argv[2], s = JSON.parse(readFileSync(join(root, 'tests/browser/.state.json'), 'utf8'));
const browser = await createRequire(join(root, 'package.json'))('@playwright/test').chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
const { sql, tokens, staffToken, investorToken } = await people(root, s, browser);
tokens.staff = await staffToken(); tokens.investor = await investorToken(); await browser.close();
// the test stack's photos are made-up bytes: here each one is a picture of its kind, so the screens and the widget show one
const sharp = createRequire(join(root, 'package.json'))('sharp');
const { examplePhoto } = await import('../../../../src/features/examples/match.ts');   // the site's own choice: a drill shows a drill
await sql`insert into app.listing_photo (listing_id, storage_key, content_type, bytes) select l.id, 'listing/demo/' || l.id || '.jpg', 'image/jpeg', 1 from app.listing l
  where (l.status = 'review' or exists (select 1 from app.rent_request q where q.listing_id = l.id)) and not exists (select 1 from app.listing_photo f where f.listing_id = l.id)`;
await sql`update app.listing l set status = 'published' where status = 'paused' and exists (select 1 from app.rent_request q where q.listing_id = l.id)`;
for (const { key, ...item } of await sql`select f.storage_key as key, l.id, l.title, l.category_id, null as tag from app.listing_photo f join app.listing l on l.id = f.listing_id where f.status = 'ready'`) {
  const to = join(s.files, key); mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, await sharp(join(root, 'public', examplePhoto(item).small)).flatten({ background: '#fff' }).jpeg().toBuffer()); writeFileSync(`${to}.type`, 'image/jpeg');
}
// Flora's ID to check: a card that says it is a sample, so Trust and Safety looks at something before the yes
const specimen = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="760"><rect width="1200" height="760" fill="#dfe8e2"/><rect x="60" y="60" width="1080" height="640" rx="36" fill="#fff"/><rect x="120" y="220" width="300" height="380" rx="16" fill="#c9d6ce"/><circle cx="270" cy="350" r="70" fill="#8fa79a"/><path d="M150 600c0-90 54-140 120-140s120 50 120 140z" fill="#8fa79a"/><g font-family="Arial, Helvetica, sans-serif" fill="#12312b"><text x="120" y="160" font-size="56" font-weight="700">SAMPLE PASSPORT</text><text x="480" y="290" font-size="44">Name: Flora Flagged</text><text x="480" y="370" font-size="44">Born: 1 Jan 1990</text><text x="480" y="450" font-size="44">Number: SAMPLE 0000</text><text x="480" y="530" font-size="44">Valid until: 1 Jan 2030</text></g></svg>`;
for (const { front_key } of await sql`select front_key from app.id_check where status = 'pending' and front_key is not null`) {
  const to = join(s.files, front_key); mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, await sharp(Buffer.from(specimen)).jpeg().toBuffer()); writeFileSync(`${to}.type`, 'image/jpeg');
}
const rid = s.request.id;
const SCREENS = {
  guest: ['rent', 'rent/tools', `listing/${s.listings[0].slug}`, 'search?q=drill', 'shops', 'how-it-works', 'faq', 'contact', 'sign-in', 'more'],
  renter: ['account', 'account/orders', `account/requests/${rid}`, 'account/saved', 'account/wallet', 'account/notifications', 'account/profile', 'account/id'],
  lister: ['account', 'account/leads', `account/requests/${rid}`, `account/listings/${s.listings[0].id}`, 'account/calendar', 'account/earnings', 'account/payouts', 'account/shop', 'account/updates'],
  investor: ['investor', 'investor/documents', 'investor/updates'],
  admin: ['staff', 'staff/menu', 'admin', 'admin/settings', 'admin/team', 'admin/agents', 'staff/live', 'staff/visitors', 'staff/leads', `staff/requests/${rid}`],
  support: ['staff', 'staff/menu', 'staff/inbox', 'staff/messages', 'staff/leads', 'staff/requests', `staff/requests/${rid}`, 'staff/onboarding'],
  trust_safety: ['staff', 'staff/menu', 'staff/claims', 'staff/id-checks', 'staff/checkins', 'staff/risk'],
  finance: ['staff', 'staff/menu', 'staff/money', 'staff/deposits', 'staff/approvals', 'staff/accounting'],
  marketing: ['staff', 'staff/menu', 'staff/visitors', 'staff/leads', 'staff/promos', 'staff/sourcing', 'staff/social']
};
let who = 'guest';
/** Until the site answers three pages, each within two seconds: beside a Simulator's first start it answers nobody, and the
 *  first pictures showed an empty page or "That did not work" (iPad, Dec 26). Four minutes at most. */
async function siteReady() {
  for (const end = Date.now() + 240_000; Date.now() < end; await new Promise((r) => setTimeout(r, 5000))) {
    const oks = []; for (const p of ['faq', 'shops', 'how-it-works']) oks.push(await fetch(`http://127.0.0.1:3108/api/m/v1/v/${p}`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false));
    if (oks.every(Boolean)) return;
  }
  console.error('the site is still slow');
}
createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), next = u.searchParams.get('who');
  if (next && !SCREENS[next]) return res.writeHead(404).end();
  if (next) {
    await siteReady(); who = next; await sql`delete from app.rate_limit_hits`; // the tour opens more pages in a minute than a person may
    if (who === 'admin' || ROLES.includes(who)) await sql`update app.staff set role = ${who}, owner = ${who === 'admin'}`; // one staff person, each role in turn
  }
  const token = tokens[who === 'admin' || ROLES.includes(who) ? 'staff' : who];
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(u.pathname === '/__people' ? SCREENS : { token }));
}).listen(3403, '127.0.0.1', () => console.log('demo people ready'));
