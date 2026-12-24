import Link from 'next/link';
import { privateMeta } from '@/features/account/AuthShell';
import { api } from '@/lib/db/repo';
import { money } from '@/lib/format';
import { requireAccount } from '@/server/account';
import { boot, setting } from '@/server/site';
import { Form } from '@/features/forms/Form';
import { giftState, type GiftCards } from '@/features/listing/gift-cards';
import { buyGiftCard, useGiftCard } from '@/server/actions/sponsored';

// Gift cards (0135): add a code to my wallet, buy a card for someone, and the cards I bought.
export const metadata = privateMeta('Gift cards');
export const dynamic = 'force-dynamic';
export default async function GiftCardsPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const code = ((await searchParams).code ?? '').replace(/[^A-Za-z0-9 -]/g, '').slice(0, 24);
  const a = await requireAccount(`/account/gift-cards${code ? `?code=${encodeURIComponent(code)}` : ''}`);
  const [g, b] = await Promise.all([api<GiftCards>('gift_cards', { account_id: a.id }), boot()]);
  const min = setting(b, 'gift_card_min_cents', 2500), max = setting(b, 'gift_card_max_cents', 50000), presets = setting<number[]>(b, 'gift_card_presets_cents', [5000, 10000, 20000]);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date());
  return (
    <div className="wrap narrow" style={{ paddingTop: 24 }}>
      <p><Link href="/account">Back to my account</Link></p>
      <h1>Gift cards</h1>
      <section className="card stack" aria-labelledby="use-h">
        <h2 id="use-h" style={{ marginTop: 0 }}>Add a code</h2>
        <p className="small muted">Its whole value goes into <Link href="/account/wallet">your wallet</Link>, which holds {money(g.balance_cents)} now.</p>
        <Form action={useGiftCard} submit="Add it to my wallet" busyText="Adding" testId="gift-use"><label className="field"><span>Gift card code</span><input name="code" required maxLength={40} defaultValue={code} placeholder="AJAR-XXXX-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} /></label></Form>
      </section>
      {g.on ? <section className="card stack" style={{ marginTop: 16 }} aria-labelledby="buy-h">
        <h2 id="buy-h" style={{ marginTop: 0 }}>Give a card</h2>
        <p className="small muted">They get the code by email and spend it on any rental. It does not expire.</p>
        <Form action={buyGiftCard} submit="Continue to payment" busyText="Opening" testId="gift-buy">
          <label className="field"><span>Amount in dollars</span><input name="amount" inputMode="decimal" list="gift-amounts" required defaultValue={String((presets[0] ?? min) / 100)} /><small>From {money(min)} to {money(max)}.</small></label>
          <datalist id="gift-amounts">{presets.map((c) => <option key={c} value={c / 100} />)}</datalist>
          <label className="field"><span>Who it is for</span><input name="recipient_name" required maxLength={80} autoComplete="off" /></label>
          <label className="field"><span>Their email</span><input name="recipient_email" type="email" required maxLength={200} autoComplete="off" /></label>
          <label className="field"><span>A few words (optional)</span><textarea name="message" maxLength={300} rows={3} /></label>
          <label className="field"><span>Send it on</span><input name="send_on" type="date" min={today} defaultValue={today} required /></label>
        </Form>
      </section> : null}
      {g.bought.length ? <><h2>Cards I bought</h2><ul className="files" data-testid="gift-bought">{g.bought.map((x) => <li key={x.id}><strong>{money(x.amount_cents)}</strong> for {x.for}. {giftState(x)}.<br /><span className="small muted">{x.email}. Code {x.code}</span></li>)}</ul></> : null}
    </div>
  );
}
