import Link from 'next/link';
import { Form } from '@/features/forms/Form';
import { memberBlock } from '@/server/actions/trust';
import { currentAccount } from '@/server/account';
import { blockOf, type BlockOn } from '@/server/blocks';

/** Block the other person: closed until somebody opens it, with what it does in plain words. Once blocked, the undo stands here. */
export async function BlockMember({ who, by }: { /** "this renter", "this lister" */ who: string; by: BlockOn }) {
  const a = await currentAccount(), b = a ? await blockOf(a.id, by) : null;
  if (b) return (
    <div className="row small" data-testid="block-member"><span>You blocked {who}. They are not told.</span>
      <Form action={memberBlock} submit="Unblock" variant="ghost" className=""><input type="hidden" name="undo" value={b.id} /></Form></div>
  );
  return (
    <details className="act small" data-testid="block-member"><summary style={{ textDecoration: 'underline' }}>Block {who}</summary>
      <div className="card stack" style={{ marginTop: 8 }}><p style={{ margin: 0 }}>You stop getting requests and messages from each other. They are not told. A rental you already booked goes on: our support team passes on what is needed.</p>
        <Form action={memberBlock} submit={`Block ${who}`} variant="danger" className="">{Object.entries(by).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}</Form>
        <p className="muted" style={{ margin: 0 }}>Undo it any time under <Link href="/account/privacy">My privacy</Link>.</p></div></details>
  );
}
