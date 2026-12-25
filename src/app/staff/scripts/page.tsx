import { asStaff } from '@/server/staff';

// The call helper's Ajar tab: what to do in each situation and short answers. Greetings carry your own name only.
interface Script { kind: 'situation' | 'faq'; code: string; title: string; body: { steps?: string[]; a?: string } }
export default async function Scripts() {
  const rows = await asStaff<Script[]>('staff_read', 'scripts');
  return (
    <>
      <h1>Call helper</h1>
      <p className="note">Answer with your own name only, for example "Hi, this is Sam, how can I help?". The line is shared, so wait to hear what the call is about. Trust and Safety takes live rentals (pickups, returns, damage, disputes); Support takes requests, accounts, listings and payment questions.</p>
      <h2>Situations</h2>
      <div className="grid2 wide">{rows.filter((r) => r.kind === 'situation').map((r) => <div className="card" key={r.code}><h3 style={{ marginTop: 0 }}>{r.title}</h3><ol>{(r.body.steps ?? []).map((s, i) => <li key={i}>{s}</li>)}</ol></div>)}</div>
      <h2>Quick answers</h2>
      {rows.filter((r) => r.kind === 'faq').map((r) => <div key={r.code}><h3>{r.title}</h3><p>{r.body.a}</p></div>)}
    </>
  );
}
